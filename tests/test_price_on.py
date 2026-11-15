"""GET /stocks/{symbol}/price-on: the price to fill a buy or sell on a date."""
from datetime import date, timedelta

import pandas as pd


class FakeFetcher:
    def __init__(self, closes: dict[date, float], live: float):
        self.closes, self.live = closes, live

    def get_quote(self, symbol):
        return {"price": self.live}

    def get_history(self, symbol, period="1y", interval=None):
        idx = pd.to_datetime(sorted(self.closes))
        return pd.DataFrame({"close": [self.closes[d] for d in sorted(self.closes)]}, index=idx)


def test_price_on_a_date(app_client, monkeypatch):
    from marketmyna.api.v1.endpoints import stocks

    today = date.today()
    # A Friday a fortnight back and the Thursday before it
    friday = today - timedelta(days=(today.weekday() - 4) % 7 + 14)
    fake = FakeFetcher({friday - timedelta(days=1): 99.0, friday: 101.5}, live=120.0)
    monkeypatch.setattr(stocks, "_FETCHERS", {k: fake for k in stocks._FETCHERS})
    client = app_client()

    r = client.get("/api/v1/stocks/ACME/price-on", params={"market": "india", "on": friday.isoformat()}).json()
    assert r == {"price": 101.5, "date": friday.isoformat(), "kind": "close"}
    # A Sunday has no close: the Friday before it
    sunday = friday + timedelta(days=2)
    r = client.get("/api/v1/stocks/ACME/price-on", params={"market": "india", "on": sunday.isoformat()}).json()
    assert r["price"] == 101.5 and r["date"] == friday.isoformat()
    # Today: the live price
    r = client.get("/api/v1/stocks/ACME/price-on", params={"market": "india", "on": today.isoformat()}).json()
    assert r == {"price": 120.0, "date": today.isoformat(), "kind": "live"}
    # The future and nonsense are refused
    assert client.get("/api/v1/stocks/ACME/price-on", params={"on": (today + timedelta(days=1)).isoformat()}).status_code == 400
    assert client.get("/api/v1/stocks/ACME/price-on", params={"on": "14-11-2026"}).status_code == 400
