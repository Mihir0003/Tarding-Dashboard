from datetime import datetime
from typing import Optional
from pydantic import BaseModel
from app.core.config import now_ist


NSE_BSE_HOLIDAYS_2026 = {
    "2026-01-26",
    "2026-03-03",
    "2026-03-26",
    "2026-03-31",
    "2026-04-03",
    "2026-04-14",
    "2026-05-01",
    "2026-05-28",
    "2026-06-26",
    "2026-09-14",
    "2026-10-02",
    "2026-10-20",
    "2026-11-10",
    "2026-11-24",
    "2026-12-25",
}


class SessionHealthDTO(BaseModel):
    ist_time: str
    ist_date: str
    phase: str
    trading_window_open: bool
    late_intraday_restricted: bool
    worker_heartbeat_utc: str
    stream_entries_blocked: bool


def evaluate_market_session(ref_ist: Optional[datetime] = None) -> SessionHealthDTO:
    dt = ref_ist or now_ist()
    date_str = dt.strftime("%Y-%m-%d")
    time_str = dt.strftime("%H:%M:%S IST")
    minutes = dt.hour * 60 + dt.minute

    if dt.weekday() >= 5:
        phase = "CLOSED"
        open_flag = False
        late = False
    elif date_str in NSE_BSE_HOLIDAYS_2026:
        phase = "HOLIDAY"
        open_flag = False
        late = False
    elif 540 <= minutes < 555:
        phase = "PRE_MARKET"
        open_flag = False
        late = False
    elif 555 <= minutes < 900:
        phase = "OPEN"
        open_flag = True
        late = False
    elif 900 <= minutes <= 930:
        phase = "LATE_SESSION_RESTRICTED"
        open_flag = True
        late = True
    else:
        phase = "CLOSED"
        open_flag = False
        late = False

    return SessionHealthDTO(
        ist_time=time_str,
        ist_date=date_str,
        phase=phase,
        trading_window_open=open_flag,
        late_intraday_restricted=late,
        worker_heartbeat_utc=datetime.utcnow().isoformat() + "Z",
        stream_entries_blocked=not open_flag,
    )
