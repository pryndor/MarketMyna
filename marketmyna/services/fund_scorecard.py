"""MarketMyna scorecard for a mutual fund: six plain facts, not a rating.

Built from figures the fund page already shows: rolling returns against the
benchmark, losing periods, price swings and worst fall among competitors,
risk-adjusted numbers (alpha, beta, down-day capture) and the expense ratio
against the category. Each line carries a tone for colour only:
  up      the figure compares favourably (e.g. beat the benchmark most of the time)
  warn    worth a look (e.g. lost money in many periods, fee among the highest)
  neutral in between, or nothing to compare against
No stars, score, verdict or recommendation (SEBI research-analyst rules).
"""

from __future__ import annotations

import logging
import threading
import time
from datetime import date

logger = logging.getLogger(__name__)

CACHE_SECONDS = 3600
_cache: dict[str, tuple[float, dict]] = {}
_lock = threading.Lock()

SWINGS = {1: "Low", 2: "Below average", 3: "Above average", 4: "High"}


def _line(key: str, label: str, text: str, tone: str = "neutral") -> dict:
    return {"key": key, "label": label, "text": text, "tone": tone}


def _months(days: int) -> str:
    m = max(1, round(days / 30.44))
    return f"{m} month{'s' if m != 1 else ''}" if m < 24 else f"{m / 12:.1f} years"


def _month(day: str) -> str:
    return date.fromisoformat(day).strftime("%b %Y")


def score(analytics: dict | None, peers: dict | None) -> list[dict]:
    """The lines, from fund_analytics.build() and fund_peers.compare() output.
    A missing source just drops its lines."""
    a = analytics if analytics and analytics.get("status") == "ok" else {}
    p = peers if peers and peers.get("status") == "ok" else {}
    ranks = p.get("ranks") or {}
    bench = ((a.get("benchmark") or {}) or {}).get("name") or "its benchmark"
    lines: list[dict] = []

    # 1-2. Rolling periods: how often it beat the benchmark, how often it lost money.
    windows = (a.get("rolling") or {}).get("windows") or []
    longest = max(windows, key=lambda w: w["years"]) if windows else None
    if longest:
        y = longest["years"]
        period = f"{y}-year period" if y == 1 else f"{y}-year periods"
        beat = longest.get("beat_pct")
        if beat is not None:
            tone = "up" if beat >= 60 else "warn" if beat < 40 else "neutral"
            lines.append(_line("consistency", "Against the benchmark",
                               f"Beat the {bench} in {beat:.0f}% of rolling {period}", tone))
        neg = longest.get("negative_pct")
        if neg is not None:
            tone = "up" if neg < 5 else "warn" if neg >= 20 else "neutral"
            text = (f"No rolling {period} ended with a loss" if neg == 0
                    else f"Lost money in {neg:.0f}% of rolling {period}")
            lines.append(_line("losses", "Losing periods", text, tone))
    elif a:
        lines.append(_line("consistency", "Track record",
                           "Under a year old: no rolling-period record yet, so these lines cover only its short life"))

    # 3. Price swings among competitors (same quartile scale as the page header).
    vol = ranks.get("volatility")
    if vol:
        q = vol["quartile"]
        lines.append(_line("swings", "Price swings",
                           f"{SWINGS[q]} for its category: #{vol['rank']} of {vol['of']} (1 = calmest)",
                           "up" if q <= 2 else "warn" if q == 4 else "neutral"))

    # 4. Worst fall and how long it took to get back.
    eps = (a.get("drawdowns") or {}).get("episodes") or []
    if eps:
        e = eps[0]  # deepest first
        text = f"{e['depth']:.0f}% ({_month(e['peak'])} to {_month(e['trough'])})"
        if e.get("days_to_recover") is not None:
            text += f"; back at its high {_months(e['days_to_recover'])} later"
        else:
            text += "; not yet back at its high"
        dd = ranks.get("drawdown")
        if dd:
            text += f". #{dd['rank']} of {dd['of']} in its category for smallest fall"
        tone = "neutral"
        if dd:
            tone = "up" if dd["quartile"] == 1 else "warn" if dd["quartile"] == 4 else "neutral"
        if e.get("days_to_recover") is None and tone == "up":
            tone = "neutral"
        lines.append(_line("drawdown", "Worst fall", text, tone))

    # 5. Risk-adjusted: alpha, beta, how much of the benchmark's down days it took.
    r = a.get("risk") or {}
    if r.get("alpha") is not None and r.get("beta") is not None:
        span = f"last {r.get('years', 3)} years" if r.get("full", True) else f"its {r.get('months')} months"
        alpha = r["alpha"] * 100
        text = f"Alpha {alpha:+.1f}% a year, beta {r['beta']:.2f} over {span}"
        if r.get("down_capture") is not None:
            text += f"; fell {r['down_capture'] * 100:.0f}% as much as the {bench} on its down days"
        lines.append(_line("risk_adjusted", "Risk-adjusted", text,
                           "up" if alpha > 0.5 else "warn" if alpha < -0.5 else "neutral"))

    # 6. Fee against the category (each fund's own plan).
    rows = p.get("rows") or []
    me = next((x for x in rows if x.get("is_self")), None)
    fees = [x["ter"] for x in rows if x.get("ter") is not None and not x.get("is_self")]
    if me and me.get("ter") is not None and len(fees) >= 3:
        cheaper = sum(1 for f in fees if f > me["ter"]) / len(fees) * 100
        dearer = sum(1 for f in fees if f < me["ter"]) / len(fees) * 100
        n = len(fees) + 1
        if cheaper == 100:
            where = f"the lowest of the {n} funds in its category"
        elif dearer == 100:
            where = f"the highest of the {n} funds in its category"
        else:
            where = f"lower than {cheaper:.0f}% of the {len(fees)} other funds in its category"
        lines.append(_line("fee", "Expense ratio", f"{me['ter']:.2f}% a year: {where}",
                           "up" if cheaper >= 60 else "warn" if cheaper <= 25 else "neutral"))
    elif me and me.get("ter") is not None:
        lines.append(_line("fee", "Expense ratio", f"{me['ter']:.2f}% a year"))
    return lines


def build(code: str) -> dict:
    from . import fund_analytics, fund_peers

    code = str(code)
    with _lock:
        hit = _cache.get(code)
    if hit and time.time() - hit[0] < CACHE_SECONDS:
        return hit[1]

    def safe(fn):
        try:
            return fn(code)
        except Exception as exc:
            logger.info("Fund scorecard: %s failed for %s: %s", fn.__module__, code, exc)
            return None

    lines = score(safe(fund_analytics.build), safe(fund_peers.compare))
    if not lines:
        return {"status": "missing", "note": "Not enough data for a scorecard yet."}
    out = {"status": "ok", "code": code, "lines": lines,
           "note": "Facts from past NAVs and published fees, not a rating or a recommendation. "
                   "Past returns don't predict future ones."}
    with _lock:
        _cache[code] = (time.time(), out)
    return out
