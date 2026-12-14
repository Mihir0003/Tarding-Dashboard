import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { extractYouTubeVideoId } from '@/lib/server/youtube';

const InspectSchema = z.object({
  youtubeUrl: z.string().url(),
});

export async function POST(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'stream-inspect');
  if ('error' in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = InspectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Valid YouTube URL is required.' }, { status: 400 });
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(parsed.data.youtubeUrl);
  } catch {
    return NextResponse.json({ error: 'Malformed URL.' }, { status: 400 });
  }

  const allowedHosts = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtube-nocookie.com'];
  if (!allowedHosts.includes(parsedUrl.hostname.toLowerCase())) {
    return NextResponse.json(
      { error: 'Only official YouTube URLs (youtube.com / youtu.be) are permitted.' },
      { status: 400 },
    );
  }

  const videoId = extractYouTubeVideoId(parsed.data.youtubeUrl);
  if (!videoId) {
    return NextResponse.json({ error: 'Could not extract YouTube video ID from URL.' }, { status: 400 });
  }

  const startMs = Date.now();
  let title: string | null = null;
  let channelName: string | null = null;
  let channelUrl: string | null = null;
  let oembedReachable = false;

  try {
    const oeRes = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
      { signal: AbortSignal.timeout(4000) },
    );
    if (oeRes.ok) {
      const oe = (await oeRes.json()) as {
        title?: string;
        author_name?: string;
        author_url?: string;
      };
      title = oe.title ?? null;
      channelName = oe.author_name ?? null;
      channelUrl = oe.author_url ?? null;
      oembedReachable = true;
    }
  } catch {
    oembedReachable = false;
  }

  let broadcastStatus: 'LIVE' | 'UPCOMING' | 'ENDED' | 'UNKNOWN_WITHOUT_YOUTUBE_API_KEY' =
    'UNKNOWN_WITHOUT_YOUTUBE_API_KEY';

  const ytApiKey = process.env.YOUTUBE_API_KEY;
  if (ytApiKey) {
    try {
      const ytRes = await fetch(
        `https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails,snippet&id=${encodeURIComponent(videoId)}&key=${encodeURIComponent(ytApiKey)}`,
        { signal: AbortSignal.timeout(4000) },
      );
      if (ytRes.ok) {
        const yt = (await ytRes.json()) as {
          items?: Array<{
            snippet?: { liveBroadcastContent?: string; channelTitle?: string; title?: string };
          }>;
        };
        const item = yt.items?.[0];
        if (item?.snippet) {
          title = title ?? item.snippet.title ?? null;
          channelName = channelName ?? item.snippet.channelTitle ?? null;
          const statusRaw = item.snippet.liveBroadcastContent;
          if (statusRaw === 'live') broadcastStatus = 'LIVE';
          else if (statusRaw === 'upcoming') broadcastStatus = 'UPCOMING';
          else broadcastStatus = 'ENDED';
        }
      }
    } catch {
      // Retain UNKNOWN_WITHOUT_YOUTUBE_API_KEY on network failure
    }
  }

  return NextResponse.json({
    valid: true,
    videoId,
    embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}`,
    title,
    channelName,
    channelUrl,
    oembedReachable,
    broadcastStatus,
    processingDelayMs: Date.now() - startMs,
    permittedSources: {
      officialEmbedPlayer: true,
      rawAudioExtractionFromPublicVideo: false,
      rawCaptionExtractionFromPublicVideo: false,
      authorizedExternalFeedSupported: true,
      manualAndSimulatedInputsSupported: true,
    },
    limitation:
      'Public YouTube videos/embeds do not grant raw audio or caption extraction. Connect an authorized creator audio/transcription feed, webhook, or manual/simulated input.',
  });
}
