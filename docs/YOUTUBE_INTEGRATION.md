# YouTube Live Stream Integration

## Permitted Access & Compliance

- Embedding a public YouTube stream via `https://www.youtube-nocookie.com/embed/<videoId>` renders the official player only; it does **not** expose raw audio or live caption tracks.
- The platform never scrapes, downloads, or bypasses YouTube restrictions.
- Supported authorized providers (`AuthorizedStreamProvider` & `YouTubeStreamAccessInspector`):
  1. `SIMULATED_STREAM_EVENTS`
  2. `MANUAL_TRANSCRIPT`
  3. `CREATOR_STRUCTURED_SIGNALS`
  4. `AUTHORIZED_TRANSCRIPTION_FEED`
  5. `AUTHORIZED_LIVE_CAPTIONS` (external authorized feed required)
  6. `CREATOR_AUDIO_FEED` (external authorized feed + `OpenAICompatibleSTTProvider` configured with `AI_PROVIDER_API_KEY`)

## Bilingual Extraction & Context Pipeline

Implemented in `packages/strategy-engine/src/streamExtractor.ts` and mirrored in `backend/app/services/stream_worker.py`:
- **Languages**: Hindi (Devanagari & Romanized), English, and Hinglish.
- **Fields Extracted**: Index, Exchange, Strike, Explicit Expiry, CE/PE, BUY, SELL, WAIT, Conditional Entry, Stop Loss, Targets, Partial Exit, Full Exit, Break-Even Adjustment, Order Cancellation, Corrections (`isCorrection`), and Multi-Turn Context (`contextInherited`).
- **Safety Rejections**: `NON_EXECUTABLE_COMMENTARY`, `REJECTED_NEGATION`, `INCOMPLETE`, `AMBIGUOUS`, `DUPLICATE`, `CONTRADICTORY`, and `STALE`. Never invents missing strikes, expiries, or premiums.

## Automated Paper Trading & Persistent Worker

- **Paper Trading (`streamPaperTrader.ts`)**: Executes simulated fills with slippage and estimated charges in `youtube_stream` or `hybrid` modes (never live orders). In `hybrid` mode, cross-checks against the technical/Pine strategy engine before allowing entry.
- **Persistent Worker (`backend/app/services/stream_session_worker.py`)**: Provides heartbeat, disconnect/reconnect state tracking, event-hash deduplication, disk-backed restart recovery, emergency stop, and `STREAM_ENDED` gating (blocks new stream entries while continuing independent open position reconciliation).
