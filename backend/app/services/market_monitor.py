import asyncio
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

from pydantic import BaseModel

from app.core.config import BackendSettings
from app.services.session_manager import evaluate_market_session
from app.services.stream_session_worker import PersistentStreamSessionWorker


def evaluate_global_sessions(ref_utc: Optional[datetime] = None) -> Dict[str, Any]:
    """
    Computes multi-market exchange session states accounting for US Daylight Saving Time (America/New_York),
    India IST (Asia/Kolkata), 24/5 FX, and 24/7 Crypto.
    """
    now_utc = ref_utc or datetime.now(timezone.utc)
    if now_utc.tzinfo is None:
        now_utc = now_utc.replace(tzinfo=timezone.utc)

    ist_dt = now_utc.astimezone(ZoneInfo("Asia/Kolkata"))
    ny_dt = now_utc.astimezone(ZoneInfo("America/New_York"))
    india_sess = evaluate_market_session(ist_dt)

    ny_mins = ny_dt.hour * 60 + ny_dt.minute
    us_weekend = ny_dt.weekday() >= 5
    us_open = (not us_weekend) and (9 * 60 + 30 <= ny_mins < 16 * 60)
    us_dst = bool(ny_dt.dst() and ny_dt.dst().total_seconds() != 0)

    dow_utc = now_utc.weekday()  # Mon=0 .. Sun=6
    fx_closed = (dow_utc == 5) or (dow_utc == 6 and now_utc.hour < 22) or (dow_utc == 4 and now_utc.hour >= 22)

    return {
        "timestamp_utc": now_utc.isoformat().replace("+00:00", "Z"),
        "INDIA": india_sess.model_dump(),
        "USA": {
            "phase": "OPEN" if us_open else "CLOSED",
            "is_open": us_open,
            "is_dst_active": us_dst,
            "local_time": ny_dt.strftime("%Y-%m-%d %H:%M:%S %Z"),
        },
        "FOREX": {
            "phase": "CLOSED" if fx_closed else "OPEN",
            "is_open": not fx_closed,
        },
        "CRYPTO": {
            "phase": "OPEN",
            "is_open": True,
        },
    }


class DailyReportSnapshot(BaseModel):
    report_date_ist: str
    generated_at_utc: str
    session_phase: str
    ticks_completed: int
    reconciliation_runs: int
    open_positions_count: int
    stream_state: str
    new_stream_entries_blocked: bool
    emergency_stop: bool
    live_trading_enabled: bool
    is_simulated: bool


class MonitorStatusSnapshot(BaseModel):
    running: bool
    independent_of_browser: bool
    poll_interval_seconds: int
    ticks_completed: int
    reconciliation_runs: int
    last_heartbeat_utc: Optional[str]
    last_reconciliation_utc: Optional[str]
    session_phase: str
    trading_window_open: bool
    late_intraday_restricted: bool
    emergency_stop: bool
    stream_state: str
    open_positions_count: int
    daily_reports_count: int
    latest_daily_report: Optional[DailyReportSnapshot] = None
    global_sessions: Optional[Dict[str, Any]] = None


