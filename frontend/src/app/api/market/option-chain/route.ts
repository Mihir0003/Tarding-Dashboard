import { NextRequest, NextResponse } from 'next/server';
import { IndexSymbolSchema } from '@liquidity-intelligence/shared-types';
import { getDemoOptionChain } from '@liquidity-intelligence/strategy-engine';
import { requireAuthorizedRequest } from '@/lib/server/http';

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'market-option-chain');
  if ('error' in auth) return auth.error;

  const indexRaw = req.nextUrl.searchParams.get('index') ?? 'NIFTY 50';
  const parsed = IndexSymbolSchema.safeParse(indexRaw);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid index.' }, { status: 400 });
  }

  return NextResponse.json(getDemoOptionChain(parsed.data));
}
