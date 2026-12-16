import { NextApiRequest, NextApiResponse } from 'next';
import { requireAuth, generateId } from '@/lib/helpers';
import { query, queryOne, auditLog, requireOwnership } from '@/lib/db';
import { sincronizarFinpoPorLancamentos } from '@/lib/finpo';

export default requireAuth(async (req: NextApiRequest, res: NextApiResponse, user) => {
  const method = req.method;

  if (method === 'GET') {
    // 1. Busca lançamentos do banco local — filtra por posse se não for admin (IDOR mitigation)
    const rows = user.nivel === 1
      ? await query(`
      SELECT *,
        CASE
          WHEN COALESCE(valor_pago, 0) >= valor THEN 'pago'
          WHEN COALESCE(valor_pago, 0) > 0 THEN 'pago_parcial'
          WHEN vencimento < CURRENT_DATE AND status NOT IN ('pago','cancelado') THEN 'atrasado'
          ELSE status
        END AS status
      FROM lancamentos
      ORDER BY COALESCE(data_pagamento, vencimento) DESC, id DESC
    `)
      : await query(`
      SELECT *,
        CASE
          WHEN COALESCE(valor_pago, 0) >= valor THEN 'pago'
          WHEN COALESCE(valor_pago, 0) > 0 THEN 'pago_parcial'
          WHEN vencimento < CURRENT_DATE AND status NOT IN ('pago','cancelado') THEN 'atrasado'
          ELSE status
        END AS status
      FROM lancamentos WHERE criado_por = $1
      ORDER BY COALESCE(data_pagamento, vencimento) DESC, id DESC
    `, [user.id]);

    return res.status(200).json(rows);
  }

  if (method === 'POST') {
    const d = req.body || {};
    d.criado_por = user.id;
    if (!d.descricao || !d.valor || !d.vencimento) {
      return res.status(422).json({ erro: 'Descrição, valor e vencimento são obrigatórios' });
    }

    const modalidade = d.modalidade || 'avista';

    if (modalidade === 'parcelado') {
      const total = Math.max(2, Math.min(120, parseInt(d.total_parcelas || 2)));
      const valorParcela = Math.round(((parseFloat(d.valor) / total) + Number.EPSILON) * 100) / 100;
      const paiId = generateId();
      let vencBase = new Date(d.vencimento);

      await insertLancamento(paiId, d, valorParcela, vencBase.toISOString().split('T')[0], null, 1, total);

      for (let i = 2; i <= total; i++) {
        vencBase.setDate(vencBase.getDate() + 30);
        await insertLancamento(generateId(), d, valorParcela, vencBase.toISOString().split('T')[0], paiId, i, total);
      }
    } else if (modalidade === 'recorrente') {
      const freq = d.frequencia || 'mensal';
      let venc = new Date(d.vencimento);
      const limite = new Date();
      limite.setMonth(limite.getMonth() + 12);
      let paiId: string | null = null;

      while (venc <= limite) {
        const id = generateId();
        const dateStr = venc.toISOString().split('T')[0];
        await insertLancamento(id, d, parseFloat(d.valor), dateStr, paiId);
        if (!paiId) paiId = id;

        if (freq === 'semanal') venc.setDate(venc.getDate() + 7);
        else if (freq === 'anual') venc.setFullYear(venc.getFullYear() + 1);
        else venc.setMonth(venc.getMonth() + 1);
      }
    } else {
      await insertLancamento(generateId(), d, parseFloat(d.valor), d.vencimento);
    }

    return res.status(201).json({ ok: true });
  }

  if (method === 'PUT') {
    const d = req.body || {};
    if (!d.id) return res.status(422).json({ erro: 'ID obrigatório' });
    if (!(await requireOwnership('lancamentos', d.id, user))) return res.status(403).json({ erro: 'Acesso negado: registro pertence a outro usuário' });

    const old = await queryOne('SELECT * FROM lancamentos WHERE id = $1 LIMIT 1', [d.id]);
    if (!old) return res.status(404).json({ erro: 'Lançamento não encontrado' });

    // Regra de Segurança: Se for conciliado (OFX ou Asaas), permite editar apenas Descrição e Categoria
    if (Number(old.conciliado) === 1 || old.ofx_fitid || old.asaas_id) {
      await query(
        `UPDATE lancamentos SET descricao = $1, categoria = $2 WHERE id = $3`,
        [d.descricao, d.categoria || old.categoria || 'Outros', d.id]
      );
      return res.status(200).json({ ok: true, mensagem: 'Lançamento conciliado: alterado apenas descrição e categoria.' });
    }

    await auditLog(user.id, 'UPDATE', 'lancamentos', d.id, req.headers['x-forwarded-for'] as string || req.socket.remoteAddress);
    const valorTotal = parseFloat(d.valor);
    const valorPago = d.valor_pago !== undefined ? parseFloat(d.valor_pago) : parseFloat(old.valor_pago || 0);
    let dataPagamento = old.data_pagamento || null;

    if (valorPago >= valorTotal) {
      dataPagamento = old.data_pagamento || new Date().toISOString().split('T')[0];
    } else if (valorPago === 0) {
      dataPagamento = null;
    }

    await query(
      `UPDATE lancamentos SET 
        tipo = $1, descricao = $2, valor = $3, categoria = $4, cliente_fornecedor = $5,
        vencimento = $6, modalidade = $7, forma_pagamento = $8, observacao = $9,
        status = $10, valor_pago = $11, data_pagamento = $12, conta_id = $13
       WHERE id = $14`,
      [
        d.tipo || old.tipo,
        d.descricao,
        valorTotal,
        d.categoria || 'Outros',
        d.cliente_fornecedor || null,
        d.vencimento,
        d.modalidade || 'avista',
        d.forma_pagamento || null,
        d.observacao || null,
        d.status || (valorPago >= valorTotal ? 'pago' : 'pendente'),
        valorPago,
        dataPagamento,
        d.conta_id || null,
        d.id
      ]
    );

    await sincronizarFinpoPorLancamentos([old]);
    return res.status(200).json({ ok: true });
  }

  if (method === 'DELETE') {
    const body = req.body || {};
    const ids = Array.isArray(body.ids) ? body.ids : (req.query.id ? [req.query.id] : []);
    if (ids.length === 0) return res.status(422).json({ erro: 'ID obrigatório' });
    for (const oid of ids) {
      if (!(await requireOwnership('lancamentos', String(oid), user))) return res.status(403).json({ erro: `Acesso negado no registro ${oid}` });
    }

    // Bloquear exclusão de itens conciliados gravados no banco
    const conciliados = await query(
      `SELECT id FROM lancamentos WHERE id = ANY($1::text[]) AND (conciliado = 1 OR ofx_fitid IS NOT NULL OR asaas_id IS NOT NULL)`,
      [ids]
    );
    if (conciliados.length > 0) {
      return res.status(422).json({ erro: 'Lançamentos conciliados (OFX / Asaas) não podem ser excluídos.' });
    }

    const removidos = await query('SELECT id, contrato_id FROM lancamentos WHERE id = ANY($1::text[])', [ids]);
    await query('DELETE FROM lancamentos WHERE id = ANY($1::text[])', [ids]);
    await sincronizarFinpoPorLancamentos(removidos as any[]);
    for (const oid of ids) await auditLog(user.id, 'DELETE', 'lancamentos', String(oid), req.headers['x-forwarded-for'] as string || req.socket.remoteAddress);
    return res.status(200).json({ ok: true });
  }

  return res.status(405).json({ erro: 'Método não permitido' });
});

