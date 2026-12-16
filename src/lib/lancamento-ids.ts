import crypto from 'crypto';

// lancamentos.id é varchar(32). Montar o id com o id do contrato inteiro estourava o limite em
// contratos de nome longo: o corte comia o número da parcela e todas ficavam com o mesmo id.
// Por isso o id leva um resumo estável do id do contrato; a ligação fica na coluna contrato_id.
const resumo = (contratoId: string, n: number) => crypto.createHash('sha1').update(String(contratoId)).digest('hex').slice(0, n);

/** Parcela de cobrança (Mercado Pago) do contrato. */
export function idParcela(contratoId: string, n: number): string {
  return `mp_${resumo(contratoId, 16)}_${n}`;
}

/** Lançamento único do contrato inteiro (criado ao assinar, enquanto não há parcelas). */
export function idLancamentoContrato(contratoId: string): string {
  return `ct_${resumo(contratoId, 24)}`;
}

/** O lançamento é o do contrato inteiro (formato novo ou o antigo lanc_contrato_<id>)? */
export function ehLancamentoContrato(l: any): boolean {
  const id = String(l?.id || '');
  return id.startsWith('ct_') || id.startsWith('lanc_contrato_');
}
