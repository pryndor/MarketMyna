"""MarketMyna fund scorecard: plain fact lines with a colour tone, no rating."""

from marketmyna.services import fund_scorecard as sc

ANALYTICS = {
    "status": "ok", "benchmark": {"name": "Nifty 100"},
    "rolling": {"windows": [{"years": 1, "beat_pct": 40.0, "negative_pct": 18.0},
                            {"years": 3, "beat_pct": 72.4, "negative_pct": 0.0}]},
    "drawdowns": {"episodes": [{"peak": "2020-01-17", "trough": "2020-03-23", "depth": -34.6,
                                "days_to_recover": 230}]},
    "risk": {"years": 3, "full": True, "alpha": 0.012, "beta": 0.95, "down_capture": 0.88},
}
PEERS = {
    "status": "ok",
    "ranks": {"volatility": {"rank": 12, "of": 34, "quartile": 2}, "drawdown": {"rank": 3, "of": 34, "quartile": 1}},
    "rows": [{"is_self": True, "ter": 0.31}] + [{"is_self": False, "ter": t} for t in (0.5, 0.7, 0.9, 1.0, 0.2)],
}


def test_full_scorecard_lines():
    lines = {x["key"]: x for x in sc.score(ANALYTICS, PEERS)}
    assert list(lines) == ["consistency", "losses", "swings", "drawdown", "risk_adjusted", "fee"]
    assert lines["consistency"]["text"] == "Beat the Nifty 100 in 72% of rolling 3-year periods"
    assert lines["consistency"]["tone"] == "up"
    assert lines["losses"]["text"] == "No rolling 3-year periods ended with a loss" and lines["losses"]["tone"] == "up"
    assert lines["swings"]["text"].startswith("Below average") and lines["swings"]["tone"] == "up"
    assert lines["drawdown"]["text"].startswith("-35% (Jan 2020 to Mar 2020)")
    assert "8 months later" in lines["drawdown"]["text"] and lines["drawdown"]["tone"] == "up"
    assert "Alpha +1.2% a year, beta 0.95" in lines["risk_adjusted"]["text"]
    assert "fell 88% as much" in lines["risk_adjusted"]["text"]
    assert lines["fee"]["text"].startswith("0.31% a year: lower than 80% of the 5 other funds") and lines["fee"]["tone"] == "up"


def test_fee_at_either_end_of_the_category():
    cheapest = dict(PEERS, rows=[{"is_self": True, "ter": 0.1}] + PEERS["rows"][1:])
    dearest = dict(PEERS, rows=[{"is_self": True, "ter": 2.5}] + PEERS["rows"][1:])
    assert sc.score(None, cheapest)[-1]["text"] == "0.10% a year: the lowest of the 6 funds in its category"
    top = sc.score(None, dearest)[-1]
    assert top["text"] == "2.50% a year: the highest of the 6 funds in its category" and top["tone"] == "warn"


def test_young_fund_and_missing_parts():
    young = {"status": "ok", "rolling": {"windows": []},
             "risk": {"years": 3, "full": False, "months": 9, "alpha": -0.01, "beta": 1.0}}
    lines = {x["key"]: x for x in sc.score(young, None)}
    assert "Under a year old" in lines["consistency"]["text"]
    assert "over its 9 months" in lines["risk_adjusted"]["text"] and lines["risk_adjusted"]["tone"] == "warn"
    assert "fee" not in lines and "swings" not in lines
    assert sc.score(None, None) == []


def test_no_rating_words():
    text = " ".join(x["text"] for x in sc.score(ANALYTICS, PEERS)).lower()
    for word in ("star", "rating", "buy", "sell", "recommend", "good", "bad", "best"):
        assert word not in text
