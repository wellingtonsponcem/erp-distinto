import crypto from 'crypto';
import type { NextApiRequest, NextApiResponse } from 'next';
import { getDbPool, query, queryOne } from '@/lib/db';
import { safeTimingEqual } from '@/lib/helpers';

export const config = {
  api: {
    bodyParser: false,
  },
};

async function readRawBody(req: NextApiRequest): Promise<Buffer> {
  if (typeof req.body === 'string') return Buffer.from(req.body, 'utf8');
  if (Buffer.isBuffer(req.body)) return req.body;
  if (req.body && typeof req.body === 'object') {
    return Buffer.from(JSON.stringify(req.body), 'utf8');
  }

  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
  }
  return Buffer.concat(chunks);
}

async function getAssinafyWebhookSecret(): Promise<string> {
  const envSecret = (
    process.env.ASSINAFY_WEBHOOK_SECRET ||
    process.env.ASSINAFY_WEBHOOK_TOKEN ||
    ''
  ).trim();
  if (envSecret) return envSecret;

  const cfg = await queryOne<{ assinafy_webhook_secret?: string }>(
    "SELECT assinafy_webhook_secret FROM configuracao_empresa ORDER BY (id = 'principal') DESC LIMIT 1"
  );
  return (cfg?.assinafy_webhook_secret || '').trim();
}

/**
 * Verifica a entrega seguindo o padrão Standard Webhooks (usado pela Assinafy
 * quando signing_enabled está ativo):
 *   headers: webhook-id, webhook-timestamp, webhook-signature
 *   webhook-signature: "v1,<base64 HMAC-SHA256>" (um ou mais, separados por espaço)
 *   conteúdo assinado: `${webhook-id}.${webhook-timestamp}.${corpo-bruto}`
 *   segredo: "whsec_" + base64 da chave
 * Também aceita os fallbacks legados: header x-assinafy-signature (HMAC hex/base64
 * do corpo) ou token fixo em x-assinafy-token / x-webhook-token / Authorization.
 */
function verifyAssinafyRequest(req: NextApiRequest, rawBody: Buffer, secret: string): boolean {
  // 1. Padrão Standard Webhooks
  const swId = ((req.headers['webhook-id'] as string) || '').trim();
  const swTimestamp = ((req.headers['webhook-timestamp'] as string) || '').trim();
  const swSignature = ((req.headers['webhook-signature'] as string) || '').trim();

  if (swSignature && swId && swTimestamp) {
    // Tolerância de 24h para atrasos de retry (a deduplicação por event_key cobre replays)
    const ts = parseInt(swTimestamp, 10);
    if (!Number.isNaN(ts) && Math.abs(Date.now() / 1000 - ts) <= 24 * 60 * 60) {
      // A Assinafy envia o segredo como whsec_<base64 da chave>
      let key = secret;
      if (secret.startsWith('whsec_')) {
        const b64 = secret.slice('whsec_'.length);
        try {
          const decoded = Buffer.from(b64, 'base64');
          if (decoded.length > 0) key = decoded.toString('utf8');
        } catch {}
      }
      const signedContent = `${swId}.${swTimestamp}.${rawBody.toString('utf8')}`;
      const expected = crypto.createHmac('sha256', key).update(signedContent).digest('base64');

      // webhook-signature pode conter múltiplas assinaturas separadas por espaço
      const candidates = swSignature.split(/\s+/);
      const matched = candidates.some((cand) => {
        const parts = cand.split(',');
        const sig = (parts.length > 1 ? parts[parts.length - 1] : parts[0]).trim();
        return safeTimingEqual(sig, expected);
      });
      if (matched) return true;
    }
    // Header de assinatura Standard Webhooks presente mas inválido → não cai nos fallbacks
    // (evita que um atacante "mascare" a falha de assinatura usando outro header)
    if (swSignature) return false;
  }

  // 2. Fallback legado: HMAC do corpo em x-assinafy-signature
  const sigHeader = ((req.headers['x-assinafy-signature'] as string) || '').trim();
  if (sigHeader) {
    const normalizedSig = sigHeader.replace(/^sha256=/i, '').trim();
    const expectedHex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    const expectedBase64 = crypto.createHmac('sha256', secret).update(rawBody).digest('base64');

    if (
      safeTimingEqual(normalizedSig.toLowerCase(), expectedHex.toLowerCase()) ||
      safeTimingEqual(normalizedSig, expectedBase64) ||
      safeTimingEqual(sigHeader, secret)
    ) {
      return true;
    }
    return false;
  }

  // 3. Fallback legado: token fixo em header
  const authHeader = ((req.headers.authorization as string) || '').trim();
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const tokenCandidates = [
    (req.headers['x-assinafy-token'] as string) || '',
    (req.headers['x-webhook-token'] as string) || '',
    bearerToken,
  ];

  return tokenCandidates.some((t) => safeTimingEqual(t.trim(), secret));
}

