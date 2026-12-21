// Regras do "Validação de saque via Webhook" do Asaas.
// O Asaas pergunta, a cada saque (transferência, Pix, boleto, split...), se pode seguir.
// Respondemos { status: 'APPROVED' } ou { status: 'REFUSED', refuseReason }.
// Guia: https://docs.asaas.com/docs/mecanismo-para-validacao-de-saque-via-webhooks
//
// Variáveis de ambiente (todas opcionais, menos o token):
//   ASAAS_SAQUE_TOKEN                 token igual ao campo "Token de autenticação" da tela do Asaas
//   ASAAS_SAQUE_BLOQUEAR_TUDO=1       recusa qualquer saque (botão de pânico)
//   ASAAS_SAQUE_VALOR_MAXIMO=5000     recusa saque acima desse valor em reais
//   ASAAS_SAQUE_DESTINOS_PERMITIDOS   lista separada por vírgula de CPF/CNPJ, chaves Pix ou walletIds.
//                                     Quando preenchida, transferência, Pix QR Code e split
//                                     para qualquer outro destino são recusados.

export type DecisaoSaque = { status: 'APPROVED' } | { status: 'REFUSED'; refuseReason: string };

export interface ResumoSaque {
  tipo: string;
  id: string;
  valor: number | null;
  destinos: string[];
}

export interface RegrasSaque {
  bloquearTudo: boolean;
  valorMaximo: number | null;
  destinosPermitidos: string[];
}

const CHAVE_OBJETO: Record<string, string> = {
  TRANSFER: 'transfer',
  BILL: 'bill',
  PIX_QR_CODE: 'pixQrCode',
  MOBILE_PHONE_RECHARGE: 'mobilePhoneRecharge',
  PIX_REFUND: 'pixRefund',
  PAYMENT_SPLIT: 'paymentSplit',
};

// Tipos em que o destino é conhecido e pode ser conferido com a lista de permitidos.
const TIPOS_COM_DESTINO = new Set(['TRANSFER', 'PIX_QR_CODE', 'PAYMENT_SPLIT']);

function normalizar(v: unknown): string {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return '';
  // CPF/CNPJ e telefone chegam com ou sem pontuação: compara só os dígitos
  if (/^[\d.\-\/() +]+$/.test(s)) return s.replace(/\D/g, '');
  return s;
}

function numero(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function lerRegras(env: Record<string, string | undefined> = process.env): RegrasSaque {
  const max = numero(env.ASAAS_SAQUE_VALOR_MAXIMO);
  return {
    bloquearTudo: ['1', 'true', 'sim'].includes(String(env.ASAAS_SAQUE_BLOQUEAR_TUDO || '').toLowerCase()),
    valorMaximo: max !== null && max > 0 ? max : null,
    destinosPermitidos: String(env.ASAAS_SAQUE_DESTINOS_PERMITIDOS || '')
      .split(',')
      .map(normalizar)
      .filter(Boolean),
  };
}

export function resumirSaque(body: any): ResumoSaque {
  const tipo = String(body?.type || '').toUpperCase();
  const obj = body?.[CHAVE_OBJETO[tipo] || ''] || {};
  let valor: number | null = numero(obj.value);
  const destinos: string[] = [];

  if (tipo === 'TRANSFER') {
    destinos.push(obj.bankAccount?.cpfCnpj, obj.bankAccount?.pixAddressKey);
  } else if (tipo === 'PIX_QR_CODE' || tipo === 'PIX_REFUND') {
    destinos.push(obj.externalAccount?.cpfCnpj, obj.externalAccount?.addressKey, obj.addressKey);
  } else if (tipo === 'PAYMENT_SPLIT') {
    valor = numero(obj.totalValue) ?? numero(obj.fixedValue);
    destinos.push(obj.walletId, obj.destinationAccountId);
  } else if (tipo === 'MOBILE_PHONE_RECHARGE') {
    destinos.push(obj.phoneNumber);
  } else if (tipo === 'BILL') {
    destinos.push(obj.identificationField);
  }

  return {
    tipo,
    id: String(obj.id || ''),
    valor,
    destinos: destinos.map(normalizar).filter(Boolean),
  };
}

export function decidirSaque(resumo: ResumoSaque, regras: RegrasSaque): DecisaoSaque {
  if (!CHAVE_OBJETO[resumo.tipo]) {
    return { status: 'REFUSED', refuseReason: `Tipo de operação desconhecido: ${resumo.tipo || 'vazio'}` };
  }
  if (regras.bloquearTudo) {
    return { status: 'REFUSED', refuseReason: 'Saques bloqueados temporariamente pela Distinto.' };
  }
  if (regras.valorMaximo !== null) {
    if (resumo.valor === null) {
      return { status: 'REFUSED', refuseReason: 'Valor da operação não informado.' };
    }
    if (resumo.valor > regras.valorMaximo) {
      return {
        status: 'REFUSED',
        refuseReason: `Valor R$ ${resumo.valor.toFixed(2)} acima do limite de R$ ${regras.valorMaximo.toFixed(2)}.`,
      };
    }
  }
  if (regras.destinosPermitidos.length > 0 && TIPOS_COM_DESTINO.has(resumo.tipo)) {
    const permitido = resumo.destinos.some((d) => regras.destinosPermitidos.includes(d));
    if (!permitido) {
      return { status: 'REFUSED', refuseReason: 'Destino fora da lista de destinos autorizados.' };
    }
  }
  return { status: 'APPROVED' };
}
