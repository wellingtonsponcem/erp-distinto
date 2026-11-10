import { NextApiRequest, NextApiResponse } from 'next';
import { queryOne } from '@/lib/db';
import { renderContractForRow } from '@/lib/contract-template';
import { requireAuth } from '@/lib/helpers';

async function handler(req: NextApiRequest, res: NextApiResponse) {
  const { id, proposta_id } = req.query;

  if (!id && !proposta_id) {
    return res.status(400).json({ erro: 'ID ou proposta_id do contrato é obrigatório' });
  }

  try {
    let contrato: any = null;

    if (id) {
      contrato = await queryOne('SELECT * FROM contratos WHERE id = $1 LIMIT 1', [String(id)]);
    } else if (proposta_id) {
      contrato = await queryOne('SELECT * FROM contratos WHERE proposta_id = $1 LIMIT 1', [String(proposta_id)]);
    }

    if (!contrato) {
      return res.status(404).send(`
        <div style="font-family: sans-serif; padding: 40px; text-align: center;">
          <h2>Contrato não encontrado</h2>
          <p style="color: #666;">Não foi localizado nenhum documento de contrato para este identificador.</p>
        </div>
      `);
    }

    let dadosParsed: any = {};
    try {
      dadosParsed = typeof contrato.dados_json === 'string' ? JSON.parse(contrato.dados_json) : (contrato.dados_json || {});
    } catch (e) {}

    const clienteNome = contrato.cliente_nome || 'Cliente Contratante';
    const rawTitulo = (contrato.titulo && contrato.titulo !== '{{TITULO_CONTRATO}}' && contrato.titulo !== '[TITULO_CONTRATO]')
      ? contrato.titulo
      : '';
    const titulo = rawTitulo || `Contrato - ${clienteNome}`;
    const valor = parseFloat(contrato.valor_total || contrato.valor || 0);

    if (!dadosParsed.contrato_texto) {
      dadosParsed.contrato_texto = await renderContractForRow({ ...contrato, titulo }, dadosParsed);
    }

    let htmlFinal = dadosParsed.contrato_texto || '';
    if (htmlFinal.includes('{{TITULO_CONTRATO}}') || htmlFinal.includes('[TITULO_CONTRATO]')) {
      htmlFinal = htmlFinal
        .replace(/\{\{TITULO_CONTRATO\}\}/g, titulo)
        .replace(/\[TITULO_CONTRATO\]/g, titulo);
    }

    // Garante que a tag <title> do HTML exiba o título real do contrato na aba do navegador
    if (htmlFinal.includes('<title>')) {
      htmlFinal = htmlFinal.replace(/<title>.*?<\/title>/gi, `<title>${titulo}</title>`);
    } else if (htmlFinal.includes('<head>')) {
      htmlFinal = htmlFinal.replace('<head>', `<head><title>${titulo}</title>`);
    }

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(200).send(htmlFinal);
  } catch (err: any) {
    console.error('Erro ao servir contrato:', err);
    return res.status(500).send('Erro interno ao carregar o contrato.');
  }
}

export default requireAuth(async (req, res, _user) => {
  // Token efêmero via query ?token=JWT(slug) poderia ser validado aqui; por enquanto exige sessão autenticada
  await handler(req, res);
});
