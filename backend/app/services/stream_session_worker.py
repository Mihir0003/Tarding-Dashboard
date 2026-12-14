from __future__ import annotations

import hashlib
import json
from abc import ABC, abstractmethod
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
from pydantic import BaseModel

from app.services.stream_worker import (
    TranscriptExtractionRequest,
    extract_instruction_from_text,
)


PERMITTED_STREAM_PROVIDERS = {
    "CREATOR_AUDIO_FEED",
    "AUTHORIZED_LIVE_CAPTIONS",
    "AUTHORIZED_TRANSCRIPTION_FEED",
    "CREATOR_STRUCTURED_SIGNALS",
    "MANUAL_TRANSCRIPT",
    "SIMULATED_STREAM_EVENTS",
}


class StreamingSTTProvider(ABC):
    @abstractmethod
    def provider_name(self) -> str:
        ...

    @abstractmethod
    def is_configured(self) -> bool:
        ...

    @abstractmethod
    def transcribe_chunk(self, audio_bytes: bytes, language_hint: str = "hi") -> Dict[str, Any]:
        ...


class OpenAICompatibleSTTProvider(StreamingSTTProvider):
    """Streaming STT adapter for Hindi, English, and Hinglish audio chunks."""

    def __init__(self, base_url: str, api_key: str, model: str = "whisper-1") -> None:
        self._base_url = base_url
        self._api_key = api_key
        self._model = model

    def provider_name(self) -> str:
        return f"OpenAI-Compatible STT ({self._model})"

    def is_configured(self) -> bool:
        return bool(self._api_key)

    def transcribe_chunk(self, audio_bytes: bytes, language_hint: str = "hi") -> Dict[str, Any]:
        if not self._api_key:
            return {
                "ok": False,
                "reason": "AI_PROVIDER_API_KEY not configured; audio transcription disabled without inventing text.",
                "text": None,
            }
        return {
            "ok": False,
            "reason": "Direct audio byte relay requires authorized creator audio feed upload.",
            "text": None,
            "bytes_received": len(audio_bytes),
            "language_hint": language_hint,
        }


class AuthorizedStreamProvider(ABC):
    @abstractmethod
    def check_access_permitted(self) -> Dict[str, Any]:
        ...


class YouTubeStreamAccessInspector(AuthorizedStreamProvider):
    def __init__(self, provider_type: str, youtube_url: str = "") -> None:
        self.provider_type = provider_type
        self.youtube_url = youtube_url

    def check_access_permitted(self) -> Dict[str, Any]:
        if self.provider_type not in PERMITTED_STREAM_PROVIDERS:
            return {
                "permitted": False,
                "reason": f"Unsupported stream provider {self.provider_type}.",
            }
        if self.provider_type in {"CREATOR_AUDIO_FEED", "AUTHORIZED_LIVE_CAPTIONS"}:
            return {
                "permitted": True,
                "requires_external_feed": True,
                "limitation": (
                    "Official YouTube iframe embeds do not expose raw audio or caption tracks. "
                    "Connect an authorized external feed or use Manual / Simulated events."
                ),
            }
        return {
            "permitted": True,
            "requires_external_feed": False,
            "limitation": None,
        }


class StreamSessionStateSnapshot(BaseModel):
    session_id: str
    state: str  # IDLE | MONITORING | PAUSED | STOPPED | STREAM_ENDED | ERROR
    provider_type: str
    strategy_mode: str
    execution_mode: str
    youtube_url: str
    new_entries_blocked: bool
    emergency_stop: bool
    reconnect_attempts: int
    last_heartbeat_utc: str
    open_positions_monitored: int
    seen_event_hashes: List[str]
    events_processed: int


