from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from app.brokers.base import (
    AngelOneBrokerAdapter,
    GrowwBrokerAdapter,
    MockBrokerAdapter,
)
from app.core.config import BackendSettings
from app.services.session_manager import evaluate_market_session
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


@app.get("/api/health")
def health():
    session = evaluate_market_session()
    return {
        "status": "OK",
        "service": "liquidity-intelligence-backend",
        "demo_mode": settings.demo_mode,
        "live_trading_enabled": settings.live_trading_enabled,
        "market_session": session.model_dump(),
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
            }
        )
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_json({"type": "PONG"})
    except WebSocketDisconnect:
        return
