import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getServerSession,
  isDemoModeEnabled,
  SESSION_COOKIE_NAME,
  signSessionToken,
} from '@/lib/server/auth';

const LoginSchema = z.object({
  email: z.string().email(),
  passcode: z.string().min(4).optional(),
});

export async function GET() {
  const user = await getServerSession();
  return NextResponse.json({
    authenticated: Boolean(user),
    demoMode: isDemoModeEnabled(),
    user,
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Valid email required.' }, { status: 400 });
  }

  const expectedEmail = process.env.APP_SINGLE_USER_EMAIL;
  if (!isDemoModeEnabled() && expectedEmail && parsed.data.email !== expectedEmail) {
    return NextResponse.json({ error: 'Unauthorized user.' }, { status: 403 });
  }

  const now = Date.now();
  const user = {
    userId: 'single-user-1',
    email: parsed.data.email,
    mode: isDemoModeEnabled() ? ('demo' as const) : ('authenticated' as const),
    issuedAt: now,
    expiresAt: now + 12 * 60 * 60 * 1000,
  };

  const isHttps =
    req.nextUrl.protocol === 'https:' ||
    req.headers.get('x-forwarded-proto') === 'https';

  const token = signSessionToken(user);
  const res = NextResponse.json({ authenticated: true, user });
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    path: '/',
    maxAge: 12 * 60 * 60,
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ authenticated: false });
  res.cookies.delete(SESSION_COOKIE_NAME);
  return res;
}