function extractDocumentId(d: any): string {
  const candidates = [
    d?.document_id,
    d?.documentId,
    d?.document?.id,
    d?.data?.document_id,
    d?.data?.documentId,
    d?.data?.document?.id,
    d?.assignment?.document_id,
    d?.assignment?.document?.id,
    d?.id,
  ];
  for (const val of candidates) {
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val).trim();
    }
  }
  return '';
}

function extractSigners(d: any): any[] {
  const candidates = [
    d?.signers,
    d?.assignments,
    d?.recipients,
    d?.participants,
    d?.data?.signers,
    d?.data?.assignments,
    d?.document?.signers,
    d?.document?.assignments,
    d?.assignment?.signers,
    d?.data?.document?.signers,
    d?.data?.document?.assignments,
  ];
  for (const list of candidates) {
    if (Array.isArray(list) && list.length > 0) {
      return list;
    }
  }
  return [];
}

function isSignerSigned(s: any): boolean {
  if (!s || typeof s !== 'object') return false;
  const st = String(s.status ?? s.signature_status ?? s.signing_status ?? '')
    .trim()
    .toLowerCase();
  if (['signed', 'completed', 'ready', 'assinado', 'finalizado', 'certificated', 'registrado'].includes(st)) {
    return true;
  }
  for (const field of ['signed_at', 'signedAt', 'signature_date', 'signatureDate', 'completed_at', 'completedAt']) {
    if (s[field]) return true;
  }
  return Boolean(s.signed || s.completed);
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method === 'GET' || req.method === 'OPTIONS') {
    return res.status(200).json({ ok: true, status: 'Webhook Assinafy ERP Distinto Ativo' });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ erro: 'Método não permitido' });
  }

  let secret = '';
  try {
    secret = await getAssinafyWebhookSecret();
  } catch (err) {
    console.error('Erro ao carregar segredo do webhook Assinafy:', err);
    return res.status(503).json({ erro: 'Falha ao verificar configuração do webhook Assinafy.' });
  }

  if (!secret) {
    return res.status(503).json({ erro: 'ASSINAFY_WEBHOOK_SECRET não configurado no servidor.' });
  }

  let rawBody: Buffer;
  try {
    rawBody = await readRawBody(req);
  } catch (err) {
    return res.status(400).json({ erro: 'Falha ao ler corpo da requisição.' });
  }

  if (!verifyAssinafyRequest(req, rawBody, secret)) {
    // Diagnóstico: grava como veio a requisição para calibrar a verificação
    try {
      const swId = ((req.headers['webhook-id'] as string) || '').trim();
      const swTs = ((req.headers['webhook-timestamp'] as string) || '').trim();
      const swSig = ((req.headers['webhook-signature'] as string) || '').trim();
      let key: Buffer | string = secret;
      if (secret.startsWith('whsec_')) {
        try {
          const d = Buffer.from(secret.slice(6), 'base64');
          if (d.length > 0) key = d;
        } catch {}
      }
      const signedContent = `${swId}.${swTs}.${rawBody.toString('utf8')}`;
      const diag: any = {
        headers: {
          'webhook-id': swId,
          'webhook-timestamp': swTs,
          'webhook-signature': swSig.slice(0, 300),
          'x-assinafy-signature': ((req.headers['x-assinafy-signature'] as string) || '').slice(0, 300),
          'content-type': req.headers['content-type'] || '',
          keys: Object.keys(req.headers),
        },
        secretInfo: { prefix: secret.slice(0, 12), len: secret.length, whsec: secret.startsWith('whsec_') },
        bodyStart: rawBody.toString('utf8').slice(0, 300),
        variants: {},
      };
      if (swId && swTs) {
        diag.variants = {
          'hmac-b64-wholeSecret': crypto.createHmac('sha256', secret).update(signedContent).digest('base64'),
          'hmac-b64-decodedKey': crypto.createHmac('sha256', key).update(signedContent).digest('base64'),
          'hmac-hex-decodedKey': crypto.createHmac('sha256', key).update(signedContent).digest('hex'),
          'hmac-b64-tsBody': crypto.createHmac('sha256', key).update(`${swTs}.${rawBody.toString('utf8')}`).digest('base64'),
          'hmac-b64-bodyOnly': crypto.createHmac('sha256', key).update(rawBody.toString('utf8')).digest('base64'),
        };
      }
      await query(
        'INSERT INTO log_webhooks_assinafy (event_key, evento, payload) VALUES (?, ?, ?)',
        [`dbg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, 'assinatura_rejeitada', JSON.stringify(diag)]
      );
    } catch (e: any) {
      console.error('Falha ao gravar diagnóstico de assinatura:', e?.message);
    }
    return res.status(401).json({ erro: 'Assinatura ou token do webhook Assinafy inválido.' });
  }

  let payload: any = {};
  try {
    const rawStr = rawBody.toString('utf8').trim();
    payload = rawStr ? JSON.parse(rawStr) : {};
  } catch (err) {
    return res.status(400).json({ erro: 'Payload JSON inválido.' });
  }

  const event = String(payload?.event || payload?.status || 'unknown');
  const webhookIdHeader = ((req.headers['webhook-id'] as string) || '').trim();
  const eventKey = String(
    webhookIdHeader ||
    payload?.event_id ||
    payload?.webhook_id ||
    crypto.createHash('sha256').update(rawBody).digest('hex')
  ).slice(0, 191);

  try {
    // Garante inicialização de tabelas via query() antes de usar o pool
    const existing = await queryOne<{ id: number }>(
      'SELECT id FROM log_webhooks_assinafy WHERE event_key = ? LIMIT 1',
      [eventKey]
    );
    if (existing) {
      return res.status(200).json({ ok: true, deduplicated: true });
    }

    try {
      const pool = getDbPool();
      await pool.query(
        'INSERT INTO log_webhooks_assinafy (event_key, evento, payload) VALUES (?, ?, ?)',
        [eventKey, event.slice(0, 100), JSON.stringify(payload)]
      );
    } catch (dupErr: any) {
      if (dupErr?.code === 'ER_DUP_ENTRY') {
        return res.status(200).json({ ok: true, deduplicated: true });
      }
      throw dupErr;
    }

    const documentId = extractDocumentId(payload);
    if (!documentId) {
      return res.status(400).json({ erro: 'Document ID não fornecido no payload.' });
    }

    const contrato = await queryOne<any>(
      'SELECT * FROM contratos WHERE assinafy_document_id = ? OR documento_assinatura_id = ? LIMIT 1',
      [documentId, documentId]
    );

    if (!contrato) {
      return res.status(200).json({ ok: true, mensagem: 'Documento não rastreado por este ERP. Log salvo.' });
    }

    const eventNorm = String(payload?.event || '').trim().toLowerCase();
    const statusNorm = String(payload?.status || payload?.data?.status || payload?.document?.status || '')
      .trim()
      .toLowerCase();

    const signers = extractSigners(payload);
    const hasSigners = signers.length > 0;
    const allSignersSigned = hasSigners ? signers.every((s) => isSignerSigned(s)) : false;

    let dadosC: any = {};
    try {
      dadosC = typeof contrato.dados_json === 'string'
        ? JSON.parse(contrato.dados_json)
        : (contrato.dados_json || {});
    } catch {
      dadosC = {};
    }

    if (hasSigners) {
      dadosC.assinafy_assinaturas = {
        total: signers.length,
        assinadas: signers.filter((s) => isSignerSigned(s)).length,
        signatarios: signers.map((s) => ({
          nome: s.full_name || s.name || s.nome || '',
          email: s.email || '',
          etapa: s.step ?? null,
          assinou: isSignerSigned(s),
        })),
        status_documento: statusNorm || eventNorm,
        recusado_por: payload?.declined_by || payload?.data?.declined_by || null,
        atualizado_em: new Date().toISOString(),
      };
    }

    const isSignedEvent =
      eventNorm.includes('document_ready') ||
      eventNorm.includes('completed') ||
      eventNorm.includes('signed') ||
      eventNorm.includes('signer_signed') ||
      eventNorm.includes('all_signers_signed') ||
      eventNorm.includes('certificated') ||
      eventNorm.includes('registrado') ||
      ['completed', 'signed', 'ready', 'assinado', 'finalizado', 'certificated', 'registrado'].includes(statusNorm);

    const isRejectedEvent =
      eventNorm.includes('signer_rejected_document') ||
      eventNorm.includes('user_rejected_document') ||
      eventNorm.includes('declined') ||
      eventNorm.includes('cancelled') ||
      eventNorm.includes('canceled') ||
      eventNorm.includes('rejected') ||
      ['cancelled', 'canceled', 'rejected', 'declined', 'cancelado'].includes(statusNorm);

    let novoStatus: string | null = null;
    let mensagemHistorico = '';

    if (isRejectedEvent) {
      novoStatus = 'cancelado';
      mensagemHistorico = 'Assinatura do contrato cancelada ou recusada no Assinafy.';
    } else if (isSignedEvent) {
      // document_ready é autoritativo (documento concluído/certificado) — promove sempre.
      // Para eventos de assinatura individual (signer_signed*), só promove se a lista
      // completa de signatários estiver presente e todos tiverem assinado.
      const docPronto = eventNorm.includes('document_ready');
      if (docPronto || (hasSigners && allSignersSigned) || (!hasSigners && !eventNorm.includes('signer_signed'))) {
        novoStatus = 'assinado';
        mensagemHistorico = 'Contrato comercial assinado com sucesso por todas as partes (Assinafy).';
      }
    }

    const statusFinal = novoStatus || (contrato.status === 'pendente_assinatura' ? 'pendente' : contrato.status);
    const assinafyStatusFinal = statusNorm || eventNorm || contrato.assinafy_status || null;

    await query(
      'UPDATE contratos SET status = ?, assinafy_status = ?, dados_json = ? WHERE id = ?',
      [statusFinal, assinafyStatusFinal, JSON.stringify(dadosC), contrato.id]
    );

    if (novoStatus && contrato.proposta_id) {
      const statusProposta = novoStatus === 'assinado' ? 'aprovada' : 'rascunho';
      await query('UPDATE propostas SET status = ? WHERE id = ?', [statusProposta, contrato.proposta_id]);
      try {
        await query(
          'INSERT INTO propostas_historico (proposta_id, user_id, tipo, conteudo) VALUES (?, ?, ?, ?)',
          [contrato.proposta_id, 'webhook_assinafy', 'documento', mensagemHistorico]
        );
      } catch {}
    }

    return res.status(200).json({
      ok: true,
      status: statusFinal,
      mensagem: novoStatus
        ? `Contrato atualizado para ${novoStatus} com sucesso.`
        : 'Evento Assinafy registrado.',
    });
  } catch (err: any) {
    console.error('Webhook Assinafy error:', err);
    return res.status(500).json({ erro: err.message || 'Erro interno no webhook Assinafy.' });
  }
}
