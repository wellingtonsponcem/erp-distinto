import type { NextApiRequest, NextApiResponse } from 'next';
import { queryDireto } from '@/lib/db';
import { buscarOrder, buscarPagamento, verificarAssinaturaWebhook } from '@/lib/mercadopago';
import { sincronizarOrder, sincronizarPagamento } from '@/lib/cobrancas';

// Avisos do Mercado Pago: tópico "order" (boleto/PIX gerados pelo sistema) e "payment" (link de cartão).
// A situação é sempre buscada na API do Mercado Pago; o corpo do aviso só diz o que mudou.
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Método não permitido' });

  const segredo = process.env.MERCADOPAGO_WEBHOOK_SECRET || '';
  if (!segredo) return res.status(503).json({ erro: 'MERCADOPAGO_WEBHOOK_SECRET não configurado no servidor.' });

  const body: any = typeof req.body === 'object' && req.body ? req.body : {};
  const dataId = String((req.query['data.id'] as string) || body?.data?.id || (req.query.id as string) || '').trim();
  const tipo = String((req.query.type as string) || body?.type || (req.query.topic as string) || '').trim().toLowerCase();
  const xRequestId = String(req.headers['x-request-id'] || '');

  const valido = verificarAssinaturaWebhook({
    xSignature: String(req.headers['x-signature'] || ''),
    xRequestId,
    dataId,
    segredo,
  });
  if (!valido) return res.status(401).json({ erro: 'Assinatura do webhook Mercado Pago inválida.' });
  if (!dataId) return res.status(200).json({ ok: true, ignorado: 'sem data.id' });

  const eventKey = `${tipo}:${dataId}:${body?.action || ''}:${xRequestId}`.slice(0, 191);
  try {
    await queryDireto('INSERT INTO log_webhooks_mercadopago (event_key, evento, payload) VALUES (?, ?, ?)', [
      eventKey,
      String(body?.action || tipo).slice(0, 100),
      JSON.stringify(body).slice(0, 60000),
    ]);
  } catch (e: any) {
    if (e?.code === 'ER_DUP_ENTRY') return res.status(200).json({ ok: true, deduplicado: true });
    console.error('Falha ao registrar webhook Mercado Pago:', e?.message);
  }

  try {
    let resultado: any = null;
    if (tipo === 'order') resultado = await sincronizarOrder(await buscarOrder(dataId));
    else if (tipo === 'payment') resultado = await sincronizarPagamento(await buscarPagamento(dataId));
    return res.status(200).json({ ok: true, resultado });
  } catch (e: any) {
    console.error('Erro ao processar webhook Mercado Pago:', e?.message);
    // 404 do Mercado Pago (ex.: simulação do painel com id fictício) não deve gerar reenvios
    if (e?.status === 404) return res.status(200).json({ ok: true, ignorado: 'recurso não encontrado' });
    return res.status(500).json({ erro: 'Falha ao processar o aviso.' });
  }
}
