import crypto from 'crypto';
import { NextApiRequest, NextApiResponse } from 'next';
import { getDbPool, query, queryOne } from '@/lib/db';
import { generateId, safeTimingEqual } from '@/lib/helpers';
import { asaasService } from '@/lib/asaas';

async function getAsaasWebhookToken(): Promise<string> {
  const envToken = (process.env.ASAAS_WEBHOOK_TOKEN || '').trim();
  if (envToken) return envToken;

  const cfg: any = await queryOne(
    "SELECT asaas_webhook_token FROM configuracao_empresa ORDER BY (id = 'principal') DESC LIMIT 1"
  );
  return (cfg?.asaas_webhook_token || '').trim();
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method === 'GET' || req.method === 'OPTIONS') {
    return res.status(200).json({ ok: true, status: 'Webhook Asaas ERP Distinto Ativo' });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ erro: 'Método não permitido' });
  }

  // Validação obrigatória do token do webhook (fail closed)
  let expectedToken = '';
  try {
    expectedToken = await getAsaasWebhookToken();
  } catch (err) {
    console.error('Erro ao buscar token do webhook Asaas:', err);
    return res.status(503).json({ erro: 'Falha ao verificar configuração do webhook Asaas.' });
  }

  if (!expectedToken) {
    return res.status(503).json({ erro: 'ASAAS_WEBHOOK_TOKEN não configurado no servidor.' });
  }

  const tokenEnviado = (
    (req.headers['asaas-access-token'] as string) ||
    (req.headers['x-asaas-signature'] as string) ||
    ''
  ).trim();

  if (!safeTimingEqual(tokenEnviado, expectedToken)) {
    return res.status(401).json({ erro: 'Token do webhook inválido' });
  }

  try {
    const payload = req.body || {};
    const event = payload.event || 'PING';

    // 1. Tratamento de Ping e Teste do Asaas
    if (event === 'PING' || !payload.event) {
      return res.status(200).json({ received: true, message: 'Ping de teste do Asaas recebido com sucesso' });
    }

    const payment = payload.payment;
    const transfer = payload.transfer;

    // 2. Idempotência por event_id (ou hash determinístico do payload do evento)
    const eventKey = String(
      payload.id ||
      payload.eventId ||
      crypto
        .createHash('sha256')
        .update(`${event}:${payment?.id || transfer?.id || ''}:${JSON.stringify(payload)}`)
        .digest('hex')
    ).slice(0, 191);

    const existingEvent = await queryOne<{ id: number }>(
      'SELECT id FROM log_webhooks_asaas WHERE event_key = ? LIMIT 1',
      [eventKey]
    );
    if (existingEvent) {
      return res.status(200).json({ received: true, deduplicated: true, event });
    }

    try {
      const pool = getDbPool();
      await pool.query(
        'INSERT INTO log_webhooks_asaas (event_key, evento, payload) VALUES (?, ?, ?)',
        [eventKey, String(event).slice(0, 100), JSON.stringify(payload)]
      );
    } catch (dupErr: any) {
      if (dupErr?.code === 'ER_DUP_ENTRY') {
        return res.status(200).json({ received: true, deduplicated: true, event });
      }
      throw dupErr;
    }

    // 3. Se for evento de Cobrança / Recebimento
    if (payment && payment.id) {
      const asaasId = payment.id;
      const externalReference = payment.externalReference || '';
      const valor = parseFloat(payment.value || 0);
      const valorPago = parseFloat(payment.netValue || payment.value || 0);
      const dataPagamento = payment.paymentDate || payment.clientPaymentDate || new Date().toISOString().split('T')[0];
      const vencimento = payment.dueDate || dataPagamento;
      const clienteNome = payment.customerName || payment.description || 'Cliente Asaas';
      const descricao = payment.description || `Recebimento Asaas (${payment.billingType || 'PIX'})`;
      const formaPagamento = (payment.billingType || 'PIX').toLowerCase();

      let lancamentoExistente: any = null;
      try {
        lancamentoExistente = await queryOne(
          'SELECT id FROM lancamentos WHERE asaas_id = ? LIMIT 1',
          [asaasId]
        );
      } catch {
        lancamentoExistente = null;
      }

      if (!lancamentoExistente) {
        try {
          lancamentoExistente = await queryOne(
            'SELECT id FROM lancamentos WHERE asaas_payment_id = ? LIMIT 1',
            [asaasId]
          );
        } catch {}
      }

      if (!lancamentoExistente && externalReference) {
        try {
          lancamentoExistente = await queryOne(
            'SELECT id FROM lancamentos WHERE id = ? LIMIT 1',
            [String(externalReference)]
          );
        } catch {}
      }

      if (event === 'PAYMENT_RECEIVED' || event === 'PAYMENT_CONFIRMED') {
        if (lancamentoExistente) {
          await query(
            `UPDATE lancamentos SET
              status = 'pago',
              valor_pago = ?,
              data_pagamento = ?,
              conciliado = 1,
              asaas_id = COALESCE(asaas_id, ?)
             WHERE id = ?`,
            [valorPago, dataPagamento, asaasId, lancamentoExistente.id]
          );
        } else {
          const novoId = generateId();
          try {
            await query(
              `INSERT INTO lancamentos (
                id, tipo, descricao, valor, valor_pago, categoria, cliente_fornecedor,
                vencimento, data_pagamento, status, conciliado, asaas_payment_id, asaas_id, forma_pagamento
              ) VALUES (?, 'receber', ?, ?, ?, 'Asaas', ?, ?, ?, 'pago', 1, ?, ?, ?)`,
              [novoId, descricao, valor, valorPago, clienteNome, vencimento, dataPagamento, asaasId, asaasId, formaPagamento]
            );
          } catch (e: any) {
            if (e.message?.includes('Unknown column') && e.message?.includes('asaas_payment_id')) {
              await query(
                `INSERT INTO lancamentos (
                  id, tipo, descricao, valor, valor_pago, categoria, cliente_fornecedor,
                  vencimento, data_pagamento, status, conciliado, asaas_id, forma_pagamento
                ) VALUES (?, 'receber', ?, ?, ?, 'Asaas', ?, ?, ?, 'pago', 1, ?, ?)`,
                [novoId, descricao, valor, valorPago, clienteNome, vencimento, dataPagamento, asaasId, formaPagamento]
              );
            } else {
              throw e;
            }
          }
        }
      } else if (event === 'PAYMENT_OVERDUE') {
        if (lancamentoExistente) {
          await query(
            "UPDATE lancamentos SET status = 'atrasado' WHERE id = ? AND status != 'pago'",
            [lancamentoExistente.id]
          );
        }
      } else if (event === 'PAYMENT_DELETED' || event === 'PAYMENT_REFUNDED') {
        if (lancamentoExistente) {
          await query(
            "UPDATE lancamentos SET status = 'cancelado', valor_pago = 0 WHERE id = ?",
            [lancamentoExistente.id]
          );
        }
      }
    }

    // 4. Se for evento de Transferência / Saída PIX
    if (transfer && transfer.id) {
      const trfId = transfer.id;
      const valor = Math.abs(parseFloat(transfer.value || 0));
      const nomeFav = (
        transfer.bankAccount?.ownerName ||
        transfer.pixAddressKeyName ||
        transfer.customerName ||
        'Destinatário Asaas'
      ).trim();
      const desc = `Transferência PIX para ${nomeFav}`;
      const status = transfer.status === 'DONE' ? 'saida' : 'pendente';
      const dateStr = transfer.effectiveDate
        ? transfer.effectiveDate.split('T')[0]
        : new Date().toISOString().split('T')[0];

      await query(
        `INSERT INTO lancamentos (
          id, tipo, descricao, valor, valor_pago, categoria, cliente_fornecedor,
          vencimento, data_pagamento, status, conta_id, conciliado, asaas_id
        ) VALUES (?, 'pagar', ?, ?, ?, 'Transferência Asaas', ?, ?, ?, ?, 'asaas', 1, ?)
        ON DUPLICATE KEY UPDATE
          status = VALUES(status),
          data_pagamento = VALUES(data_pagamento)`,
        [`asaas_trf_${trfId}`, desc, valor, valor, nomeFav, dateStr, dateStr, status, trfId]
      );
    }

    // Disparar sincronização silenciosa com MySQL Hostinger
    asaasService.sincronizarComBancoDados().catch(() => {});

    return res.status(200).json({ received: true, event });
  } catch (err: any) {
    console.error('Webhook Asaas error:', err);
    return res.status(500).json({ received: false, error: err.message });
  }
}
