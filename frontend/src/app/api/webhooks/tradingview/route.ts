import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { checkRateLimit } from '@/lib/server/rateLimit';
import { appendAuditLog, getServerState } from '@/lib/server/store';

const WebhookPayloadSchema = z.object({
  webhookId: z.string().min(4),
  secret: z.string().min(1),
  ticker: z.string(),
  timeframe: z.string(),
  action: z.enum(['BULLISH_ALERT', 'BEARISH_ALERT', 'EXIT_ALERT']),
  price: z.number().positive(),
  timestamp: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for') ?? 'webhook';
  if (!checkRateLimit(`tv-webhook:${ip}`, 30, 60_000)) {
    return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
  }

  const expectedSecret = process.env.TRADINGVIEW_WEBHOOK_SECRET;
  if (!expectedSecret) {
    return NextResponse.json(
      { error: 'TRADINGVIEW_WEBHOOK_SECRET is not configured on server.' },
      { status: 503 },
    );
  }

  const body = await req.json().catch(() => ({}));
  const parsed = WebhookPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  if (parsed.data.secret !== expectedSecret) {
    return NextResponse.json({ error: 'Invalid webhook secret.' }, { status: 401 });
  }

  const state = getServerState();
  if (state.seenWebhookIds.has(parsed.data.webhookId)) {
    return NextResponse.json({
      status: 'DUPLICATE_IGNORED',
      webhookId: parsed.data.webhookId,
    });
  }

  state.seenWebhookIds.add(parsed.data.webhookId);
  appendAuditLog(
    'TRADINGVIEW_WEBHOOK',
    `Authenticated alert ${parsed.data.action} on ${parsed.data.ticker} (${parsed.data.timeframe}) @ ${parsed.data.price}. Stored as signal context only (live execution requires explicit confirmation).`,
    'tradingview-webhook',
  );

  return NextResponse.json({
    status: 'ACCEPTED_AS_CONTEXT_ONLY',
    webhookId: parsed.data.webhookId,
    canDirectlyAuthorizeLiveOrder: false,
  });
}
