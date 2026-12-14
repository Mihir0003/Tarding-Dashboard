import { NextRequest, NextResponse } from 'next/server';
import { StreamSessionConfigSchema } from '@liquidity-intelligence/shared-types';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { appendAuditLog, getServerState, persistServerState } from '@/lib/server/store';
import { extractYouTubeVideoId } from '@/lib/server/youtube';

export async function POST(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'stream-start');
  if ('error' in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = StreamSessionConfigSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const state = getServerState();
  if (parsed.data.executionMode === 'CONFIRMED_LIVE') {
    return NextResponse.json(
      {
        error:
          'Unattended real-money trading from YouTube or AI instructions is disabled. Use MONITOR_ONLY or PAPER_TRADING.',
      },
      { status: 403 },
    );
  }

  const videoId = extractYouTubeVideoId(parsed.data.youtubeUrl ?? '');
  state.streamConfig = parsed.data;
  state.streamState = 'MONITORING';

  const limitationNotice =
    parsed.data.providerType === 'CREATOR_AUDIO_FEED' ||
    parsed.data.providerType === 'AUTHORIZED_LIVE_CAPTIONS'
      ? 'Public YouTube video embedding does not expose raw audio or live caption streams directly. Connect an authorized transcription/creator feed or use Manual Transcript / Simulated Stream Events.'
      : null;

  appendAuditLog(
    'STREAM',
    `Started stream monitoring (${parsed.data.providerType}, ${parsed.data.strategyMode})`,
    auth.user.email,
  );
  await persistServerState();

  return NextResponse.json({
    streamState: state.streamState,
    streamConfig: state.streamConfig,
    youtubeVideoId: videoId,
    limitationNotice,
  });
}
