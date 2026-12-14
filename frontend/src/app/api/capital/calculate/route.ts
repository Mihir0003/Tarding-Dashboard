import { NextRequest, NextResponse } from 'next/server';
import { PositionSizingInputSchema } from '@liquidity-intelligence/shared-types';
import { calculatePositionSizing } from '@liquidity-intelligence/strategy-engine';
import { requireAuthorizedRequest } from '@/lib/server/http';

export async function POST(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'capital-calc');
  if ('error' in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = PositionSizingInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const result = calculatePositionSizing(parsed.data);
  return NextResponse.json(result);
}
