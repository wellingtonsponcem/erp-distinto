import { queryDireto } from './db';
import { idLancamentoContrato, ehLancamentoContrato } from './lancamento-ids';

// Leva as parcelas a receber de cada contrato para o "a receber" do Finpo (gestor financeiro pessoal).
// O Ganpo lê esse a receber do Finpo pela integração que já existe, então enxerga as mesmas parcelas.
// O Finpo troca a lista inteira do contrato a cada envio: reenviar nunca duplica e parcela alterada,
// paga ou cancelada aqui é atualizada lá. Nada aqui pode derrubar o ERP: falha só vira aviso no log.
//
// Vercel (ERP): FINPO_URL=https://finpo.vercel.app e FINPO_TOKEN = chave de integração do Finpo
// (a mesma FINPO_INTEGRACAO_TOKEN que o Ganpo usa).

const q = queryDireto;
const ymdDe = (v: any) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v || '').slice(0, 10));

export function finpoConfigurado(): boolean {
  return Boolean(process.env.FINPO_URL && process.env.FINPO_TOKEN);
}

export interface ParcelaFinpo {
  id: string;
  descricao: string;
  valor: number;
  vencimento: string; // AAAA-MM-DD
  status: 'pendente' | 'pago';
  pagoEm?: string; // AAAA-MM-DD
  valorPago?: number;
  cobranca?: { url: string; geradaEm?: string; forma?: string }; // Pix/boleto gerado no Mercado Pago
}

/** "Sinal (1/2) - Contrato de Prestação..." → "Distinto — Sinal (1/2)" */
export function descricaoParcela(l: any): string {
  const rotulo = String(l.descricao || '').split(' - ')[0].replace(/^Contrato:\s*/i, '').trim();
  const curto = /^(sinal|parcela)/i.test(rotulo) ? rotulo : 'Contrato';
  return `Distinto — ${curto}`;
}

/** Monta a lista que o Finpo recebe a partir dos lançamentos do contrato (puro, para teste). */
export function parcelasParaFinpo(lancamentos: any[]): ParcelaFinpo[] {
  const ativos = lancamentos.filter((l) => l.tipo === 'receber' && l.status !== 'cancelado' && Number(l.valor) > 0);
  // Quando o contrato já tem as parcelas do Mercado Pago, o lançamento genérico do contrato inteiro não vale
  const temParcelas = ativos.some((l) => !ehLancamentoContrato(l));
  return ativos
    .filter((l) => !(temParcelas && ehLancamentoContrato(l)))
    .sort((a, b) => ymdDe(a.vencimento).localeCompare(ymdDe(b.vencimento)) || Number(a.parcela_atual || 0) - Number(b.parcela_atual || 0))
    .map((l) => {
      const p: ParcelaFinpo = {
        id: String(l.id),
        descricao: descricaoParcela(l),
        valor: Math.round(Number(l.valor) * 100) / 100,
        vencimento: ymdDe(l.vencimento),
        status: l.status === 'pago' ? 'pago' : 'pendente',
      };
      if (p.status === 'pago') {
        if (l.data_pagamento) p.pagoEm = ymdDe(l.data_pagamento);
        if (Number(l.valor_pago) > 0) p.valorPago = Math.round(Number(l.valor_pago) * 100) / 100;
      } else if (l.gateway_url && /^https:\/\//.test(String(l.gateway_url))) {
        p.cobranca = { url: String(l.gateway_url), geradaEm: l.gateway_gerado_em ? new Date(l.gateway_gerado_em).toISOString() : undefined, forma: l.forma_cobranca || undefined };
      }
      return p;
    });
}

/** Envia ao Finpo a situação atual das parcelas de um contrato. Nunca lança erro. */
export async function sincronizarContratoFinpo(contratoId: string): Promise<{ ok: boolean; parcelas?: number; erro?: string; pulado?: boolean }> {
  if (!finpoConfigurado() || !contratoId) return { ok: false, pulado: true };
  try {
    const contrato = (await q<any>('SELECT id, cliente_nome, titulo FROM contratos WHERE id = ? LIMIT 1', [contratoId]))[0];
    if (!contrato) return { ok: false, erro: 'Contrato não encontrado.' };
    const lancamentos = await q<any>(
      `SELECT id, tipo, descricao, valor, valor_pago, vencimento, status, parcela_atual, data_pagamento,
              gateway_url, gateway_gerado_em, forma_cobranca FROM lancamentos
       WHERE tipo = 'receber' AND (contrato_id = ? OR id = ?)`,
      [contratoId, idLancamentoContrato(contratoId)]
    );
    const parcelas = parcelasParaFinpo(lancamentos);
    const res = await fetch(`${String(process.env.FINPO_URL).replace(/\/$/, '')}/api/estado`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.FINPO_TOKEN}` },
      body: JSON.stringify({ op: 'sincronizarAReceberErp', contratoId, cliente: contrato.cliente_nome || contrato.titulo || 'Cliente', parcelas }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      const corpo: any = await res.json().catch(() => ({}));
      throw new Error(`HTTP ${res.status}${corpo?.error ? `: ${corpo.error}` : ''}`);
    }
    await registrarEnvio(contratoId, { ok: true, parcelas: parcelas.length });
    return { ok: true, parcelas: parcelas.length };
  } catch (e: any) {
    console.error('[finpo] falha ao sincronizar contrato', contratoId, e?.message);
    await registrarEnvio(contratoId, { ok: false, erro: String(e?.message || e).slice(0, 300) });
    return { ok: false, erro: e?.message };
  }
}

// Guarda no contrato o resultado do último envio (dados.finpo_sync), para ver falhas sem depender do log
async function registrarEnvio(contratoId: string, r: { ok: boolean; parcelas?: number; erro?: string }) {
  try {
    await q(`UPDATE contratos SET dados_json = JSON_SET(COALESCE(NULLIF(dados_json, ''), '{}'), '$.finpo_sync', JSON_EXTRACT(?, '$')) WHERE id = ?`, [
      JSON.stringify({ ...r, em: new Date().toISOString() }),
      contratoId,
    ]);
  } catch (e: any) {
    console.warn('[finpo] não registrou o envio', contratoId, e?.message);
  }
}

/** Sincroniza o contrato dono de cada lançamento informado (ex.: depois de editar/excluir no Financeiro). */
export async function sincronizarFinpoPorLancamentos(lancamentos: any[]): Promise<void> {
  const contratos = new Set<string>();
  for (const l of lancamentos || []) {
    if (!l) continue;
    if (l.contrato_id) contratos.add(String(l.contrato_id));
    else if (String(l.id || '').startsWith('lanc_contrato_')) contratos.add(String(l.id).slice('lanc_contrato_'.length));
  }
  for (const id of contratos) await sincronizarContratoFinpo(id);
}

/** Rotina diária: reenvia todos os contratos com parcelas, para pegar qualquer mudança que tenha escapado. */
export async function sincronizarTodosFinpo() {
  if (!finpoConfigurado()) return { pulado: true };
  const rows = await q<any>(`SELECT DISTINCT contrato_id AS cid FROM lancamentos WHERE tipo = 'receber' AND contrato_id IS NOT NULL`);
  const resultado: any[] = [];
  for (const r of rows) if (r.cid) resultado.push({ contrato: r.cid, ...(await sincronizarContratoFinpo(String(r.cid))) });
  return resultado;
}
