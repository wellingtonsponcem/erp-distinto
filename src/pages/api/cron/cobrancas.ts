import type { NextApiRequest, NextApiResponse } from 'next';
import { safeTimingEqual } from '@/lib/helpers';
import { mercadoPagoConfigurado } from '@/lib/mercadopago';
import { conferirCobrancasAbertas, emitirCobrancasPendentes } from '@/lib/cobrancas';
import { sincronizarTodosFinpo } from '@/lib/finpo';

// Rotina diária (vercel.json → crons): confere pagamentos em aberto e gera as cobranças
// das parcelas que vencem nos próximos dias. A Vercel envia "Authorization: Bearer <CRON_SECRET>".
// Envio manual só para o Finpo: POST ?so=finpo com "Authorization: Bearer <FINPO_TOKEN>".
// Reenvia as parcelas a receber de todos os contratos e NÃO gera cobrança nem manda e-mail.
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const segredo = process.env.CRON_SECRET || '';
  const recebido = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (req.query.so === 'finpo') {
    const chave = process.env.FINPO_TOKEN || '';
    if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST.' });
    if (!chave || !safeTimingEqual(recebido, chave)) return res.status(401).json({ erro: 'Não autorizado' });
    return res.status(200).json({ ok: true, finpo: await sincronizarTodosFinpo() });
  }
  if (!segredo || !safeTimingEqual(recebido, segredo)) return res.status(401).json({ erro: 'Não autorizado' });
  if (!mercadoPagoConfigurado()) return res.status(503).json({ erro: 'MERCADOPAGO_ACCESS_TOKEN não configurado.' });

  const conferidas = await conferirCobrancasAbertas();
  const emitidas = await emitirCobrancasPendentes();
  const finpo = await sincronizarTodosFinpo();
  return res.status(200).json({ ok: true, conferidas, emitidas, finpo });
}
