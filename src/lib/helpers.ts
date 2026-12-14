import crypto from 'crypto';
import { NextApiRequest, NextApiResponse } from 'next';
import { getUserFromRequest, UserPayload } from './auth';

export function generateId(): string {
  return Math.random().toString(36).substring(2, 10) + Date.now().toString(36);
}

/**
 * Comparação em tempo constante para tokens e assinaturas HMAC de webhooks.
 */
export function safeTimingEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Resolve a URL base da aplicação via env vars (NEXT_PUBLIC_APP_URL / APP_URL / VERCEL_URL)
 * ou headers de proxy da requisição quando disponíveis.
 */
export function getAppUrl(req?: NextApiRequest): string {
  const envUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.APP_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '');
  if (envUrl) return envUrl.replace(/\/$/, '');

  if (req) {
    const proto = (req.headers['x-forwarded-proto'] as string) || 'https';
    const host = (req.headers['x-forwarded-host'] as string) || (req.headers.host as string) || '';
    if (host) return `${proto}://${host}`;
  }

  return '';
}

export function requireAuth(
  handler: (req: NextApiRequest, res: NextApiResponse, user: UserPayload) => Promise<void> | void
) {
  return async (req: NextApiRequest, res: NextApiResponse) => {
    // Set JSON headers by default
    res.setHeader('Content-Type', 'application/json');

    // Tratar requisição prévia de CORS OPTIONS — restrito a origens confiáveis
    if (req.method === 'OPTIONS') {
      const origin = (req.headers.origin as string) || '';
      const allowed = ['https://wedistinto.com', 'https://www.wedistinto.com'];
      const isAllowed = allowed.some((o) => origin === o) || origin.endsWith('.vercel.app');
      if (isAllowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
      }
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, PUT, DELETE, PATCH');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, asaas-access-token, X-Asaas-Signature');
      return res.status(200).end();
    }

    try {
      const user = getUserFromRequest(req);
      if (!user) {
        return res.status(401).json({ erro: 'Sessão expirada ou não autenticado. Faça login novamente.' });
      }

      await handler(req, res, user);
    } catch (err: any) {
      console.error('API Error:', err);
      return res.status(500).json({ erro: err.message || 'Erro interno do servidor ao processar requisição.' });
    }
  };
}

export function requireAdmin(
  handler: (req: NextApiRequest, res: NextApiResponse, user: UserPayload) => Promise<void> | void
) {
  return requireAuth(async (req, res, user) => {
    if (user.nivel !== 1) {
      return res.status(403).json({ erro: 'Acesso negado: permissão de administrador requerida.' });
    }
    await handler(req, res, user);
  });
}
