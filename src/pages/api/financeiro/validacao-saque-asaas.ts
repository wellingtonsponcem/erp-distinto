import type { NextApiRequest, NextApiResponse } from 'next';
import { queryDireto } from '@/lib/db';
import { safeTimingEqual } from '@/lib/helpers';
import { decidirSaque, lerRegras, resumirSaque, type DecisaoSaque } from '@/lib/validacao-saque-asaas';

// Webhook "Validação de saque" do Asaas (Integrações > Mecanismos de segurança).
// Sem token válido devolvemos 401: o Asaas tenta 3 vezes e cancela o saque, então nada sai sem o ERP.
let tabelaPronta = false;

async function registrar(resumo: ReturnType<typeof resumirSaque>, decisao: DecisaoSaque, body: any) {
  try {
    if (!tabelaPronta) {
      await queryDireto(`
        CREATE TABLE IF NOT EXISTS log_validacao_saque_asaas (
          id INT AUTO_INCREMENT PRIMARY KEY,
          tipo VARCHAR(40) NULL,
          operacao_id VARCHAR(100) NULL,
          valor DECIMAL(15,2) NULL,
          decisao VARCHAR(20) NOT NULL,
          motivo VARCHAR(255) NULL,
          payload LONGTEXT NULL,
          criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_operacao (operacao_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
      `);
      tabelaPronta = true;
    }
    await queryDireto(
      'INSERT INTO log_validacao_saque_asaas (tipo, operacao_id, valor, decisao, motivo, payload) VALUES (?, ?, ?, ?, ?, ?)',
      [
        resumo.tipo.slice(0, 40),
        resumo.id.slice(0, 100),
        resumo.valor,
        decisao.status,
        decisao.status === 'REFUSED' ? decisao.refuseReason.slice(0, 255) : null,
        JSON.stringify(body).slice(0, 60000),
      ]
    );
  } catch (e: any) {
    // O registro nunca pode travar a resposta ao Asaas
    console.error('Falha ao registrar validação de saque Asaas:', e?.message);
  }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Método não permitido' });

  const token = process.env.ASAAS_SAQUE_TOKEN || '';
  if (!token) return res.status(503).json({ erro: 'ASAAS_SAQUE_TOKEN não configurado no servidor.' });

  const recebido = String(req.headers['asaas-access-token'] || '');
  if (!safeTimingEqual(recebido, token)) return res.status(401).json({ erro: 'Token inválido.' });

  const body: any = typeof req.body === 'object' && req.body ? req.body : {};
  const resumo = resumirSaque(body);

  let decisao: DecisaoSaque;
  try {
    decisao = decidirSaque(resumo, lerRegras());
  } catch (e: any) {
    console.error('Erro ao avaliar saque Asaas:', e?.message);
    decisao = { status: 'REFUSED', refuseReason: 'Erro interno ao validar o saque.' };
  }

  await registrar(resumo, decisao, body);
  return res.status(200).json(decisao);
}
