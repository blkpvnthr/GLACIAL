"""Market-data request/response contracts (M7, directives §2/§3).

The GLACIAL backend proxies these from the C-Engine opsgateway inside the shared
`Envelope` (provenance carried on the envelope). These models document the payload the
proxy forwards and validate query parameters; the authoritative producer is the opsgateway
(opsgateway/models.py), which reads genuine Alpaca data read-only.
"""

from __future__ import annotations

from enum import Enum
from typing import Any, Optional

from pydantic import BaseModel, Field


class Timeframe(str, Enum):
    D1 = "1D"
    D5 = "5D"
    M1 = "1M"
    M3 = "3M"
    M6 = "6M"
    YTD = "YTD"
    Y1 = "1Y"


# Requested timeframe → (Alpaca bar resolution, lookback). Documented + applied server-side.
TIMEFRAME_RESOLUTION: dict[str, dict[str, str]] = {
    "1D": {"resolution": "5Min", "lookback": "1 session"},
    "5D": {"resolution": "15Min", "lookback": "5 sessions"},
    "1M": {"resolution": "1Day", "lookback": "~22 sessions"},
    "3M": {"resolution": "1Day", "lookback": "~66 sessions"},
    "6M": {"resolution": "1Day", "lookback": "~132 sessions"},
    "YTD": {"resolution": "1Day", "lookback": "since Jan 1"},
    "1Y": {"resolution": "1Day", "lookback": "~252 sessions"},
}


class MoverCategory(str, Enum):
    GAINERS = "gainers"
    LOSERS = "losers"
    MOST_ACTIVE = "most_active"


class AssetClass(str, Enum):
    US_EQUITY = "us_equity"
    CRYPTO = "crypto"


class ClockData(BaseModel):
    is_open: bool
    session: str
    timestamp: Optional[str] = None
    next_open: Optional[str] = None
    next_close: Optional[str] = None


class Snapshot(BaseModel):
    symbol: str
    price: Optional[float] = None
    prev_close: Optional[float] = None
    change: Optional[float] = None
    change_pct: Optional[float] = None
    volume: Optional[float] = None
    day_high: Optional[float] = None
    day_low: Optional[float] = None
    bid: Optional[float] = None
    ask: Optional[float] = None
    latest_trade_ts: Optional[str] = None
    feed: Optional[str] = None
    stale: bool = False


class Bar(BaseModel):
    t: str
    o: float
    h: float
    low: float = Field(..., alias="l")
    c: float
    v: float
    model_config = {"populate_by_name": True}


class SymbolBars(BaseModel):
    symbol: str
    timeframe: str
    resolution: str
    adjusted: bool = True
    feed: Optional[str] = None
    bars: list[Bar] = Field(default_factory=list)


class CatalogItem(BaseModel):
    symbol: str
    name: Optional[str] = None
    exchange: Optional[str] = None
    asset_class: str = "us_equity"
    tradable: bool = True
    fractionable: Optional[bool] = None
    classification: list[str] = Field(default_factory=list)


class ScreenFilters(BaseModel):
    """Server-side screen filters. Unsupported metrics (market_cap, sector) are intentionally
    ABSENT — they are returned as 'unavailable', never filtered on or estimated."""

    price_min: Optional[float] = None
    price_max: Optional[float] = None
    change_pct_min: Optional[float] = None
    change_pct_max: Optional[float] = None
    volume_min: Optional[float] = None
    relative_volume_min: Optional[float] = None
    hist_volatility_min: Optional[float] = None
    hist_volatility_max: Optional[float] = None
    rsi_min: Optional[float] = None
    rsi_max: Optional[float] = None
    ma_relationship: Optional[str] = None     # e.g. "above_sma_200"
    asset_class: Optional[AssetClass] = None
    exchange: Optional[str] = None
    tradable: Optional[bool] = None
    fractionable: Optional[bool] = None
    classification: Optional[str] = None       # stock | etf | leveraged | inverse | crypto


class ScreenRow(BaseModel):
    symbol: str
    name: Optional[str] = None
    asset_class: str = "us_equity"
    price: Optional[float] = None
    change_pct: Optional[float] = None
    volume: Optional[float] = None
    relative_volume: Optional[float] = None
    hist_volatility: Optional[float] = None
    rsi_14: Optional[float] = None
    sma_20: Optional[float] = None
    sma_50: Optional[float] = None
    sma_200: Optional[float] = None
    ma_state: Optional[str] = None
    tradable: bool = True
    fractionable: Optional[bool] = None
    availability: dict[str, str] = Field(
        default_factory=lambda: {"market_cap": "unavailable", "sector": "unavailable"}
    )


class ScreenResponse(BaseModel):
    items: list[ScreenRow] = Field(default_factory=list)
    next_cursor: Optional[str] = None
    computed_windows: dict[str, Any] = Field(default_factory=dict)
