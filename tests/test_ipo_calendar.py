"""IPO calendar: each source's rows become items, items become calendar
events (key "ipo"), and the reminder digest lists them in their own section."""

from __future__ import annotations

from datetime import date

from marketmyna.services import calendar as cal
from marketmyna.services import ipo_calendar as I

TODAY = date(2026, 11, 30)


def test_india_current_upcoming_and_past():
    def fetch(url):
        if url == I.NSE_CURRENT:
            return [{"symbol": "FOODLINK", "companyName": "Foodlink F&B", "issueStartDate": "26-Nov-2026",
                     "issueEndDate": "30-Nov-2026", "issuePrice": "Rs.181 to Rs.191", "series": "EQ"}]
        if url == I.NSE_UPCOMING:
            return [{"symbol": "AJPACK", "companyName": "A J Packaging", "issueStartDate": "01-Dec-2026",
                     "issueEndDate": "03-Dec-2026", "issuePrice": "Rs.175 to Rs.180", "series": "SME"}]
        return [{"symbol": "MAHACOAL", "companyName": "Maha Coal", "ipoStartDate": "21-NOV-2026", "ipoEndDate": "24-NOV-2026",
                 "listingDate": "27-NOV-2026", "issuePrice": "120", "securityType": "Equity"},
                {"symbol": "OLD", "companyName": "Old Co", "ipoEndDate": "01-JAN-2026", "listingDate": "05-JAN-2026"}]

    got = {i["symbol"]: i for i in I.india(fetch, TODAY)}
    assert set(got) == {"FOODLINK", "AJPACK", "MAHACOAL"}
    assert got["FOODLINK"]["stage"] == "open" and got["FOODLINK"]["price"] == "₹181 - ₹191"
    assert got["AJPACK"]["board"] == "SME" and got["AJPACK"]["opens"] == "2026-12-01"
    assert got["MAHACOAL"]["stage"] == "listed" and got["MAHACOAL"]["lists"] == "2026-11-27"


def test_us_upcoming_priced_and_old_deals_dropped():
    def fetch(url, params):
        if params["date"] != "2026-11":
            return {"data": {}}
        return {"data": {
            "upcoming": {"upcomingTable": {"rows": [{"dealID": "1", "companyName": "Next Inc", "proposedTickerSymbol": "NXT",
                                                    "expectedPriceDate": "12/03/2026", "proposedSharePrice": "14.00-16.00",
                                                    "dollarValueOfSharesOffered": "$120,000,000"}]}},
            "priced": {"rows": [{"dealID": "2", "companyName": "Done Corp", "proposedTickerSymbol": "DN",
                                 "pricedDate": "11/25/2026", "proposedSharePrice": "10.00"},
                                {"dealID": "3", "companyName": "Ancient", "pricedDate": "11/02/2026"}]},
            "filed": {"rows": []}}}

    got = {i["company"]: i for i in I.us(fetch, TODAY)}
    assert set(got) == {"Next Inc", "Done Corp"}
    assert got["Next Inc"]["price_date"] == "2026-12-03" and got["Next Inc"]["price"] == "$14.00-16.00"


def test_australia_page_and_hong_kong_upcoming():
    page = """<span class="cmp-accordion__title">Alvear Tungsten Limited - Thursday 10 December 2026 12.00pm AEDT ##</span>
    <table><tr><td><b>Listing date</b></td><td>Thursday 10 December 2026 12.00pm AEDT ##</td></tr>
    <tr><td><b>Issue price</b></td><td>A$0.20</td></tr><tr><td><b>Security code</b></td><td>ATW</td></tr>
    <tr><td><b>Capital to be raised</b></td><td>A$7,500,000</td></tr>
    <tr><td><b>Expected offer close date</b></td><td>Monday 30 November 2026</td></tr></table>"""
    (a,) = I.australia(lambda url: page, TODAY)
    assert (a["company"], a["symbol"], a["lists"], a["closes"], a["price"]) == (
        "Alvear Tungsten Limited", "ATW", "2026-12-10", "2026-11-30", "A$0.20")
    hk = """<tr><th>Stock Code</th><th>Stock Name</th></tr><tr><td>977</td><td>Hefei Kuxin Co., Ltd.</td></tr>
    <tr><td>700</td><td>Already Listed</td></tr>"""
    (h,) = I.hong_kong(lambda url: hk, listed={"700"})
    assert h["symbol"] == "00977" and h["lists"] is None


def test_events_and_digest(monkeypatch):
    items = [I._item("india", "Matangi Rubber", symbol="MATANGI", board="Main board", opens="2026-12-01",
                     closes="2026-12-03", price="₹163 - ₹172"),
             I._item("china_a", "Some Co", symbol="688845", board="STAR Market", opens="2026-12-01", closes="2026-12-01"),
             I._item("us", "Next Inc", symbol="NXT", stage="upcoming", price_date="2026-12-02")]
    monkeypatch.setattr(I, "items", lambda m, use_cache=True: ([i for i in items if i["market"] == m], None))
    ev = I.events(TODAY, 2)
    titles = [e["title"] for e in ev]
    assert "IPO opens: Matangi Rubber (India, Main board)" in titles
    assert "IPO subscription day: Some Co (China, STAR Market)" in titles
    assert "IPO expected to price: Next Inc (US)" in titles
    assert all(e["key"] == "ipo" and e["kind"] == "market" for e in ev)
    assert not any("closes: Matangi" in t for t in titles)  # 3 Dec is outside the 2-day window
    text = cal.digest([], ev)
    assert "IPOs\n• IPO opens: Matangi Rubber" in text and "Markets" not in text.split("IPOs")[0]
    assert "ipo" in cal.EVENT_KEYS


def test_oil_groups_for_world_markets():
    from marketmyna.services.crude_sensitivity import LOCAL, MARKETS

    for m in ("canada", "uk", "australia", "singapore", "israel"):
        assert MARKETS[m]["groups"] and MARKETS[m]["fx"] and m in LOCAL


def test_uk_exact_and_rough_dates():
    data = {"Data": [
        {"issuerName": "Voltage X Limited", "market": "AIM", "expectedSizePrimary": "US$2.7 million",
         "priceRange": "0.00 - 0.00", "expectedFirstDateOfTrading": "2 December 2026"},
        {"issuerName": "Liberty Minerals plc", "market": "AIM", "expectedSizePrimary": "TBC",
         "priceRange": "0.00 - 0.00", "expectedFirstDateOfTrading": "Early December 2026"}]}
    a, b = I.uk(lambda url: data, TODAY)
    assert (a["lists"], a["size"], a["price"], a["board"]) == ("2026-12-02", "US$2.7 million", None, "AIM")
    assert b["lists"] is None and b["lists_text"] == "Early December 2026" and b["size"] is None


def test_placeholder_values_count_as_missing():
    row = I._item("india", "Acme Ltd", price="######", size="n/a", exchange="NSE")
    assert row["price"] is None and row["size"] is None and row["exchange"] == "NSE"