class ContinuousMarketMonitor:
    """
    Persistent FastAPI background worker that monitors IST market sessions (09:15-15:30 IST),
    maintains heartbeats, reconciles open positions independently of browser tabs or ended streams,
    and checkpoints recovery state + daily reports to disk.
    """

    def __init__(
        self,
        stream_worker: PersistentStreamSessionWorker,
        settings: BackendSettings,
        state_file: Optional[Path] = None,
        poll_interval_seconds: int = 15,
    ):
        self.stream_worker = stream_worker
        self.settings = settings
        self.state_file = state_file or Path("/tmp/liquidity_intelligence_monitor_state.json")
        self.poll_interval_seconds = poll_interval_seconds

        self.running: bool = False
        self.ticks_completed: int = 0
        self.reconciliation_runs: int = 0
        self.last_heartbeat_utc: Optional[str] = None
        self.last_reconciliation_utc: Optional[str] = None
        self.emergency_stop: bool = False
        self.daily_reports: List[DailyReportSnapshot] = []
        self._task: Optional[asyncio.Task[None]] = None
        self._load_checkpoint()

    def _utc_now(self) -> str:
        return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

    def _load_checkpoint(self) -> None:
        if not self.state_file.exists():
            return
        try:
            raw = json.loads(self.state_file.read_text(encoding="utf-8"))
            self.ticks_completed = int(raw.get("ticks_completed", 0))
            self.reconciliation_runs = int(raw.get("reconciliation_runs", 0))
            self.last_heartbeat_utc = raw.get("last_heartbeat_utc")
            self.last_reconciliation_utc = raw.get("last_reconciliation_utc")
            self.emergency_stop = bool(raw.get("emergency_stop", False))
            self.daily_reports = [
                DailyReportSnapshot(**item) for item in raw.get("daily_reports", [])
            ]
        except Exception:
            return

    def _save_checkpoint(self) -> None:
        self.state_file.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "ticks_completed": self.ticks_completed,
            "reconciliation_runs": self.reconciliation_runs,
            "last_heartbeat_utc": self.last_heartbeat_utc,
            "last_reconciliation_utc": self.last_reconciliation_utc,
            "emergency_stop": self.emergency_stop,
            "daily_reports": [r.model_dump() for r in self.daily_reports[-30:]],
        }
        self.state_file.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    async def run_once(self, ref_ist: Optional[datetime] = None) -> MonitorStatusSnapshot:
        session = evaluate_market_session(ref_ist)
        now_utc = self._utc_now()
        self.ticks_completed += 1
        self.last_heartbeat_utc = now_utc

        if self.emergency_stop and not self.stream_worker.emergency_stop:
            self.stream_worker.trigger_emergency_stop()

        # Reconcile open positions independently of browser or ended stream
        reconcile = self.stream_worker.reconcile_positions()
        self.reconciliation_runs += 1
        self.last_reconciliation_utc = reconcile["heartbeat_utc"]

        # Automatically generate post-market snapshot once per IST date when market closes after session
        if session.phase == "CLOSED":
            already_generated = any(
                r.report_date_ist == session.ist_date for r in self.daily_reports
            )
            if not already_generated:
                self.generate_daily_report(ref_ist=ref_ist)

        self._save_checkpoint()
        return self.get_status(ref_ist=ref_ist)

    def generate_daily_report(self, ref_ist: Optional[datetime] = None) -> DailyReportSnapshot:
        session = evaluate_market_session(ref_ist)
        snap = self.stream_worker.get_snapshot()
        report = DailyReportSnapshot(
            report_date_ist=session.ist_date,
            generated_at_utc=self._utc_now(),
            session_phase=session.phase,
            ticks_completed=self.ticks_completed,
            reconciliation_runs=self.reconciliation_runs,
            open_positions_count=snap.open_positions_monitored,
            stream_state=snap.state,
            new_stream_entries_blocked=snap.new_entries_blocked or not session.trading_window_open,
            emergency_stop=self.emergency_stop or snap.emergency_stop,
            live_trading_enabled=self.settings.live_trading_enabled,
            is_simulated=self.settings.demo_mode,
        )
        self.daily_reports = [
            r for r in self.daily_reports if r.report_date_ist != report.report_date_ist
        ]
        self.daily_reports.insert(0, report)
        self._save_checkpoint()
        return report

    def trigger_emergency_stop(self) -> MonitorStatusSnapshot:
        self.emergency_stop = True
        self.stream_worker.trigger_emergency_stop()
        self._save_checkpoint()
        return self.get_status()

    def clear_emergency_stop(self) -> MonitorStatusSnapshot:
        self.emergency_stop = False
        self.stream_worker.emergency_stop = False
        self._save_checkpoint()
        return self.get_status()

    def get_status(self, ref_ist: Optional[datetime] = None) -> MonitorStatusSnapshot:
        session = evaluate_market_session(ref_ist)
        snap = self.stream_worker.get_snapshot()
        return MonitorStatusSnapshot(
            running=self.running,
            independent_of_browser=True,
            poll_interval_seconds=self.poll_interval_seconds,
            ticks_completed=self.ticks_completed,
            reconciliation_runs=self.reconciliation_runs,
            last_heartbeat_utc=self.last_heartbeat_utc,
            last_reconciliation_utc=self.last_reconciliation_utc,
            session_phase=session.phase,
            trading_window_open=session.trading_window_open,
            late_intraday_restricted=session.late_intraday_restricted,
            emergency_stop=self.emergency_stop or snap.emergency_stop,
            stream_state=snap.state,
            open_positions_count=snap.open_positions_monitored,
            daily_reports_count=len(self.daily_reports),
            latest_daily_report=self.daily_reports[0] if self.daily_reports else None,
            global_sessions=evaluate_global_sessions(),
        )

    async def _loop(self) -> None:
        while self.running:
            try:
                await self.run_once()
            except Exception:
                pass
            await asyncio.sleep(self.poll_interval_seconds)

    def start(self) -> None:
        if self.running:
            return
        self.running = True
        self._task = asyncio.create_task(self._loop())

    async def stop(self) -> None:
        self.running = False
        if self._task is not None:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None
        self._save_checkpoint()
