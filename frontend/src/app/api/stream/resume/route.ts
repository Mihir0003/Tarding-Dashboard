import { NextRequest, NextResponse } from 'next/server';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { appendAuditLog, getServerState } from '@/lib/server/store';

export async function POST(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'stream-resume');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  state.streamState = 'MONITORING';
  appendAuditLog('STREAM', 'Resumed stream monitoring.', auth.user.email);
  return NextResponse.json({ streamState: state.streamState });
}
