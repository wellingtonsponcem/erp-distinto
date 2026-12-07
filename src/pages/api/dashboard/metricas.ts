import { NextApiRequest, NextApiResponse } from 'next';
import { requireAuth } from '@/lib/helpers';
import { queryOne } from '@/lib/db';

/**
 * Métricas reais do Dashboard (substitui os números hardcoded no DashboardView).
 */
export default requireAuth(async (req: NextApiRequest, res: NextApiResponse) => {
  if (req.method !== 'GET') {
    return res.status(405).json({ erro: 'Método não permitido' });
  }

  try {
    const clientes = await queryOne(`SELECT COUNT(*) AS cnt FROM clientes`);
    const fornecedores = await queryOne(`SELECT COUNT(*) AS cnt FROM fornecedores`);
    const oportunidades = await queryOne(`SELECT COUNT(*) AS cnt FROM oportunidades`);
    const propostas = await queryOne(`SELECT COUNT(*) AS cnt FROM propostas`);

    return res.status(200).json({
      clientes: Number(clientes?.cnt ?? 0),
      fornecedores: Number(fornecedores?.cnt ?? 0),
      oportunidades: Number(oportunidades?.cnt ?? 0),
      propostas: Number(propostas?.cnt ?? 0),
    });
  } catch (err: any) {
    return res.status(500).json({ erro: err.message });
  }
});
