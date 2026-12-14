import { NextRequest, NextResponse } from 'next/server';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { appendAuditLog, getServerState } from '@/lib/server/store';

export async function POST(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'stream-end');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  state.streamState = 'STREAM_ENDED';
  appendAuditLog(
    'STREAM_END',
    `Stream ended/disconnected. New stream-derived entries blocked; ${state.paperPositions.length} open position(s) remain independently monitored.`,
    auth.user.email,
  );

  return NextResponse.json({
    streamState: state.streamState,
    newStreamEntriesBlocked: true,
    openPositionsMonitoredIndependently: state.paperPositions.length,
  });
}
