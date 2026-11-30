"""The markets under "All markets" (Canada, UK, Australia, Singapore, Israel)
get the Market insights views: each view knows their benchmark, time zone and
cues, and UK / Israel history in pence / agorot is scaled to listing units."""

from __future__ import annotations

import pandas as pd

from marketmyna.services import live_market, market_mood, rotation, stocks_to_watch
from marketmyna.services.analysis_run import MARKET_INDICES
from marketmyna.services.discovery import DISCOVERY_MARKETS
from marketmyna.trading.market_hours import SESSIONS

WORLD = ("canada", "uk", "australia", "singapore", "israel")


def test_every_view_covers_the_world_markets():
    for m in WORLD:
        for markets in (DISCOVERY_MARKETS, market_mood.MOOD_MARKETS, rotation.ROTATION_MARKETS,
                        stocks_to_watch.MARKETS):
            assert m in markets
        assert MARKET_INDICES[m] and m in SESSIONS and m in live_market.TIMEZONES


def test_listing_units_scales_pence_and_agorot_only():
    idx = pd.date_range("2026-11-02", periods=3)
    pence = pd.Series([3600.0, 3620.0, 3640.0], index=idx)
    frame = pd.DataFrame({"Close": [12650.0, 12700.0, 12910.0], "Volume": [5.0, 6.0, 7.0]}, index=idx)
    pounds = pd.Series([36.0, 36.2, 36.4], index=idx)  # a line already in pounds
    out = live_market.listing_units("uk", {"SHEL.L": pence, "TEVA.TA": frame, "X.L": pounds},
                                    {"SHEL.L": 36.43, "TEVA.TA": 129.1, "X.L": 36.4})
    assert list(out["SHEL.L"]) == [36.0, 36.2, 36.4]
    assert list(out["TEVA.TA"]["Close"]) == [126.5, 127.0, 129.1] and list(out["TEVA.TA"]["Volume"]) == [5.0, 6.0, 7.0]
    assert out["X.L"] is pounds
    same = {"RY.TO": pd.Series([260.0], index=idx[:1])}
    assert live_market.listing_units("canada", same, {"RY.TO": 2.6}) is same

