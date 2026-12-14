export function extractYouTubeVideoId(rawUrl: string): string | null {
  if (!rawUrl) return null;
  try {
    const u = new URL(rawUrl);
    if (u.hostname.includes('youtu.be')) {
      return u.pathname.replace('/', '') || null;
    }
    if (u.searchParams.get('v')) return u.searchParams.get('v');
    const liveMatch = u.pathname.match(/\/(?:live|embed|shorts)\/([A-Za-z0-9_-]{6,})/);
    return liveMatch ? liveMatch[1] : null;
  } catch {
    return null;
  }
}
