from datetime import datetime, timedelta, timezone
from pathlib import Path
import asyncio
from fastapi.testclient import TestClient

from app.core.config import BackendSettings
from app.main import app
from app.services.market_monitor import ContinuousMarketMonitor, evaluate_global_sessions
from app.services.stream_session_worker import PersistentStreamSessionWorker

IST_TZ = timezone(timedelta(hours=5, minutes=30))


def test_continuous_market_monitor_ticks_reconciles_and_recovers(tmp_path: Path):
    stream_file = tmp_path / "stream.json"
    monitor_file = tmp_path / "monitor.json"

    stream_worker = PersistentStreamSessionWorker(state_file=stream_file)
    stream_worker.open_positions = [{"trading_symbol": "NIFTY26D1724450CE", "qty": 75}]
    stream_worker.start(
        provider_type="MANUAL_TRANSCRIPT",
        strategy_mode="hybrid",
        execution_mode="PAPER_TRADING",
        youtube_url="https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    )

    monitor = ContinuousMarketMonitor(
        stream_worker=stream_worker,
        settings=BackendSettings(),
        state_file=monitor_file,
    )

    # Active IST market session (Wednesday 10:30 IST)
    open_ist = datetime(2026, 12, 16, 10, 30, 0, tzinfo=IST_TZ)
    snap_open = asyncio.run(monitor.run_once(ref_ist=open_ist))
    assert snap_open.independent_of_browser is True
    assert snap_open.trading_window_open is True
    assert snap_open.ticks_completed == 1
    assert snap_open.reconciliation_runs == 1

    # Ending stream blocks new entries while monitor still reconciles open positions
    stream_worker.mark_stream_ended()
    snap_ended = asyncio.run(monitor.run_once(ref_ist=open_ist))
    assert snap_ended.stream_state == "STREAM_ENDED"
    assert snap_ended.reconciliation_runs == 2
    assert snap_ended.open_positions_count == 1

    # Closed IST session generates daily post-market report
    closed_ist = datetime(2026, 12, 16, 15, 45, 0, tzinfo=IST_TZ)
    snap_closed = asyncio.run(monitor.run_once(ref_ist=closed_ist))
    assert snap_closed.session_phase == "CLOSED"
    assert snap_closed.daily_reports_count == 1
    assert snap_closed.latest_daily_report is not None
    assert snap_closed.latest_daily_report.new_stream_entries_blocked is True

    # Restart recovery restores ticks, reconciliations, and daily reports from disk
    reloaded = ContinuousMarketMonitor(
        stream_worker=stream_worker,
        settings=BackendSettings(),
        state_file=monitor_file,
    )
    restored = reloaded.get_status(ref_ist=closed_ist)
    assert restored.ticks_completed == 3
    assert restored.reconciliation_runs == 3
    assert restored.daily_reports_count == 1


def test_monitor_http_endpoints():
    client = TestClient(app)
    res_status = client.get("/api/monitor/status")
    assert res_status.status_code == 200
    assert res_status.json()["independent_of_browser"] is True

    res_tick = client.post("/api/monitor/tick")
    assert res_tick.status_code == 200
    assert res_tick.json()["ticks_completed"] >= 1

    res_reports = client.get("/api/reports/daily")
    assert res_reports.status_code == 200
    assert len(res_reports.json()["reports"]) >= 1


def test_global_session_dst_and_crypto_availability():
    summer = evaluate_global_sessions(datetime(2026, 7, 15, 15, 0, 0, tzinfo=timezone.utc))
    assert summer["USA"]["is_dst_active"] is True
    assert summer["USA"]["is_open"] is True
    assert summer["CRYPTO"]["is_open"] is True

    winter = evaluate_global_sessions(datetime(2026, 12, 15, 15, 0, 0, tzinfo=timezone.utc))
    assert winter["USA"]["is_dst_active"] is False
    assert winter["USA"]["is_open"] is True

