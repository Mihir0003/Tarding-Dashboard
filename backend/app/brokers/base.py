from abc import ABC, abstractmethod
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from pydantic import BaseModel


GROWW_API_BASE = "https://api.groww.in"
ANGEL_ONE_API_BASE = "https://apiconnect.angelone.in"
ANGEL_ONE_SCRIP_MASTER_URL = (
    "https://margincalculator.angelone.in/OpenAPI_File/files/OpenAPIScripMaster.json"
)


class BrokerStatusDTO(BaseModel):
    broker_id: str
    display_name: str
    status: str
    market_data_permission: bool
    execution_permission: bool
    available_funds_inr: float
    is_simulated: bool
    static_ip_required: bool
    static_ip_configured: bool
    notes: str


class OrderRequestDTO(BaseModel):
    idempotency_key: str
    trading_symbol: str
    exchange: str
    side: str
    quantity: int
    order_type: str
    limit_price: Optional[float] = None
    explicit_confirmed: bool = False


class OrderResponseDTO(BaseModel):
    order_id: str
    status: str
    filled_quantity: int
    average_price: Optional[float] = None
    message: str


def parse_angel_scrip_master(records: List[Dict[str, Any]], index_symbol: str) -> List[Dict[str, Any]]:
    target_exch = "BFO" if index_symbol == "SENSEX" else "NFO"
    target_name = "SENSEX" if index_symbol == "SENSEX" else "NIFTY"
    out: List[Dict[str, Any]] = []
    for r in records:
        if r.get("exch_seg") != target_exch or r.get("name") != target_name:
            continue
        inst_type = str(r.get("instrumenttype", ""))
        if not inst_type.startswith("OPT"):
            continue
        sym = str(r.get("symbol", ""))
        if not (sym.endswith("CE") or sym.endswith("PE")):
            continue
        raw_strike = float(r.get("strike", 0) or 0)
        strike = raw_strike / 100.0 if raw_strike > 100000 else raw_strike
        lot_size = int(float(r.get("lotsize", 0) or 0))
        if lot_size <= 0:
            continue
        out.append(
            {
                "exchange": target_exch,
                "trading_symbol": sym,
                "instrument_token": str(r.get("token", "")),
                "underlying": index_symbol,
                "strike": strike,
                "expiry": r.get("expiry") or None,
                "option_type": "CE" if sym.endswith("CE") else "PE",
                "lot_size": lot_size,
                "verified": True,
            }
        )
    return out


class BrokerAdapter(ABC):
    @abstractmethod
    def get_status(self) -> BrokerStatusDTO:
        ...

    @abstractmethod
    def get_funds(self) -> float:
        ...

    @abstractmethod
    def submit_order(self, order: OrderRequestDTO) -> OrderResponseDTO:
        ...


class MockBrokerAdapter(BrokerAdapter):
    def __init__(self, initial_funds_inr: float = 100000.0) -> None:
        self._funds = initial_funds_inr
        self._seen_keys: set[str] = set()

    def get_status(self) -> BrokerStatusDTO:
        return BrokerStatusDTO(
            broker_id="mock",
            display_name="MockBroker (Simulated Paper Engine)",
            status="CONNECTED",
            market_data_permission=True,
            execution_permission=True,
            available_funds_inr=self._funds,
            is_simulated=True,
            static_ip_required=False,
            static_ip_configured=True,
            notes="Simulated paper trading adapter isolated from live broker ledgers.",
        )

    def get_funds(self) -> float:
        return self._funds

    def submit_order(self, order: OrderRequestDTO) -> OrderResponseDTO:
        if not order.explicit_confirmed:
            return OrderResponseDTO(
                order_id="",
                status="REJECTED",
                filled_quantity=0,
                average_price=None,
                message="Explicit confirmation required before order submission.",
            )
        if order.idempotency_key in self._seen_keys:
            return OrderResponseDTO(
                order_id="",
                status="REJECTED",
                filled_quantity=0,
                average_price=None,
                message="Duplicate order prevented by idempotency key.",
            )
        self._seen_keys.add(order.idempotency_key)
        fill_price = order.limit_price or 100.0
        return OrderResponseDTO(
            order_id=f"MOCK-{int(datetime.now(tz=timezone.utc).timestamp())}",
            status="FILLED",
            filled_quantity=order.quantity,
            average_price=fill_price,
            message="Simulated paper fill complete.",
        )


class GrowwBrokerAdapter(BrokerAdapter):
    """Official Groww Trade API v1 adapter (https://api.groww.in/v1/...)."""

    def __init__(self, api_key: str, access_token: str) -> None:
        self._api_key = api_key
        self._access_token = access_token

    def get_status(self) -> BrokerStatusDTO:
        configured = bool(self._api_key or self._access_token)
        return BrokerStatusDTO(
            broker_id="groww",
            display_name="Groww Trading API",
            status="CONNECTED" if self._access_token else ("REQUIRES_AUTH" if not configured else "REQUIRES_AUTH"),
            market_data_permission=bool(self._access_token),
            execution_permission=False,
            available_funds_inr=0.0,
            is_simulated=False,
            static_ip_required=True,
            static_ip_configured=False,
            notes=(
                "Official Groww Trade API v1 configured (daily token expiry ~06:00 IST)."
                if self._access_token
                else "Groww API key/access token not configured. Never collect personal Groww passwords."
            ),
        )

    def get_funds(self) -> float:
        return 0.0

    def submit_order(self, order: OrderRequestDTO) -> OrderResponseDTO:
        return OrderResponseDTO(
            order_id="",
            status="REJECTED",
            filled_quantity=0,
            average_price=None,
            message="Live Groww order submission requires LIVE_TRADING_ENABLED=true, valid token, and static IP compliance.",
        )


class AngelOneBrokerAdapter(BrokerAdapter):
    """Official Angel One SmartAPI adapter (https://apiconnect.angelone.in/rest/...)."""

    def __init__(self, api_key: str, client_code: str, static_ip: str) -> None:
        self._api_key = api_key
        self._client_code = client_code
        self._static_ip = static_ip

    def get_status(self) -> BrokerStatusDTO:
        configured = bool(self._api_key and self._client_code)
        ip_ok = bool(self._static_ip)
        return BrokerStatusDTO(
            broker_id="angel_one",
            display_name="Angel One SmartAPI",
            status="CONNECTED" if (configured and ip_ok) else "REQUIRES_AUTH",
            market_data_permission=configured,
            execution_permission=False,
            available_funds_inr=0.0,
            is_simulated=False,
            static_ip_required=True,
            static_ip_configured=ip_ok,
            notes=(
                "Angel One SmartAPI & static IP configured."
                if (configured and ip_ok)
                else "Requires SmartAPI Key, Client Code, MPIN, TOTP, and whitelisted static outbound IP."
            ),
        )

    def get_funds(self) -> float:
        return 0.0

    def submit_order(self, order: OrderRequestDTO) -> OrderResponseDTO:
        return OrderResponseDTO(
            order_id="",
            status="REJECTED",
            filled_quantity=0,
            average_price=None,
            message="Live Angel One order submission requires LIVE_TRADING_ENABLED=true, TOTP session, and verified static IP.",
        )