async function insertLancamento(
  id: string,
  d: any,
  valor: number,
  vencimento: string,
  paiId: string | null = null,
  parcelaAtual = 1,
  totalParcelas: number | null = null
) {
  const status = d.status || 'pendente';
  const valorPago = d.valor_pago !== undefined ? parseFloat(d.valor_pago) : 0;
  let dataPagamento = d.data_pagamento || null;

  if (valorPago > 0 && !dataPagamento) {
    dataPagamento = (status === 'pago' || valorPago >= valor) ? vencimento : new Date().toISOString().split('T')[0];
  }

  await query(
    `INSERT INTO lancamentos (
      id, tipo, descricao, valor, valor_pago, categoria, cliente_fornecedor,
      vencimento, status, modalidade, total_parcelas, parcela_atual, lancamento_pai_id,
      frequencia, data_termino, observacao, forma_pagamento, conta_id, data_pagamento, conciliado, criado_por
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
    [
      id, d.tipo, d.descricao, valor, valorPago, d.categoria || 'outros',
      d.cliente_fornecedor || null, vencimento, status, d.modalidade || 'avista',
      totalParcelas, parcelaAtual, paiId, d.frequencia || null, d.data_termino || null,
      d.observacao || null, d.forma_pagamento || null, d.conta_id || null, dataPagamento,
      d.conciliado || 0, d.criado_por || null
    ]
  );
}
