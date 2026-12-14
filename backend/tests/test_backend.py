from datetime import datetime
from fastapi.testclient import TestClient

from app.main import app
from app.core.config import IST_TZ
from app.core.security import decrypt_broker_token, encrypt_broker_token
from app.brokers.base import MockBrokerAdapter, OrderRequestDTO, parse_angel_scrip_master
from app.services.session_manager import evaluate_market_session
from app.services.stream_worker import (
    TranscriptExtractionRequest,
    extract_instruction_from_text,
)


client = TestClient(app)


def test_health_endpoint():
    res = client.get("/api/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "OK"
    assert data["live_trading_enabled"] is False


def test_brokers_status_endpoint():
    res = client.get("/api/brokers/status")
    assert res.status_code == 200
    ids = [b["broker_id"] for b in res.json()["brokers"]]
    assert ids == ["mock", "groww", "angel_one"]


def test_broker_token_encryption_roundtrip():
    secret = "super-secure-master-secret-key"
    token = "groww-session-token-12345"
    cipher = encrypt_broker_token(token, secret)
    assert cipher != token
    assert decrypt_broker_token(cipher, secret) == token


def test_mock_broker_idempotency_and_confirmation():
    broker = MockBrokerAdapter()
    unconfirmed = broker.submit_order(
        OrderRequestDTO(
            idempotency_key="k1",
            trading_symbol="NIFTY26D1724450CE",
            exchange="NFO",
            side="BUY",
            quantity=75,
            order_type="LIMIT",
            limit_price=96.0,
            explicit_confirmed=False,
        )
    )
    assert unconfirmed.status == "REJECTED"

    confirmed = broker.submit_order(
        OrderRequestDTO(
            idempotency_key="k1",
            trading_symbol="NIFTY26D1724450CE",
            exchange="NFO",
            side="BUY",
            quantity=75,
            order_type="LIMIT",
            limit_price=96.0,
            explicit_confirmed=True,
        )
    )
    assert confirmed.status == "FILLED"

    duplicate = broker.submit_order(
        OrderRequestDTO(
            idempotency_key="k1",
            trading_symbol="NIFTY26D1724450CE",
            exchange="NFO",
            side="BUY",
            quantity=75,
            order_type="LIMIT",
            limit_price=96.0,
            explicit_confirmed=True,
        )
    )
    assert duplicate.status == "REJECTED"


def test_hinglish_stream_extraction_rules():
    c = extract_instruction_from_text(
        TranscriptExtractionRequest(text="Nifty bullish lag raha hai")
    )
    assert c.validation_status == "NON_EXECUTABLE_COMMENTARY"

    neg = extract_instruction_from_text(
        TranscriptExtractionRequest(text="Abhi entry mat lena")
    )
    assert neg.validation_status == "REJECTED_NEGATION"

    buy = extract_instruction_from_text(
        TranscriptExtractionRequest(text="Nifty 26000 CE ko 80 ke upar buy karna")
    )
    assert buy.validation_status == "VALID"
    assert buy.strike == 26000
    assert buy.entry_premium == 80.0


def test_market_session_windows():
    open_dt = datetime(2026, 12, 14, 10, 30, tzinfo=IST_TZ)  # Monday
    assert evaluate_market_session(open_dt).phase == "OPEN"

    holiday_dt = datetime(2026, 12, 25, 10, 30, tzinfo=IST_TZ)  # Christmas holiday
    assert evaluate_market_session(holiday_dt).phase == "HOLIDAY"


def test_parse_angel_scrip_master():
    records = [
        {
            "token": "51001",
            "symbol": "NIFTY17DEC2424450CE",
            "name": "NIFTY",
            "expiry": "17DEC2026",
            "strike": "2445000.000000",
            "lotsize": "75",
            "instrumenttype": "OPTIDX",
            "exch_seg": "NFO",
        },
        {
            "token": "81002",
            "symbol": "SENSEX18DEC2480500PE",
            "name": "SENSEX",
            "expiry": "18DEC2026",
            "strike": "8050000.000000",
            "lotsize": "20",
            "instrumenttype": "OPTIDX",
            "exch_seg": "BFO",
        },
    ]
    nifty = parse_angel_scrip_master(records, "NIFTY 50")
    assert len(nifty) == 1
    assert nifty[0]["lot_size"] == 75
    assert nifty[0]["strike"] == 24450.0
    sensex = parse_angel_scrip_master(records, "SENSEX")
    assert len(sensex) == 1
    assert sensex[0]["lot_size"] == 20
    assert sensex[0]["strike"] == 80500.0
