from pathlib import Path
from app.services.stream_session_worker import (
    OpenAICompatibleSTTProvider,
    PersistentStreamSessionWorker,
    YouTubeStreamAccessInspector,
)


def test_stream_worker_lifecycle_disconnect_and_restart_recovery(tmp_path: Path):
    state_file = tmp_path / "stream_state.json"
    worker = PersistentStreamSessionWorker(state_file=state_file)
    worker.open_positions = [{"trading_symbol": "NIFTY26D1724450CE", "qty": 75}]

    started = worker.start(
        provider_type="MANUAL_TRANSCRIPT",
        strategy_mode="hybrid",
        execution_mode="PAPER_TRADING",
        youtube_url="https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    )
    assert started["snapshot"]["state"] == "MONITORING"

    # First ingest accepted; repeated duplicate rejected
    res1 = worker.ingest_transcript("Nifty 24450 CE ko 96 ke upar buy karna", "NIFTY 50")
    assert res1["accepted"] is True
    dup = worker.ingest_transcript("Nifty 24450 CE ko 96 ke upar buy karna", "NIFTY 50")
    assert dup["accepted"] is False

    # Disconnect blocks new entries; reconnect restores monitoring
    worker.handle_disconnect()
    assert worker.state == "ERROR"
    assert worker.new_entries_blocked is True
    blocked_disc = worker.ingest_transcript("Nifty 24500 CE ko 80 ke upar buy karna")
    assert blocked_disc["accepted"] is False
    worker.reconnect()
    assert worker.state == "MONITORING"

    # Worker restart recovery from disk preserves events_processed and deduplication hashes
    recovered = PersistentStreamSessionWorker(state_file=state_file)
    assert recovered.state == "MONITORING"
    assert recovered.events_processed == 1
    dup_after_restart = recovered.ingest_transcript(
        "Nifty 24450 CE ko 96 ke upar buy karna", "NIFTY 50"
    )
    assert dup_after_restart["accepted"] is False

    # Stream ended blocks new stream entries while position reconciliation continues
    recovered.open_positions = [{"trading_symbol": "NIFTY26D1724450CE", "qty": 75}]
    recovered.mark_stream_ended()
    blocked_ended = recovered.ingest_transcript("Nifty 24500 PE ko 85 ke upar buy karna")
    assert blocked_ended["accepted"] is False
    rec = recovered.reconcile_positions()
    assert rec["new_stream_entries_blocked"] is True
    assert rec["positions_reconciled"] == 1


def test_youtube_access_policy_and_unconfigured_stt():
    inspector = YouTubeStreamAccessInspector("CREATOR_AUDIO_FEED", "https://youtube.com/live/abc123")
    access = inspector.check_access_permitted()
    assert access["requires_external_feed"] is True
    assert "do not expose raw audio" in access["limitation"]

    stt = OpenAICompatibleSTTProvider("https://api.openai.com/v1", "")
    assert stt.is_configured() is False
    out = stt.transcribe_chunk(b"audio", "hi")
    assert out["ok"] is False
