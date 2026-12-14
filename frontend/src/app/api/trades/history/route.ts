import { NextRequest, NextResponse } from 'next/server';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { getServerState } from '@/lib/server/store';

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'trades-history');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  const strategy = req.nextUrl.searchParams.get('strategy');
  const executionMode = req.nextUrl.searchParams.get('executionMode');

  let entries = state.journal;
  if (strategy && strategy !== 'ALL') {
    entries = entries.filter((e) => e.strategySource === strategy);
  }
  if (executionMode && executionMode !== 'ALL') {
    entries = entries.filter((e) => e.executionMode === executionMode);
  }

  return NextResponse.json({ entries });
}
