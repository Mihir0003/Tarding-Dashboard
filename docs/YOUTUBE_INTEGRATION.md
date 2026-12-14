# YouTube Live Stream Integration

## Authorized Input Providers

1. `SIMULATED_STREAM_EVENTS` (active in Demo Mode)
2. `MANUAL_TRANSCRIPT` (active for manual Hindi/English/Hinglish validation)
3. `CREATOR_STRUCTURED_SIGNALS`
4. `AUTHORIZED_TRANSCRIPTION_FEED`
5. `AUTHORIZED_LIVE_CAPTIONS`
6. `CREATOR_AUDIO_FEED`

## YouTube Compliance & Technical Limitations

- Embedding a public YouTube stream via `youtube-nocookie.com/embed/<id>` displays the official video player only.
- It does **not** grant programmatic access to raw audio or live caption streams.
- The platform does not scrape or bypass YouTube access controls. When an external authorized audio/caption feed is not connected, `/api/stream/start` explicitly surfaces a limitation notice and falls back cleanly to manual or simulated inputs.

## Bilingual / Hinglish Instruction Extraction (`streamExtractor.ts`)

- Treats all transcript text as **untrusted input**.
- Classifies pure commentary (e.g. `"Nifty bullish lag raha hai"`) as `NON_EXECUTABLE_COMMENTARY`.
- Enforces negation blocking (e.g. `"Abhi entry mat lena"` -> `REJECTED_NEGATION`).
- Parses conditional triggers (`"26000 CE ko 80 ke upar buy karna"`), partial exits (`"Half quantity book karo"`), and breakeven adjustments (`"SL cost to cost karo"`).
- Rejects stale (>180s) and contradictory instructions. Never invents missing strikes, expiries, or premiums.
