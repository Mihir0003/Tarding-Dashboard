# Known Limitations & Remaining Blockers

1. **Missing Original Pine Script Source Files**: `strategies/pine/liquidity-hunter.pine` and `strategies/pine/htf-sweep-cisd.pine` are not present in the workspace. Strategy signals fall back safely to `NO_TRADE` / `WAIT` (with `PENDING_PINE_SOURCE` disclosure) until you provide both original files so exact Pine parity tests can be implemented.
2. **YouTube Public Stream Audio/Captions**: Public `youtube-nocookie.com` embeds do not grant programmatic access to raw audio or live captions. Use `/api/stream/inspect` (supports optional `YOUTUBE_API_KEY` for `LIVE`/`UPCOMING`/`ENDED` status), `AUTHORIZED_TRANSCRIPTION_FEED`, `CREATOR_STRUCTURED_SIGNALS`, `MANUAL_TRANSCRIPT`, or `SIMULATED_STREAM_EVENTS`.
3. **Broker Live Execution Locked (`LIVE_TRADING_ENABLED=false`)**: Real-money orders remain disabled across frontend & backend until you supply Groww / Angel One API credentials, satisfy SEBI dedicated static IP rules, apply Supabase migrations, verify 10-point compliance gates, and explicitly unlock live execution.
4. **Cloud CLI Authentication Required**:
   - **Vercel**: TLS certificate validation succeeded with `NODE_EXTRA_CA_CERTS="/etc/ssl/cert.pem"`, but the local Vercel CLI token is invalid (`vercel login` or Vercel Dashboard GitHub import needed).
   - **Render**: Blueprint `render.yaml` is ready; deploying an always-on backend (`~\$7/mo` Starter) requires Render login + paid-plan approval + static-IP verification if used for live trading.
   - **Supabase**: Migrations are ready; remote push requires your Supabase project URL and keys (local atomic snapshot persistence keeps single-instance state durable in the meantime).
