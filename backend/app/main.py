from pathlib import Path
from typing import Optional
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from app.brokers.base import (
    AngelOneBrokerAdapter,
    GrowwBrokerAdapter,
    MockBrokerAdapter,
)
from app.core.config import BackendSettings
from app.services.session_manager import evaluate_market_session
from app.services.stream_session_worker import (
    OpenAICompatibleSTTProvider,
    PersistentStreamSessionWorker,
)
from app.services.stream_worker import (
    TranscriptExtractionRequest,
    extract_instruction_from_text,
)

settings = BackendSettings()

app = FastAPI(
    title="Liquidity Intelligence V3 Backend",
    version="3.0.0",
    description="Persistent market session, broker abstraction, and stream worker service.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.allowed_origins),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Content-Type", "Authorization"],
)

mock_broker = MockBrokerAdapter()
groww_broker = GrowwBrokerAdapter(settings.groww_api_key, settings.groww_access_token)
angel_broker = AngelOneBrokerAdapter(
    settings.angel_api_key, settings.angel_client_code, settings.angel_static_ip
)

stream_worker = PersistentStreamSessionWorker(
    state_file=Path("/tmp/liquidity_intelligence_stream_state.json")
)
stt_provider = OpenAICompatibleSTTProvider(
    base_url=settings.ai_base_url,
    api_key=settings.ai_api_key,
)


class StreamSessionStartBody(BaseModel):
    provider_type: str = "SIMULATED_STREAM_EVENTS"
    strategy_mode: str = "hybrid"
    execution_mode: str = "PAPER_TRADING"
    youtube_url: str = ""


class StreamIngestBody(BaseModel):
    text: str
    default_index: Optional[str] = None


@app.get("/api/health")
def health():
    session = evaluate_market_session()
    return {
        "status": "OK",
        "service": "liquidity-intelligence-backend",
        "demo_mode": settings.demo_mode,
        "live_trading_enabled": settings.live_trading_enabled,
        "market_session": session.model_dump(),
        "stream_worker": stream_worker.get_snapshot().model_dump(),
        "stt_provider": {
            "name": stt_provider.provider_name(),
            "configured": stt_provider.is_configured(),
        },
    }


@app.get("/api/brokers/status")
def brokers_status():
    return {
        "brokers": [
            mock_broker.get_status().model_dump(),
            groww_broker.get_status().model_dump(),
            angel_broker.get_status().model_dump(),
        ]
    }


@app.get("/api/session/status")
def session_status():
    return evaluate_market_session().model_dump()


@app.post("/api/stream/extract")
def stream_extract(req: TranscriptExtractionRequest):
    return extract_instruction_from_text(req).model_dump()


@app.get("/api/stream/session/status")
def stream_session_status():
    return {
        "snapshot": stream_worker.get_snapshot().model_dump(),
        "reconciliation": stream_worker.reconcile_positions(),
    }


@app.post("/api/stream/session/start")
def stream_session_start(body: StreamSessionStartBody):
    try:
        return stream_worker.start(
            provider_type=body.provider_type,
            strategy_mode=body.strategy_mode,
            execution_mode=body.execution_mode,
            youtube_url=body.youtube_url,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/stream/session/pause")
def stream_session_pause():
    return {"snapshot": stream_worker.pause().model_dump()}


@app.post("/api/stream/session/resume")
def stream_session_resume():
    try:
        return {"snapshot": stream_worker.resume().model_dump()}
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))


@app.post("/api/stream/session/stop")
def stream_session_stop():
    return {"snapshot": stream_worker.stop().model_dump()}


@app.post("/api/stream/session/end")
def stream_session_end():
    return {
        "snapshot": stream_worker.mark_stream_ended().model_dump(),
        "reconciliation": stream_worker.reconcile_positions(),
    }


@app.post("/api/stream/session/emergency-stop")
def stream_session_emergency_stop():
    return {"snapshot": stream_worker.trigger_emergency_stop().model_dump()}


@app.post("/api/stream/ingest")
def stream_session_ingest(body: StreamIngestBody):
    return stream_worker.ingest_transcript(body.text, body.default_index)


@app.websocket("/ws/market")
async def market_ws(websocket: WebSocket):
    await websocket.accept()
    try:
        session = evaluate_market_session()
        await websocket.send_json(
            {
                "type": "HEARTBEAT",
                "is_simulated": settings.demo_mode,
                "market_session": session.model_dump(),
                "stream_worker": stream_worker.heartbeat().model_dump(),
            }
        )
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_json(
                    {
                        "type": "PONG",
                        "stream_worker": stream_worker.heartbeat().model_dump(),
                    }
                )
    except WebSocketDisconnect:
        return
