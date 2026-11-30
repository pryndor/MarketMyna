"""ETFs, REITs and InvITs file no company results: their cards say "none"
(404), not "the exchange failed" (502)."""

import pytest

from marketmyna.data import india_filings


class _Empty:
    def __init__(self, url):
        self.url = url

    def json(self):  # integrated list is {"data": [...]}, periodic lists are bare arrays
        return {"data": []} if "integrated" in self.url else []


def test_exchange_answers_with_nothing_is_not_a_failure(monkeypatch):
    monkeypatch.setattr(india_filings, "_get", _Empty)
    india_filings._lists.pop("SOMEETF", None)
    with pytest.raises(ValueError):
        india_filings.filings("SOMEETF")


def test_exchange_unreachable_is_still_a_failure(monkeypatch):
    def boom(url):
        raise ConnectionError("down")

    monkeypatch.setattr(india_filings, "_get", boom)
    india_filings._lists.pop("SOMECO", None)
    with pytest.raises(RuntimeError):
        india_filings.filings("SOMECO")


def test_reit_ethical_screen_is_not_applicable(monkeypatch):
    import yfinance as yf

    from marketmyna.data import listings
    from marketmyna.services import shariah

    class _Ticker:
        info: dict = {}
        balance_sheet = None
        income_stmt = None

    class _Store:
        def rows(self, market):
            return [{"symbol": "KRT", "name": "Knowledge Realty Trust", "type": "stock", "series": "RR"}]

    monkeypatch.setattr(yf, "Ticker", lambda s: _Ticker())
    monkeypatch.setattr(listings, "get_store", lambda: _Store())
    monkeypatch.setattr(shariah, "_periods", lambda b, i: [])
    with pytest.raises(ValueError, match="REIT"):
        shariah._build("KRT", "india")