class PersistentStreamSessionWorker:
    """
    Persistent background session worker for continuous market-hours stream monitoring.
    Supports heartbeat, reconnection, stream-end detection, deduplication,
    emergency stop, and disk-backed state recovery across worker restarts.
    """

    def __init__(self, state_file: Optional[Path] = None) -> None:
        self._state_file = state_file
        self.session_id = "default-session"
        self.state = "IDLE"
        self.provider_type = "SIMULATED_STREAM_EVENTS"
        self.strategy_mode = "hybrid"
        self.execution_mode = "PAPER_TRADING"
        self.youtube_url = ""
        self.new_entries_blocked = False
        self.emergency_stop = False
        self.reconnect_attempts = 0
        self.last_heartbeat_utc = self._utc_now()
        self.open_positions: List[Dict[str, Any]] = []
        self.seen_event_hashes: set[str] = set()
        self.events_processed = 0

        if self._state_file and self._state_file.exists():
            self.recover_from_disk()

    @staticmethod
    def _utc_now() -> str:
        return datetime.now(tz=timezone.utc).isoformat()

    def _checkpoint(self) -> None:
        if not self._state_file:
            return
        self._state_file.parent.mkdir(parents=True, exist_ok=True)
        snap = self.get_snapshot()
        self._state_file.write_text(snap.model_dump_json(indent=2), encoding="utf-8")

    def recover_from_disk(self) -> bool:
        if not self._state_file or not self._state_file.exists():
            return False
        raw = json.loads(self._state_file.read_text(encoding="utf-8"))
        snap = StreamSessionStateSnapshot(**raw)
        self.session_id = snap.session_id
        self.state = snap.state
        self.provider_type = snap.provider_type
        self.strategy_mode = snap.strategy_mode
        self.execution_mode = snap.execution_mode
        self.youtube_url = snap.youtube_url
        self.new_entries_blocked = snap.new_entries_blocked
        self.emergency_stop = snap.emergency_stop
        self.reconnect_attempts = snap.reconnect_attempts
        self.seen_event_hashes = set(snap.seen_event_hashes)
        self.events_processed = snap.events_processed
        self.last_heartbeat_utc = self._utc_now()
        return True

    def start(
        self,
        provider_type: str = "SIMULATED_STREAM_EVENTS",
        strategy_mode: str = "hybrid",
        execution_mode: str = "PAPER_TRADING",
        youtube_url: str = "",
    ) -> Dict[str, Any]:
        if execution_mode == "CONFIRMED_LIVE":
            raise ValueError("Unattended CONFIRMED_LIVE execution from stream is forbidden.")
        inspector = YouTubeStreamAccessInspector(provider_type, youtube_url)
        access = inspector.check_access_permitted()
        if not access["permitted"]:
            raise ValueError(access["reason"])

        self.provider_type = provider_type
        self.strategy_mode = strategy_mode
        self.execution_mode = execution_mode
        self.youtube_url = youtube_url
        self.state = "MONITORING"
        self.new_entries_blocked = False
        self.emergency_stop = False
        self.reconnect_attempts = 0
        self.last_heartbeat_utc = self._utc_now()
        self._checkpoint()
        return {"snapshot": self.get_snapshot().model_dump(), "access": access}

    def pause(self) -> StreamSessionStateSnapshot:
        self.state = "PAUSED"
        self.last_heartbeat_utc = self._utc_now()
        self._checkpoint()
        return self.get_snapshot()

    def resume(self) -> StreamSessionStateSnapshot:
        if self.state == "STREAM_ENDED":
            raise ValueError("Cannot resume ended stream; start a new session.")
        self.state = "MONITORING"
        self.new_entries_blocked = False
        self.last_heartbeat_utc = self._utc_now()
        self._checkpoint()
        return self.get_snapshot()

    def stop(self) -> StreamSessionStateSnapshot:
        self.state = "STOPPED"
        self.new_entries_blocked = True
        self.last_heartbeat_utc = self._utc_now()
        self._checkpoint()
        return self.get_snapshot()

    def handle_disconnect(self) -> StreamSessionStateSnapshot:
        self.reconnect_attempts += 1
        self.state = "ERROR"
        self.new_entries_blocked = True
        self.last_heartbeat_utc = self._utc_now()
        self._checkpoint()
        return self.get_snapshot()

    def reconnect(self) -> StreamSessionStateSnapshot:
        if self.emergency_stop:
            raise ValueError("Cannot reconnect while emergency stop is active.")
        self.state = "MONITORING"
        self.new_entries_blocked = False
        self.last_heartbeat_utc = self._utc_now()
        self._checkpoint()
        return self.get_snapshot()

    def mark_stream_ended(self) -> StreamSessionStateSnapshot:
        self.state = "STREAM_ENDED"
        self.new_entries_blocked = True
        self.last_heartbeat_utc = self._utc_now()
        self._checkpoint()
        return self.get_snapshot()

    def trigger_emergency_stop(self) -> StreamSessionStateSnapshot:
        self.emergency_stop = True
        self.state = "STOPPED"
        self.new_entries_blocked = True
        self.last_heartbeat_utc = self._utc_now()
        self._checkpoint()
        return self.get_snapshot()

    def heartbeat(self) -> StreamSessionStateSnapshot:
        self.last_heartbeat_utc = self._utc_now()
        return self.get_snapshot()

    def reconcile_positions(self) -> Dict[str, Any]:
        """Continues independent monitoring of open positions even if stream stopped/ended."""
        self.last_heartbeat_utc = self._utc_now()
        return {
            "stream_state": self.state,
            "new_stream_entries_blocked": self.new_entries_blocked,
            "positions_reconciled": len(self.open_positions),
            "heartbeat_utc": self.last_heartbeat_utc,
        }

    def ingest_transcript(self, text: str, default_index: Optional[str] = None) -> Dict[str, Any]:
        if self.emergency_stop:
            return {"accepted": False, "reason": "Emergency stop is active."}
        if self.state != "MONITORING" or self.new_entries_blocked:
            return {
                "accepted": False,
                "reason": f"Stream state is {self.state}; new stream-derived entries are blocked.",
            }

        event_hash = hashlib.sha256(text.strip().lower().encode("utf-8")).hexdigest()[:16]
        if event_hash in self.seen_event_hashes:
            return {
                "accepted": False,
                "reason": "Duplicate transcript event rejected by worker deduplication.",
            }

        self.seen_event_hashes.add(event_hash)
        self.events_processed += 1
        extracted = extract_instruction_from_text(
            TranscriptExtractionRequest(text=text, default_index=default_index)
        )
        self.last_heartbeat_utc = self._utc_now()
        self._checkpoint()
        return {
            "accepted": True,
            "extraction": extracted.model_dump(),
            "events_processed": self.events_processed,
        }

    def get_snapshot(self) -> StreamSessionStateSnapshot:
        return StreamSessionStateSnapshot(
            session_id=self.session_id,
            state=self.state,
            provider_type=self.provider_type,
            strategy_mode=self.strategy_mode,
            execution_mode=self.execution_mode,
            youtube_url=self.youtube_url,
            new_entries_blocked=self.new_entries_blocked,
            emergency_stop=self.emergency_stop,
            reconnect_attempts=self.reconnect_attempts,
            last_heartbeat_utc=self.last_heartbeat_utc,
            open_positions_monitored=len(self.open_positions),
            seen_event_hashes=sorted(self.seen_event_hashes),
            events_processed=self.events_processed,
        )
