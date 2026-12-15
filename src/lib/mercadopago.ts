import crypto from 'crypto';

// Integração com o Mercado Pago (Checkout Transparente com Orders + link do Checkout Pro para cartão).
// Credenciais por variável de ambiente: MERCADOPAGO_ACCESS_TOKEN e MERCADOPAGO_WEBHOOK_SECRET.

const API = 'https://api.mercadopago.com';

export type FormaCobranca = 'boleto' | 'pix' | 'cartao';

export interface Pagador {
  nome: string;
  email: string;
  cpf_cnpj: string;
  cep?: string;
  rua?: string;
  numero?: string;
  bairro?: string;
  cidade?: string;
  uf?: string;
}

export interface CobrancaGerada {
  order_id: string;
  payment_id: string | null;
  url: string | null; // boleto (PDF), página do PIX ou link de pagamento do cartão
  codigo: string | null; // linha digitável do boleto ou PIX copia-e-cola
  expira_em: string | null;
  status: string;
}

function token(): string {
  const t = process.env.MERCADOPAGO_ACCESS_TOKEN || '';
  if (!t) throw new Error('MERCADOPAGO_ACCESS_TOKEN não configurado.');
  return t;
}

export function mercadoPagoConfigurado(): boolean {
  return Boolean(process.env.MERCADOPAGO_ACCESS_TOKEN);
}

async function chamar(metodo: string, caminho: string, corpo?: any, idempotencia?: string): Promise<any> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token()}`, Accept: 'application/json' };
  if (corpo) headers['Content-Type'] = 'application/json';
  if (idempotencia) headers['X-Idempotency-Key'] = idempotencia;
  const res = await fetch(`${API}${caminho}`, { method: metodo, headers, body: corpo ? JSON.stringify(corpo) : undefined });
  const texto = await res.text();
  let json: any = {};
  try { json = texto ? JSON.parse(texto) : {}; } catch { json = { bruto: texto.slice(0, 300) }; }
  if (!res.ok) {
    const detalhe = json?.errors ? JSON.stringify(json.errors) : json?.message || json?.bruto || '';
    const err: any = new Error(`Mercado Pago HTTP ${res.status}: ${String(detalhe).slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  return json;
}

const soDigitos = (s: string) => String(s || '').replace(/\D/g, '');

