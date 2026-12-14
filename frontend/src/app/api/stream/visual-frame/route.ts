import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  IndexSymbolSchema,
  OptionTypeSchema,
  TimeframeSchema,
} from '@liquidity-intelligence/shared-types';
import { getDemoQuote } from '@liquidity-intelligence/strategy-engine';
import { isDemoModeEnabled } from '@/lib/server/auth';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { appendAuditLog, getServerState } from '@/lib/server/store';

const VisualFrameSchema = z.object({
  index: IndexSymbolSchema,
  strike: z.number().positive().nullable().optional(),
  optionType: OptionTypeSchema.nullable().optional(),
  timeframe: TimeframeSchema.default('5m'),
  onScreenLabel: z.enum(['BUY', 'SELL', 'NEUTRAL']),
  entryLevel: z.number().positive().nullable().optional(),
  stopLoss: z.number().positive().nullable().optional(),
  targetLevel: z.number().positive().nullable().optional(),
  authorizedSourceLabel: z.string().min(3),
});

export async function POST(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'stream-visual-frame');
  if ('error' in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = VisualFrameSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const state = getServerState();
  const provider = state.activeMarketDataProvider;
  const quote =
    isDemoModeEnabled() && provider === 'mock'
      ? getDemoQuote(parsed.data.index)
      : await getBrokerAdapter(provider)
          .getQuote(parsed.data.index)
          .catch(() => null);

  if (!quote) {
    return NextResponse.json(
      {
        status: 'DATA_UNAVAILABLE',
        error: 'Cannot cross-check visual frame because fresh market quote is unavailable.',
      },
      { status: 503 },
    );
  }

  const priceDiffPct =
    parsed.data.entryLevel !== null && parsed.data.entryLevel !== undefined
      ? Number(
          (
            (Math.abs(parsed.data.entryLevel - quote.ltp) / quote.ltp) *
            100
          ).toFixed(2),
        )
      : null;

  const crossCheckPassed = priceDiffPct === null || priceDiffPct <= 2.5;

  appendAuditLog(
    'VISUAL_STREAM_FRAME',
    `Visual frame (${parsed.data.authorizedSourceLabel}): ${parsed.data.index} ${parsed.data.onScreenLabel} (${parsed.data.timeframe}), spot cross-check ${crossCheckPassed ? 'OK' : 'DIVERGENT'}`,
    auth.user.email,
  );

  return NextResponse.json({
    sourceType: 'VISUAL',
    authorizedSourceLabel: parsed.data.authorizedSourceLabel,
    extracted: parsed.data,
    marketSpotReference: quote.ltp,
    marketFreshness: quote.freshness,
    spotDivergencePct: priceDiffPct,
    crossCheckPassed,
    canAuthorizeRealMoneyOrder: false,
    disclosure:
      'Visual/OCR detections are context-only and never sole authorization for real-money orders.',
  });
}
