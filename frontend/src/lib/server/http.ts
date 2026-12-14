import { NextRequest, NextResponse } from 'next/server';
import { getServerSession, SessionUser } from './auth';
import { checkRateLimit } from './rateLimit';

export async function requireAuthorizedRequest(
  req: NextRequest,
  rateLimitKey = 'api',
): Promise<{ user: SessionUser } | { error: NextResponse }> {
  const ip = req.headers.get('x-forwarded-for') ?? 'local';
  if (!checkRateLimit(`${rateLimitKey}:${ip}`, 120, 60_000)) {
    return {
      error: NextResponse.json(
        { error: 'Rate limit exceeded. Please retry shortly.' },
        { status: 429 },
      ),
    };
  }

  // CSRF defense-in-depth for mutating requests when browser Origin header is present
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const origin = req.headers.get('origin');
    const host = req.headers.get('host');
    if (origin && host) {
      try {
        const originHost = new URL(origin).host;
        if (originHost !== host) {
          return {
            error: NextResponse.json(
              { error: 'Cross-origin mutating request rejected (CSRF check).' },
              { status: 403 },
            ),
          };
        }
      } catch {
        return {
          error: NextResponse.json({ error: 'Invalid Origin header.' }, { status: 403 }),
        };
      }
    }
  }

  const user = await getServerSession();
  if (!user) {
    return {
      error: NextResponse.json(
        { error: 'Authentication required.' },
        { status: 401 },
      ),
    };
  }

  return { user };
}
