import type { Request, Response, NextFunction } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  getOrCreateUser,
  verifyPlatformApiKey,
} from '../db/repository.ts';

export interface PlatformAuthContext {
  userId: number | null;
  uid: string;
  email: string;
  displayName?: string;
  authMethod: 'firebase' | 'api_key';
  apiKeyId?: number;
  scopes?: string[];
}

export interface ApiAuthRequest extends Request {
  platformAuth?: PlatformAuthContext;
}

function extractCredential(req: Request): { type: 'api_key' | 'firebase'; token: string } | null {
  const xApiKey = req.headers['x-api-key'];
  if (typeof xApiKey === 'string' && xApiKey.trim().startsWith('da_live_')) {
    return { type: 'api_key', token: xApiKey.trim() };
  }

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) return null;
    if (token.startsWith('da_live_')) {
      return { type: 'api_key', token };
    }
    return { type: 'firebase', token };
  }
  return null;
}

async function resolveAuth(req: Request): Promise<PlatformAuthContext | null> {
  const cred = extractCredential(req);
  if (!cred) return null;

  if (cred.type === 'api_key') {
    const record = await verifyPlatformApiKey(cred.token).catch(() => null);
    if (!record) return null;
    return {
      userId: record.userId,
      uid: record.uid,
      email: record.email,
      displayName: record.displayName || undefined,
      authMethod: 'api_key',
      apiKeyId: record.keyId,
      scopes: record.scopes,
    };
  }

  try {
    const decoded = await adminAuth.verifyIdToken(cred.token);
    const dbUser = await getOrCreateUser(
      decoded.uid,
      decoded.email ?? '',
      typeof decoded.name === 'string' ? decoded.name : undefined,
    ).catch(() => null);
    return {
      userId: dbUser?.id ?? null,
      uid: decoded.uid,
      email: decoded.email ?? '',
      displayName: typeof decoded.name === 'string' ? decoded.name : undefined,
      authMethod: 'firebase',
    };
  } catch {
    return null;
  }
}

export const optionalPlatformAuth = async (
  req: ApiAuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  req.platformAuth = (await resolveAuth(req)) ?? undefined;
  next();
};

export const requirePlatformAuth = async (
  req: ApiAuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const ctx = await resolveAuth(req);
  if (!ctx) {
    res.status(401).json({
      error: 'Authentication required. Provide a valid Firebase Bearer token or X-API-Key (da_live_...).',
    });
    return;
  }
  req.platformAuth = ctx;
  next();
};

export const requireFirebaseSession = async (
  req: ApiAuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const cred = extractCredential(req);
  if (!cred || cred.type !== 'firebase') {
    res.status(401).json({
      error: 'Signed-in user session required for API key management.',
    });
    return;
  }
  const ctx = await resolveAuth(req);
  if (!ctx || ctx.authMethod !== 'firebase') {
    res.status(401).json({ error: 'Invalid or expired user session token.' });
    return;
  }
  req.platformAuth = ctx;
  next();
};