function partirNome(nome: string): { first_name: string; last_name: string } {
  const partes = String(nome || 'Cliente').trim().split(/\s+/);
  const first_name = partes.shift() || 'Cliente';
  return { first_name, last_name: partes.join(' ') || first_name };
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const hojeBR = () => new Date(Date.now() - 3 * 3600e3); // data de Brasília para contar dias

// Dias corridos de hoje até o vencimento (PIX expira em dias corridos).
export function diasCorridosAte(vencimento: string): number {
  const alvo = new Date(`${vencimento}T12:00:00Z`).getTime();
  const hoje = new Date(`${ymd(hojeBR())}T12:00:00Z`).getTime();
  return Math.round((alvo - hoje) / 864e5);
}

// Dias úteis (seg-sex) de hoje até o vencimento: o prazo do boleto no Mercado Pago conta só dias úteis.
export function diasUteisAte(vencimento: string): number {
  const fim = new Date(`${vencimento}T12:00:00Z`);
  const d = new Date(`${ymd(hojeBR())}T12:00:00Z`);
  let n = 0;
  while (d < fim) {
    d.setUTCDate(d.getUTCDate() + 1);
    const dia = d.getUTCDay();
    if (dia !== 0 && dia !== 6) n++;
  }
  return n;
}

/**
 * Gera boleto ou PIX como uma Order do Mercado Pago.
 * O boleto aceita no máximo ~1 mês de prazo: gere perto do vencimento.
 */
export async function criarCobrancaOrder(p: {
  referencia: string; // id do lançamento (external_reference)
  descricao: string;
  valor: number;
  vencimento: string; // AAAA-MM-DD
  forma: 'boleto' | 'pix';
  pagador: Pagador;
  tentativa?: number;
}): Promise<CobrancaGerada> {
  const valor = p.valor.toFixed(2);
  const { first_name, last_name } = partirNome(p.pagador.nome);
  const doc = soDigitos(p.pagador.cpf_cnpj);
  const payer: any = { email: p.pagador.email, first_name, last_name };
  if (doc) payer.identification = { type: doc.length > 11 ? 'CNPJ' : 'CPF', number: doc };

  let pagamento: any;
  if (p.forma === 'boleto') {
    if (!doc || !p.pagador.cep || !p.pagador.rua || !p.pagador.cidade || !p.pagador.uf) {
      throw new Error('Boleto exige CPF/CNPJ e endereço completo do pagador (CEP, rua, número, bairro, cidade e UF).');
    }
    payer.address = {
      zip_code: soDigitos(p.pagador.cep),
      street_name: p.pagador.rua,
      street_number: p.pagador.numero || 'S/N',
      neighborhood: p.pagador.bairro || 'Centro',
      city: p.pagador.cidade,
      state: String(p.pagador.uf).toUpperCase().slice(0, 2),
    };
    // +1 para o boleto não vencer antes da data combinada (feriados podem empurrar 1 dia para frente)
    const dias = Math.max(1, diasUteisAte(p.vencimento) + 1);
    pagamento = { amount: valor, payment_method: { id: 'boleto', type: 'ticket' }, expiration_time: `P${dias}D` };
  } else {
    const dias = Math.max(1, diasCorridosAte(p.vencimento) + 1);
    pagamento = { amount: valor, payment_method: { id: 'pix', type: 'bank_transfer' }, expiration_time: `P${dias}D` };
  }

  const corpo = {
    type: 'online',
    external_reference: p.referencia,
    description: p.descricao.slice(0, 150),
    total_amount: valor,
    payer,
    transactions: { payments: [pagamento] },
  };
  const order = await chamar('POST', '/v1/orders', corpo, // janela de 10 min: repetir a mesma chamada não duplica; uma nova cobrança depois disso ganha chave nova
    `${p.referencia}-${p.forma}-${p.vencimento}-${p.tentativa || 0}-${Math.floor(Date.now() / 6e5)}`);
  const pay = order?.transactions?.payments?.[0] || {};
  const pm = pay.payment_method || {};
  return {
    order_id: String(order.id),
    payment_id: pay.id ? String(pay.id) : null,
    url: pm.ticket_url || null,
    codigo: pm.digitable_line || pm.qr_code || null,
    expira_em: pay.date_of_expiration || null,
    status: String(order.status || ''),
  };
}

/** Link do Checkout Pro para pagar no cartão (com parcelamento). */
export async function criarLinkCartao(p: {
  referencia: string;
  descricao: string;
  valor: number;
  vencimento: string;
  pagador: Pagador;
  maxParcelas?: number;
  urlNotificacao?: string;
}): Promise<CobrancaGerada> {
  const { first_name, last_name } = partirNome(p.pagador.nome);
  const corpo: any = {
    items: [{ id: p.referencia, title: p.descricao.slice(0, 250), quantity: 1, unit_price: Number(p.valor.toFixed(2)), currency_id: 'BRL' }],
    payer: { name: first_name, surname: last_name, email: p.pagador.email },
    external_reference: p.referencia,
    payment_methods: { installments: p.maxParcelas || 12, excluded_payment_types: [{ id: 'ticket' }] },
    expires: true,
    expiration_date_to: `${p.vencimento}T23:59:59.000-03:00`,
  };
  if (p.urlNotificacao) corpo.notification_url = p.urlNotificacao;
  const pref = await chamar('POST', '/checkout/preferences', corpo, `${p.referencia}-cartao-${p.vencimento}-${Math.floor(Date.now() / 6e5)}`);
  return { order_id: `PREF:${pref.id}`, payment_id: null, url: pref.init_point || null, codigo: null, expira_em: corpo.expiration_date_to, status: 'aguardando' };
}

export async function buscarOrder(id: string): Promise<any> {
  return chamar('GET', `/v1/orders/${encodeURIComponent(id)}`);
}

export async function buscarPagamento(id: string): Promise<any> {
  return chamar('GET', `/v1/payments/${encodeURIComponent(id)}`);
}

export async function buscarPagamentosPorReferencia(referencia: string): Promise<any[]> {
  const r = await chamar('GET', `/v1/payments/search?external_reference=${encodeURIComponent(referencia)}&sort=date_created&criteria=desc`);
  return Array.isArray(r?.results) ? r.results : [];
}

export async function cancelarOrder(id: string): Promise<void> {
  await chamar('POST', `/v1/orders/${encodeURIComponent(id)}/cancel`, undefined, `cancel-${id}`);
}

export type SituacaoCobranca = 'pago' | 'pendente' | 'cancelado' | 'expirado' | 'estornado';

/** Traduz o status de uma Order ou de um pagamento para a situação do lançamento. */
export function situacaoDe(status: string, detalhe = ''): SituacaoCobranca {
  const s = String(status || '').toLowerCase();
  const d = String(detalhe || '').toLowerCase();
  if (s === 'approved' || s === 'accredited' || (s === 'processed' && (d === 'accredited' || d === ''))) return 'pago';
  if (s === 'refunded' || s === 'charged_back' || d.includes('refund')) return 'estornado';
  if (s === 'expired') return 'expirado';
  if (s === 'cancelled' || s === 'canceled' || s === 'rejected' || s === 'failed') return 'cancelado';
  return 'pendente';
}

/**
 * Valida o header x-signature do webhook (manifest id:<data.id>;request-id:<x-request-id>;ts:<ts>;
 * com HMAC-SHA256 em hex). data.id alfanumérico entra em minúsculas.
 */
export function verificarAssinaturaWebhook(p: { xSignature: string; xRequestId: string; dataId: string; segredo: string }): boolean {
  const partes: Record<string, string> = {};
  for (const parte of String(p.xSignature || '').split(',')) {
    const [k, ...v] = parte.split('=');
    if (k && v.length) partes[k.trim()] = v.join('=').trim();
  }
  const ts = partes.ts;
  const v1 = partes.v1;
  if (!ts || !v1 || !p.segredo) return false;
  let manifesto = '';
  if (p.dataId) manifesto += `id:${/^[a-z0-9]+$/i.test(p.dataId) ? p.dataId.toLowerCase() : p.dataId};`;
  if (p.xRequestId) manifesto += `request-id:${p.xRequestId};`;
  manifesto += `ts:${ts};`;
  const esperado = crypto.createHmac('sha256', p.segredo).update(manifesto).digest('hex');
  const a = Buffer.from(esperado);
  const b = Buffer.from(v1);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
