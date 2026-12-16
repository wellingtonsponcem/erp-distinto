import { queryDireto } from './db';
import { brevoService } from './brevo';
import { getAppUrl } from './helpers';
import {
  Pagador,
  FormaCobranca,
  CobrancaGerada,
  criarCobrancaOrder,
  criarLinkCartao,
  buscarOrder,
  buscarPagamentosPorReferencia,
  cancelarOrder,
  situacaoDe,
  SituacaoCobranca,
} from './mercadopago';
import { sincronizarContratoFinpo } from './finpo';
import { idParcela, idLancamentoContrato } from './lancamento-ids';

// Fluxo: o contrato assinado vira parcelas (lançamentos "a receber"). A cobrança de cada parcela
// (boleto, PIX ou link de cartão) só é gerada no Mercado Pago perto do vencimento, porque o boleto
// aceita no máximo ~1 mês de prazo. A rotina diária (/api/cron/cobrancas) emite e confere as parcelas.

export const JANELA_EMISSAO_DIAS = 10;
const MAX_TENTATIVAS = 5;

export interface ParcelaNova {
  valor: number;
  vencimento: string; // AAAA-MM-DD
  forma: FormaCobranca;
}

const q = queryDireto;
const hojeYmd = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const somarDias = (ymd: string, dias: number) => {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
};
const ymdDe = (v: any) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v || '').slice(0, 10));
const dataMysql = (iso: string | null) => (iso ? new Date(iso).toISOString().slice(0, 19).replace('T', ' ') : null);

export function validarParcelas(parcelas: ParcelaNova[], pagador: Pagador): string | null {
  if (!Array.isArray(parcelas) || parcelas.length === 0) return 'Informe pelo menos uma parcela.';
  if (parcelas.length > 36) return 'Máximo de 36 parcelas.';
  if (!pagador?.nome || !pagador?.email || !/^\S+@\S+\.\S+$/.test(pagador.email)) return 'Nome e e-mail do pagador são obrigatórios.';
  for (const [i, p] of parcelas.entries()) {
    if (!(p.valor > 0)) return `Parcela ${i + 1}: valor inválido.`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.vencimento)) return `Parcela ${i + 1}: vencimento inválido.`;
    if (!['boleto', 'pix', 'cartao'].includes(p.forma)) return `Parcela ${i + 1}: forma de pagamento inválida.`;
  }
  if (parcelas.some((p) => p.forma === 'boleto')) {
    const doc = String(pagador.cpf_cnpj || '').replace(/\D/g, '');
    if (doc.length !== 11 && doc.length !== 14) return 'Boleto exige CPF ou CNPJ válido do pagador.';
    if (!pagador.cep || !pagador.rua || !pagador.cidade || !pagador.uf) return 'Boleto exige endereço completo do pagador (CEP, rua, cidade e UF).';
  }
  return null;
}

/** Cria as parcelas do contrato no financeiro. Não gera nada no Mercado Pago ainda. */
export async function criarParcelasContrato(contrato: any, parcelas: ParcelaNova[], userId?: string): Promise<string[]> {
  const total = parcelas.length;
  const ids: string[] = [];
  const nome = contrato.cliente_nome || 'Cliente';
  for (const [i, p] of parcelas.entries()) {
    const id = idParcela(contrato.id, i + 1);
    const rotulo = total === 1 ? 'Parcela única' : i === 0 && total > 1 ? `Sinal (1/${total})` : `Parcela ${i + 1}/${total}`;
    await q(
      `INSERT INTO lancamentos (
        id, tipo, descricao, valor, valor_pago, categoria, cliente_fornecedor, cliente_id, vencimento, status,
        modalidade, total_parcelas, parcela_atual, observacao, forma_pagamento, contrato_id, gateway, forma_cobranca, criado_por
      ) VALUES (?, 'receber', ?, ?, 0, 'Serviços', ?, ?, ?, 'pendente', ?, ?, ?, ?, ?, ?, 'mercadopago', ?, ?)`,
      [
        id,
        `${rotulo} - ${contrato.titulo || `Contrato ${nome}`}`.slice(0, 255),
        p.valor.toFixed(2),
        nome,
        contrato.cliente_id || null,
        p.vencimento,
        total > 1 ? 'parcelado' : 'avista',
        total,
        i + 1,
        `Ref. Contrato: ${contrato.id}`,
        p.forma === 'cartao' ? 'Cartão' : p.forma === 'pix' ? 'PIX' : 'Boleto',
        contrato.id,
        p.forma,
        userId || null,
      ]
    );
    ids.push(id);
  }
  return ids;
}

