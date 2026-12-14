import { NextRequest, NextResponse } from 'next/server';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { getServerState } from '@/lib/server/store';
import { extractYouTubeVideoId } from '@/lib/server/youtube';

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'stream-status');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  return NextResponse.json({
    streamState: state.streamState,
    streamConfig: state.streamConfig,
    youtubeVideoId: extractYouTubeVideoId(state.streamConfig.youtubeUrl ?? ''),
    transcriptCount: state.transcriptEvents.length,
    instructionCount: state.extractedInstructions.length,
  });
}
