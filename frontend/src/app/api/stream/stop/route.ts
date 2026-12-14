import { NextRequest, NextResponse } from 'next/server';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { appendAuditLog, getServerState } from '@/lib/server/store';

export async function POST(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'stream-stop');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  state.streamState = 'STOPPED';
  appendAuditLog(
    'STREAM',
    'Stopped stream monitoring. Note: existing open broker/paper positions remain monitored independently.',
    auth.user.email,
  );
  return NextResponse.json({ streamState: state.streamState });
}