function pagadorDoContrato(contrato: any): Pagador | null {
  let dados: any = {};
  try {
    dados = typeof contrato.dados_json === 'string' ? JSON.parse(contrato.dados_json) : contrato.dados_json || {};
  } catch {}
  return dados.pagador || null;
}

async function emitirUma(l: any, contrato: any): Promise<CobrancaGerada> {
  const pagador = pagadorDoContrato(contrato);
  if (!pagador) throw new Error('Contrato sem dados do pagador.');
  const base = {
    referencia: l.id,
    descricao: l.descricao,
    valor: Number(l.valor),
    vencimento: ymdDe(l.vencimento) < hojeYmd() ? hojeYmd() : ymdDe(l.vencimento),
    pagador,
  };
  if (l.forma_cobranca === 'cartao') {
    return criarLinkCartao({ ...base, urlNotificacao: `${getAppUrl()}/api/financeiro/webhook-mercadopago` });
  }
  return criarCobrancaOrder({ ...base, forma: l.forma_cobranca === 'pix' ? 'pix' : 'boleto', tentativa: Number(l.gateway_tentativas || 0) });
}

function brl(v: number) {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function htmlEmail(l: any, contrato: any, c: CobrancaGerada): string {
  const venc = ymdDe(l.vencimento).split('-').reverse().join('/');
  const forma = l.forma_cobranca === 'pix' ? 'PIX' : l.forma_cobranca === 'cartao' ? 'cartão de crédito' : 'boleto';
  const codigo = c.codigo
    ? `<p style="margin:16px 0 4px;color:#555">${l.forma_cobranca === 'pix' ? 'PIX copia e cola' : 'Linha digitável'}:</p>
       <p style="font-family:monospace;font-size:13px;word-break:break-all;background:#f5f2ec;padding:12px;border-radius:6px">${c.codigo}</p>`
    : '';
  return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#222">
    <p>Olá, ${String(contrato.cliente_nome || '').split(' ')[0] || 'tudo bem'}!</p>
    <p>Segue a cobrança de <b>${l.descricao}</b>, no valor de <b>${brl(Number(l.valor))}</b>, com vencimento em <b>${venc}</b>, por ${forma}.</p>
    ${c.url ? `<p><a href="${c.url}" style="display:inline-block;background:#c5a880;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none">${l.forma_cobranca === 'boleto' ? 'Abrir boleto' : 'Pagar agora'}</a></p>` : ''}
    ${codigo}
    <p style="color:#777;font-size:13px">Qualquer dúvida, é só responder este e-mail.<br>Distinto</p>
  </div>`;
}

async function enviarEmail(l: any, contrato: any, c: CobrancaGerada): Promise<boolean> {
  // Desligado por padrão: liga com COBRANCA_EMAIL_ATIVO=true quando estiver em produção
  if (process.env.COBRANCA_EMAIL_ATIVO !== 'true' || !brevoService.isConfigured()) return false;
  const pagador = pagadorDoContrato(contrato);
  if (!pagador?.email) return false;
  const r: any = await brevoService.sendEmail({
    to: [{ email: pagador.email, name: pagador.nome }],
    subject: `Cobrança: ${l.descricao}`.slice(0, 150),
    htmlContent: htmlEmail(l, contrato, c),
  });
  return Boolean(r?.ok);
}

/**
 * Gera no Mercado Pago a cobrança das parcelas que vencem nos próximos dias (ou de um contrato,
 * ou de um lançamento específico) e envia ao cliente.
 */
export async function emitirCobrancasPendentes(filtro: { contratoId?: string; lancamentoId?: string; janelaDias?: number } = {}) {
  const limite = somarDias(hojeYmd(), filtro.janelaDias ?? JANELA_EMISSAO_DIAS);
  const cond = ["l.gateway = 'mercadopago'", "l.status = 'pendente'", 'l.gateway_order_id IS NULL', 'COALESCE(l.gateway_tentativas, 0) < ?'];
  const params: any[] = [MAX_TENTATIVAS];
  if (filtro.lancamentoId) {
    cond.push('l.id = ?');
    params.push(filtro.lancamentoId);
  } else {
    cond.push('l.vencimento <= ?');
    params.push(limite);
    if (filtro.contratoId) {
      cond.push('l.contrato_id = ?');
      params.push(filtro.contratoId);
    }
  }
  const pendentes = await q<any>(`SELECT l.* FROM lancamentos l WHERE ${cond.join(' AND ')} ORDER BY l.vencimento LIMIT 50`, params);
  const resultado: any[] = [];
  for (const l of pendentes) {
    const contrato = (await q<any>('SELECT * FROM contratos WHERE id = ? LIMIT 1', [l.contrato_id]))[0];
    if (!contrato) continue;
    try {
      const c = await emitirUma(l, contrato);
      await q(
        `UPDATE lancamentos SET gateway_order_id = ?, gateway_payment_id = ?, gateway_url = ?, gateway_codigo = ?,
          gateway_status = ?, gateway_expira_em = ?, gateway_gerado_em = NOW(), gateway_erro = NULL WHERE id = ?`,
        [c.order_id, c.payment_id, c.url, c.codigo, c.status, dataMysql(c.expira_em), l.id]
      );
      let enviado = false;
      try {
        enviado = await enviarEmail(l, contrato, c);
        if (enviado) await q('UPDATE lancamentos SET cobranca_enviada_em = NOW() WHERE id = ?', [l.id]);
      } catch (e: any) {
        console.error('Falha ao enviar e-mail de cobrança', l.id, e?.message);
      }
      resultado.push({ id: l.id, ok: true, url: c.url, email: enviado });
    } catch (e: any) {
      await q('UPDATE lancamentos SET gateway_tentativas = COALESCE(gateway_tentativas, 0) + 1, gateway_erro = ? WHERE id = ?', [
        String(e?.message || e).slice(0, 500),
        l.id,
      ]);
      resultado.push({ id: l.id, ok: false, erro: e?.message });
    }
  }
  // Cobrança gerada: o Finpo recebe o link de cada parcela emitida
  const contratos = new Set(pendentes.filter((l) => resultado.some((r) => r.id === l.id && r.ok)).map((l) => String(l.contrato_id)));
  for (const cid of contratos) await sincronizarContratoFinpo(cid);
  return resultado;
}

/** Aplica no lançamento a situação vinda do Mercado Pago (webhook ou conferência). */
export async function aplicarSituacao(lancamentoId: string, situacao: SituacaoCobranca, extra: { status: string; valorPago?: number; pagoEm?: string | null; paymentId?: string | null }) {
  const l = (await q<any>('SELECT * FROM lancamentos WHERE id = ? LIMIT 1', [lancamentoId]))[0];
  if (!l) return false;
  if (situacao === 'pago') {
    await q(
      `UPDATE lancamentos SET status = 'pago', valor_pago = ?, data_pagamento = ?, gateway_status = ?,
        gateway_payment_id = COALESCE(?, gateway_payment_id) WHERE id = ?`,
      [Number(extra.valorPago || l.valor).toFixed(2), (extra.pagoEm || hojeYmd()).slice(0, 10), extra.status, extra.paymentId || null, l.id]
    );
  } else if (situacao === 'estornado') {
    await q(`UPDATE lancamentos SET status = 'pendente', valor_pago = 0, data_pagamento = NULL, gateway_status = ? WHERE id = ?`, [extra.status, l.id]);
  } else if (l.status !== 'pago') {
    // Expirada/cancelada: a parcela continua em aberto e pode ganhar nova cobrança
    await q('UPDATE lancamentos SET gateway_status = ? WHERE id = ?', [situacao === 'pendente' ? extra.status : situacao, l.id]);
  }
  // Pago ou estornado muda o "a receber" do Finpo
  if ((situacao === 'pago' && l.status !== 'pago') || (situacao === 'estornado' && l.status === 'pago')) {
    if (l.contrato_id) await sincronizarContratoFinpo(String(l.contrato_id));
  }
  return true;
}

/** Atualiza a parcela a partir de uma Order (boleto/PIX). */
export async function sincronizarOrder(order: any) {
  const ref = String(order?.external_reference || '');
  const pay = order?.transactions?.payments?.[0] || {};
  const situacao = situacaoDe(order?.status, order?.status_detail);
  const l =
    (await q<any>('SELECT id FROM lancamentos WHERE gateway_order_id = ? LIMIT 1', [String(order?.id || '')]))[0] ||
    (ref ? (await q<any>('SELECT id FROM lancamentos WHERE id = ? LIMIT 1', [ref]))[0] : null);
  if (!l) return null;
  await aplicarSituacao(l.id, situacao, {
    status: `${order?.status || ''}${order?.status_detail ? `/${order.status_detail}` : ''}`,
    valorPago: Number(order?.total_paid_amount || pay.paid_amount || 0) || undefined,
    pagoEm: order?.last_updated_date || null,
    paymentId: pay.id || null,
  });
  return { id: l.id, situacao };
}

/** Atualiza a parcela a partir de um pagamento (link de cartão do Checkout Pro). */
export async function sincronizarPagamento(pg: any) {
  const ref = String(pg?.external_reference || '');
  if (!ref) return null;
  const situacao = situacaoDe(pg?.status, pg?.status_detail);
  const ok = await aplicarSituacao(ref, situacao, {
    status: `${pg?.status || ''}${pg?.status_detail ? `/${pg.status_detail}` : ''}`,
    valorPago: Number(pg?.transaction_amount || 0) || undefined,
    pagoEm: pg?.date_approved || null,
    paymentId: pg?.id ? String(pg.id) : null,
  });
  return ok ? { id: ref, situacao } : null;
}

/** Conferência diária: busca no Mercado Pago a situação das cobranças em aberto (caso um aviso se perca). */
export async function conferirCobrancasAbertas() {
  const abertas = await q<any>(
    `SELECT * FROM lancamentos WHERE gateway = 'mercadopago' AND status = 'pendente' AND gateway_order_id IS NOT NULL
     AND (gateway_status IS NULL OR gateway_status NOT IN ('expirado', 'cancelado')) ORDER BY vencimento LIMIT 100`
  );
  const resultado: any[] = [];
  for (const l of abertas) {
    try {
      if (String(l.gateway_order_id).startsWith('PREF:')) {
        const pagamentos = await buscarPagamentosPorReferencia(l.id);
        const aprovado = pagamentos.find((p) => situacaoDe(p.status, p.status_detail) === 'pago');
        if (aprovado) resultado.push(await sincronizarPagamento(aprovado));
      } else {
        resultado.push(await sincronizarOrder(await buscarOrder(l.gateway_order_id)));
      }
    } catch (e: any) {
      resultado.push({ id: l.id, erro: e?.message });
    }
  }
  return resultado.filter(Boolean);
}

/** Descarta a cobrança atual de uma parcela em aberto para que uma nova seja gerada (ex.: boleto vencido). */
export async function prepararNovaCobranca(lancamentoId: string, novoVencimento?: string, novaForma?: FormaCobranca) {
  const l = (await q<any>('SELECT * FROM lancamentos WHERE id = ? LIMIT 1', [lancamentoId]))[0];
  if (!l) throw new Error('Parcela não encontrada.');
  if (l.status === 'pago') throw new Error('Parcela já está paga.');
  // Cancela a cobrança anterior (se ainda valer) para o cliente não pagar duas vezes
  if (l.gateway_order_id && !String(l.gateway_order_id).startsWith('PREF:') && !['expirado', 'cancelado'].includes(l.gateway_status)) {
    try {
      await cancelarOrder(l.gateway_order_id);
    } catch (e: any) {
      const atual = await buscarOrder(l.gateway_order_id).catch(() => null);
      if (atual && situacaoDe(atual.status, atual.status_detail) === 'pago') throw new Error('A cobrança anterior já foi paga.');
      if (atual && situacaoDe(atual.status, atual.status_detail) === 'pendente') throw new Error(`Não foi possível cancelar a cobrança anterior: ${e?.message}`);
    }
  }
  await q(
    `UPDATE lancamentos SET gateway_order_id = NULL, gateway_payment_id = NULL, gateway_url = NULL, gateway_codigo = NULL,
      gateway_status = NULL, gateway_expira_em = NULL, gateway_gerado_em = NULL, gateway_tentativas = 0, gateway_erro = NULL,
      cobranca_enviada_em = NULL, vencimento = COALESCE(?, vencimento), forma_cobranca = COALESCE(?, forma_cobranca) WHERE id = ?`,
    [novoVencimento || null, novaForma || null, lancamentoId]
  );
  if (l.contrato_id) await sincronizarContratoFinpo(String(l.contrato_id));
}

// ---------------------------------------------------------------------------------------------
// Geração da cobrança do contrato — usada pelo botão "Gerar cobrança" e, sozinha, quando o
// contrato fica assinado e já tem as parcelas previstas (dados.parcelas_previstas).
// ---------------------------------------------------------------------------------------------

const dadosDe = (contrato: any) => {
  try {
    return typeof contrato.dados_json === 'string' ? JSON.parse(contrato.dados_json) : contrato.dados_json || {};
  } catch {
    return {};
  }
};

/** Normaliza as parcelas vindas da tela ou do contrato. */
export function normalizarParcelas(parcelas: any): ParcelaNova[] {
  return (Array.isArray(parcelas) ? parcelas : []).map((p: any) => ({
    valor: Math.round(Number(String(p?.valor ?? '').replace(',', '.')) * 100) / 100,
    vencimento: String(p?.vencimento || ''),
    forma: String(p?.forma || 'pix') as FormaCobranca,
  }));
}

/** Quem paga, quando o contrato não tem um pagador salvo: o responsável financeiro entre os signatários. */
export function pagadorPadrao(dados: any, contrato: any): Pagador {
  if (dados?.pagador?.nome && dados?.pagador?.email) return dados.pagador;
  const s1 = dados?.signatario_1 || {};
  const s2 = dados?.signatario_2 || {};
  const quem = dados?.responsavel_financeiro === 'noiva' && s2.nome ? s2 : s1.nome ? s1 : s2;
  return {
    nome: String(quem.nome || contrato?.cliente_nome || '').trim(),
    email: String(quem.email || contrato?.cliente_email || '').trim(),
    cpf_cnpj: String(quem.cpf || contrato?.cliente_cpf_cnpj || '').replace(/\D/g, '').slice(0, 14),
  } as Pagador;
}

/**
 * Cria as parcelas do contrato assinado e gera já as que vencem logo. Lança Error com mensagem
 * para o usuário quando algo impede (sem Mercado Pago, não assinado, dados inválidos, já existe).
 */
export async function gerarCobrancaContrato(contratoId: string, parcelas: ParcelaNova[], pagadorInformado: Pagador, userId?: string) {
  if (!process.env.MERCADOPAGO_ACCESS_TOKEN) throw new Error('Mercado Pago não configurado (MERCADOPAGO_ACCESS_TOKEN).');
  const contrato = (await q<any>('SELECT * FROM contratos WHERE id = ? LIMIT 1', [contratoId]))[0];
  if (!contrato) throw new Error('Contrato não encontrado');
  if (contrato.status !== 'assinado') throw new Error('A cobrança só pode ser gerada para contrato assinado.');
  const erro = validarParcelas(parcelas, pagadorInformado);
  if (erro) throw new Error(erro);
  const existentes = (await q<any>("SELECT COUNT(*) AS n FROM lancamentos WHERE contrato_id = ? AND gateway = 'mercadopago'", [contratoId]))[0];
  if (Number(existentes?.n || 0) > 0) throw new Error('Este contrato já tem parcelas de cobrança. Ajuste-as pela lista de parcelas.');

  const dados = dadosDe(contrato);
  const p: any = pagadorInformado;
  dados.pagador = {
    nome: String(p.nome || '').trim(),
    email: String(p.email || '').trim(),
    cpf_cnpj: String(p.cpf_cnpj || '').replace(/\D/g, ''),
    cep: String(p.cep || '').replace(/\D/g, ''),
    rua: String(p.rua || '').trim(),
    numero: String(p.numero || '').trim(),
    bairro: String(p.bairro || '').trim(),
    cidade: String(p.cidade || '').trim(),
    uf: String(p.uf || '').trim().toUpperCase().slice(0, 2),
  };
  await q('UPDATE contratos SET dados_json = ?, asaas_cobranca_gerada = 1 WHERE id = ?', [JSON.stringify(dados), contratoId]);
  // O lançamento do contrato inteiro (criado ao assinar) é substituído pelas parcelas
  await q("DELETE FROM lancamentos WHERE id IN (?, ?) AND status <> 'pago'", [idLancamentoContrato(contratoId), `lanc_contrato_${contratoId}`.slice(0, 32)]);

  await criarParcelasContrato({ ...contrato, dados_json: JSON.stringify(dados) }, parcelas, userId);
  const emitidas = await emitirCobrancasPendentes({ contratoId });
  await sincronizarContratoFinpo(contratoId);
  return { parcelas: parcelas.length, emitidas };
}

/**
 * Chamada quando o contrato passa a "assinado". Se ele tem as parcelas previstas e ainda não tem
 * cobrança, gera sozinha. Nunca lança erro: o resultado fica em dados.cobranca_automatica.
 */
export async function gerarCobrancaAutomatica(contratoId: string): Promise<{ ok: boolean; motivo?: string; emitidas?: any[] }> {
  try {
    const contrato = (await q<any>('SELECT * FROM contratos WHERE id = ? LIMIT 1', [contratoId]))[0];
    if (!contrato || contrato.status !== 'assinado') return { ok: false, motivo: 'contrato não assinado' };
    const dados = dadosDe(contrato);
    const parcelas = normalizarParcelas(dados.parcelas_previstas);
    if (!parcelas.length) return { ok: false, motivo: 'sem parcelas previstas' };
    const existentes = (await q<any>("SELECT COUNT(*) AS n FROM lancamentos WHERE contrato_id = ? AND gateway = 'mercadopago'", [contratoId]))[0];
    if (Number(existentes?.n || 0) > 0) return { ok: false, motivo: 'já tem cobrança' };

    let resultado: { ok: boolean; motivo?: string; emitidas?: any[] };
    try {
      const r = await gerarCobrancaContrato(contratoId, parcelas, pagadorPadrao(dados, contrato));
      resultado = { ok: true, emitidas: r.emitidas };
    } catch (e: any) {
      resultado = { ok: false, motivo: e?.message || 'erro ao gerar' };
    }
    // registra o resultado sem perder o pagador que gerarCobrancaContrato acabou de gravar
    const atual = (await q<any>('SELECT dados_json FROM contratos WHERE id = ? LIMIT 1', [contratoId]))[0];
    const dadosAtuais = dadosDe(atual || {});
    dadosAtuais.cobranca_automatica = { ok: resultado.ok, motivo: resultado.motivo || null, em: new Date().toISOString() };
    await q('UPDATE contratos SET dados_json = ? WHERE id = ?', [JSON.stringify(dadosAtuais), contratoId]);
    if (!resultado.ok) console.warn('[cobranca-automatica]', contratoId, resultado.motivo);
    return resultado;
  } catch (e: any) {
    console.warn('[cobranca-automatica] falhou', contratoId, e?.message);
    return { ok: false, motivo: e?.message };
  }
}
