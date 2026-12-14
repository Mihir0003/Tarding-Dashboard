import crypto from 'node:crypto';
import { cookies } from 'next/headers';

export const SESSION_COOKIE_NAME = 'li_session';

export interface SessionUser {
  userId: string;
  email: string;
  mode: 'demo' | 'authenticated';
  issuedAt: number;
  expiresAt: number;
}

function getAuthSecret(): string {
  const configured = process.env.APP_AUTH_SECRET;
  if (configured && configured.length >= 16) return configured;
  if (process.env.NODE_ENV === 'production' && !isDemoModeEnabled()) {
    throw new Error('APP_AUTH_SECRET (>=16 chars) must be configured in production when Demo Mode is disabled.');
  }
  // Ephemeral fallback strictly for local/demo mode when APP_AUTH_SECRET is unset
  return 'demo-local-only-non-production-secret-key';
}

export function isDemoModeEnabled(): boolean {
  return process.env.NEXT_PUBLIC_DEMO_MODE !== 'false';
}

export function isLiveTradingKillSwitchActive(): boolean {
  return process.env.LIVE_TRADING_ENABLED !== 'true';
}

export function signSessionToken(user: SessionUser): string {
  const payload = Buffer.from(JSON.stringify(user), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getAuthSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionUser | null {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getAuthSecret())
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as SessionUser;
    if (Date.now() > parsed.expiresAt) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function getServerSession(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const verified = verifySessionToken(raw);
  if (verified) return verified;

  if (isDemoModeEnabled()) {
    return {
      userId: 'demo-single-user',
      email: process.env.APP_SINGLE_USER_EMAIL ?? 'demo@liquidity-intelligence.local',
      mode: 'demo',
      issuedAt: Date.now(),
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
    };
  }

  return null;
}

export function redactSecret(value: string | undefined | null): string {
  if (!value) return 'NOT_SET';
  if (value.length <= 6) return '***';
  return `${value.slice(0, 2)}***${value.slice(-2)}`;
}
