"""IPO calendar: new share issues per market, for the IPOs view on Markets
and the "IPOs" event type in the event calendar (reminders and alerts).

Sources, all free and public:
- India: the exchange's current, forthcoming and past issue lists (main
  board and SME): offer opens, closes, listing day, price band.
- US: the exchange's IPO calendar: expected pricing dates, priced deals,
  new filings.
- China A: the subscription list: subscription day, listing day, price.
- Australia: the exchange's upcoming floats page: listing day, offer close,
  issue price, capital raised.
- UK: the exchange's upcoming issues list: expected first day of trading
  (sometimes only "Early December"), market (Main Market / AIM), size.
- Hong Kong: the exchange's new listing page names upcoming main board
  listings (code and company) without dates: shown, never put on the calendar.
Canada, Singapore and Israel have no free dated list we can read yet.

User-facing text never names the data vendors (no-provider-names rule).
"""

from __future__ import annotations

import html
import logging
import re
import threading
import time
from collections.abc import Callable
from datetime import date, datetime, timedelta

logger = logging.getLogger(__name__)

MARKETS = ("india", "us", "china_a", "australia", "uk", "hong_kong")
REGION = {"india": "India", "us": "US", "china_a": "China", "australia": "Australia", "uk": "UK", "hong_kong": "Hong Kong"}
CACHE_SECONDS = 3 * 3600
FAILED_RETRY = 15 * 60
PAST_DAYS = 14  # items shown after their last date

NSE_CURRENT = "https://www.nseindia.com/api/ipo-current-issue"
NSE_UPCOMING = "https://www.nseindia.com/api/all-upcoming-issues?category=ipo"
NSE_PAST = "https://www.nseindia.com/api/public-past-issues"
US_CALENDAR = "https://api.nasdaq.com/api/ipo/calendar"
CN_LIST = "https://datacenter-web.eastmoney.com/api/data/v1/get"
AU_FLOATS = "https://www.asx.com.au/listings/upcoming-floats-and-listings"
UK_UPCOMING = "https://apidata.londonstockexchange.com/upcoming-issues/v1/upcoming-issues"
HK_NEW = "https://www2.hkexnews.hk/New-Listings/New-Listing-Information/Main-Board?sc_lang=en"
_UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"}

FetchJson = Callable[..., object]
FetchText = Callable[[str], str]

_lock = threading.Lock()
_cache: dict[str, tuple[float, list[dict], str | None]] = {}


def _nse_json(url: str) -> object:
    from .market_calendar import _get_json

    return _get_json(url)


def _json(url: str, params: dict | None = None, headers: dict | None = None) -> object:
    from marketmyna.core import net

    r = net.get(url, params=params, headers={**_UA, "Accept": "application/json", **(headers or {})}, timeout=20)
    r.raise_for_status()
    return r.json()


def _text(url: str) -> str:
    from marketmyna.core import net

    r = net.get(url, headers=_UA, timeout=25)
    r.raise_for_status()
    return r.text


def _day(text, fmts=("%d-%b-%Y", "%Y-%m-%d", "%m/%d/%Y", "%A %d %B %Y", "%d %B %Y")) -> str | None:
    if not text:
        return None
    s = str(text).strip()
    s = re.sub(r"\s+\d{1,2}[.:]\d{2}\s*[ap]m.*$", "", s, flags=re.I).replace("#", "").strip()
    s = s[:10] if re.match(r"\d{4}-\d{2}-\d{2}", s) else s
    for f in fmts:
        try:
            return datetime.strptime(s.title() if "%b" in f or "%B" in f else s, f).date().isoformat()
        except ValueError:
            continue
    return None


def _item(market: str, company: str, **fields) -> dict:
    """One IPO row; placeholders ("-", "n/a", TBA, a spreadsheet's "######") count as missing."""
    base = {"market": market, "company": " ".join(str(company).split()), "symbol": None, "board": None,
            "stage": None, "opens": None, "closes": None, "lists": None, "price_date": None,
            "price": None, "size": None, "exchange": None}
    base.update({k: v for k, v in fields.items()
                 if v not in (None, "", "-") and not (isinstance(v, str) and (v.strip().lower() in ("n/a", "na", "tba")
                                                                    or set(v.strip()) <= set("#")))})
    return base


# ----------------------------------------------------------------- sources


def india(fetch: FetchJson = _nse_json, today: date | None = None) -> list[dict]:
    today = today or date.today()
    out: dict[str, dict] = {}
    for url, stage in ((NSE_CURRENT, "open"), (NSE_UPCOMING, "upcoming")):
        try:
            rows = fetch(url) or []
        except Exception as exc:  # noqa: BLE001 - the other list still counts
            logger.info("IPO list (India, %s) failed: %s", stage, exc)
            rows = []
        for r in rows if isinstance(rows, list) else []:
            sym = (r.get("symbol") or "").strip().upper()
            if not sym or sym in out:
                continue
            sme = "SME" in str(r.get("series") or "").upper()
            out[sym] = _item("india", r.get("companyName") or sym, symbol=sym, board="SME" if sme else "Main board",
                             stage=stage, opens=_day(r.get("issueStartDate")), closes=_day(r.get("issueEndDate")),
                             price=(r.get("issuePrice") or "").replace("Rs.", "₹").replace(" to ", " - ") or None,
                             exchange="NSE")
    try:
        past = fetch(NSE_PAST) or []
    except Exception as exc:  # noqa: BLE001
        logger.info("IPO list (India, past) failed: %s", exc)
        past = []
    cutoff = (today - timedelta(days=PAST_DAYS)).isoformat()
    for r in past[:200] if isinstance(past, list) else []:
        sym = (r.get("symbol") or "").strip().upper()
        lists = _day(r.get("listingDate"), ("%d-%b-%Y",))
        closes = _day(r.get("ipoEndDate"), ("%d-%b-%Y",))
        if not sym or not (lists or closes) or max(filter(None, (lists, closes))) < cutoff:
            continue
        if sym in out:
            out[sym]["lists"] = out[sym]["lists"] or lists
            continue
        sme = "SME" in str(r.get("securityType") or "").upper()
        price = r.get("issuePrice") if r.get("issuePrice") not in (None, "-") else r.get("priceRange")
        out[sym] = _item("india", r.get("companyName") or r.get("company") or sym, symbol=sym,
                         board="SME" if sme else "Main board",
                         stage="listed" if lists and lists <= today.isoformat() else "closed",
                         opens=_day(r.get("ipoStartDate"), ("%d-%b-%Y",)), closes=closes, lists=lists,
                         price=(str(price).replace("Rs.", "₹").replace(" to ", " - ") if price else None),
                         exchange="NSE")
    return list(out.values())


def us(fetch: FetchJson = _json, today: date | None = None) -> list[dict]:
    today = today or date.today()
    months = {today.strftime("%Y-%m"), (today.replace(day=1) + timedelta(days=32)).strftime("%Y-%m")}
    if today.day <= PAST_DAYS:
        months.add((today.replace(day=1) - timedelta(days=1)).strftime("%Y-%m"))
    out: dict[str, dict] = {}
    for month in sorted(months):
        try:
            data = (fetch(US_CALENDAR, {"date": month}) or {}).get("data") or {}
        except Exception as exc:  # noqa: BLE001
            logger.info("IPO list (US, %s) failed: %s", month, exc)
            continue
        upcoming = ((data.get("upcoming") or {}).get("upcomingTable") or {}).get("rows") or []
        for r in upcoming:
            key = r.get("dealID") or r.get("companyName")
            out[key] = _item("us", r.get("companyName") or "", symbol=r.get("proposedTickerSymbol"), stage="upcoming",
                             price_date=_day(r.get("expectedPriceDate")), price=_usd(r.get("proposedSharePrice")),
                             size=r.get("dollarValueOfSharesOffered"), exchange=r.get("proposedExchange"))
        for r in (data.get("priced") or {}).get("rows") or []:
            key = r.get("dealID") or r.get("companyName")
            out[key] = _item("us", r.get("companyName") or "", symbol=r.get("proposedTickerSymbol"), stage="priced",
                             price_date=_day(r.get("pricedDate")), price=_usd(r.get("proposedSharePrice")),
                             size=r.get("dollarValueOfSharesOffered"), exchange=r.get("proposedExchange"))
        for r in ((data.get("filed") or {}).get("rows") or [])[:15]:
            key = r.get("dealID") or r.get("companyName")
            out.setdefault(key, _item("us", r.get("companyName") or "", symbol=r.get("proposedTickerSymbol"),
                                      stage="filed", filed=_day(r.get("filedDate")),
                                      size=r.get("dollarValueOfSharesOffered")))
    cutoff = (today - timedelta(days=PAST_DAYS)).isoformat()
    return [i for i in out.values() if i["company"]
            and (i.get("price_date") or i.get("filed") or cutoff) >= cutoff]


def _usd(v) -> str | None:
    v = str(v or "").strip()
    return f"${v}" if v and not v.startswith("$") else (v or None)


def china(fetch: FetchJson = _json, today: date | None = None) -> list[dict]:
    today = today or date.today()
    data = fetch(CN_LIST, {"reportName": "RPTA_APP_IPOAPPLY", "columns": "ALL", "pageSize": 60,
                           "sortColumns": "APPLY_DATE", "sortTypes": -1},
                 {"Referer": "https://data.eastmoney.com/"}) or {}
    rows = ((data.get("result") or {}).get("data")) or []
    cutoff = (today - timedelta(days=PAST_DAYS)).isoformat()
    out = []
    for r in rows:
        opens, lists = _day(r.get("APPLY_DATE")), _day(r.get("LISTING_DATE"))
        if not opens or max(filter(None, (opens, lists))) < cutoff:
            continue
        price = r.get("ISSUE_PRICE") or r.get("PREDICT_ISSUE_PRICE")
        raise_ = r.get("TOTAL_RAISE_FUNDS")
        stage = ("listed" if lists and lists <= today.isoformat() else "closed" if opens < today.isoformat()
                 else "open" if opens == today.isoformat() else "upcoming")
        out.append(_item("china_a", r.get("SECURITY_NAME") or r.get("SECURITY_CODE"), symbol=r.get("SECURITY_CODE"),
                         board=_cn_board(str(r.get("SECURITY_CODE") or "")), stage=stage, opens=opens, closes=opens,
                         lists=lists, price=f"¥{price:g}" if isinstance(price, (int, float)) and price else None,
                         size=f"¥{raise_:,.2f} bn" if isinstance(raise_, (int, float)) and raise_ else None,
                         exchange=_cn_exchange(str(r.get("SECUCODE") or ""))))
    return out


def _cn_board(code: str) -> str | None:
    if code.startswith(("688", "689")):
        return "STAR Market"
    if code.startswith(("300", "301")):
        return "ChiNext"
    if code.startswith(("8", "4", "92")):
        return "Beijing"
    return "Main board" if code else None


def _cn_exchange(secucode: str) -> str | None:
    return {"SH": "Shanghai", "SZ": "Shenzhen", "BJ": "Beijing"}.get(secucode.rsplit(".", 1)[-1]) if "." in secucode else None


def _cells(fragment: str) -> list[str]:
    return [" ".join(html.unescape(re.sub(r"<[^>]+>", " ", c)).split())
            for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", fragment, re.S)]


def australia(fetch: FetchText = _text, today: date | None = None) -> list[dict]:
    today = today or date.today()
    page = fetch(AU_FLOATS)
    out = []
    for part in page.split('class="cmp-accordion__title">')[1:]:
        title = html.unescape(part.split("</span>", 1)[0]).strip()
        if " - " not in title:
            continue
        name = title.rsplit(" - ", 1)[0].strip()
        table = part.split("</table>", 1)[0]
        fields: dict[str, str] = {}
        for row in re.findall(r"<tr[^>]*>(.*?)</tr>", table, re.S):
            cells = _cells(row)
            if len(cells) >= 2 and cells[0]:
                fields[cells[0].lower()] = cells[1]
        lists = _day(fields.get("listing date"))
        if not name or not lists:
            continue
        closes = _day(fields.get("expected offer close date"))
        if lists < (today - timedelta(days=PAST_DAYS)).isoformat():
            continue
        out.append(_item("australia", name, symbol=(fields.get("security code") or "").upper() or None,
                         stage="listed" if lists <= today.isoformat() else "closed" if closes and closes < today.isoformat()
                         else "open", closes=closes, lists=lists, price=fields.get("issue price"),
                         size=fields.get("capital to be raised"), exchange="ASX",
                         about=fields.get("principal activities")))
    return out


def uk(fetch: FetchJson = _json, today: date | None = None) -> list[dict]:
    today = today or date.today()
    data = fetch(UK_UPCOMING) or {}
    out = []
    for r in data.get("Data") or []:
        name = (r.get("issuerName") or "").strip()
        when = (r.get("expectedFirstDateOfTrading") or "").strip()
        lists = _day(when, ("%d %B %Y",))
        if not name or (lists and lists < (today - timedelta(days=PAST_DAYS)).isoformat()):
            continue
        size = (r.get("expectedSizePrimary") or "").strip()
        price = (r.get("priceRange") or "").strip()
        out.append(_item("uk", name, board=r.get("market"), stage="listed" if lists and lists < today.isoformat() else "upcoming",
                         lists=lists, lists_text=None if lists else when,
                         size=None if "TBC" in size.upper() else size,
                         price=None if not price or set(price) <= set("0. -") else price, exchange="LSE"))
    return out


def hong_kong(fetch: FetchText = _text, listed: set[str] | None = None) -> list[dict]:
    """Upcoming main board listings by code and name; codes already trading
    (in the listings) are left out. No dates in this list."""
    if listed is None:
        from marketmyna.data.listings import get_store

        listed = {str(r.get("symbol", "")).lstrip("0") for r in get_store().rows("hong_kong")}
    out, seen = [], set()
    for row in re.findall(r"<tr[^>]*>(.*?)</tr>", fetch(HK_NEW), re.S):
        cells = _cells(row)
        if len(cells) < 2 or not cells[0].isdigit():
            continue
        code = cells[0].lstrip("0")
        if code in seen or code in listed:
            continue
        seen.add(code)
        out.append(_item("hong_kong", cells[1].rstrip(" -"), symbol=code.zfill(5), board="Main board",
                         stage="upcoming", exchange="HKEX"))
    return out


SOURCES: dict[str, Callable[[], list[dict]]] = {
    "india": india, "us": us, "china_a": china, "australia": australia, "uk": uk, "hong_kong": hong_kong,
}


# ----------------------------------------------------------------- public


def items(market: str, use_cache: bool = True) -> tuple[list[dict], str | None]:
    """(IPO items for one market, error or None); cached CACHE_SECONDS, a
    failed fetch is retried after FAILED_RETRY and the last good list kept."""
    if market not in SOURCES:
        return [], None
    now = time.time()
    with _lock:
        hit = _cache.get(market)
    if use_cache and hit and now - hit[0] < (CACHE_SECONDS if hit[2] is None else FAILED_RETRY):
        return hit[1], hit[2]
    try:
        got, error = SOURCES[market](), None
    except Exception as exc:  # noqa: BLE001 - keep the last good list
        logger.warning("IPO list for %s failed: %s", market, exc)
        got, error = (hit[1] if hit else []), "The IPO list is temporarily unavailable; showing the last one."
    got.sort(key=_sort_key)
    with _lock:
        _cache[market] = (now, got, error)
    return got, error


def _sort_key(i: dict) -> tuple:
    dates = [d for d in (i.get("opens"), i.get("closes"), i.get("lists"), i.get("price_date")) if d]
    return (0 if dates else 1, min(dates) if dates else "", i["company"])


def build(market: str) -> dict:
    found, error = items(market)
    return {"market": market, "covered": market in SOURCES, "items": found, "error": error,
            "note": None if market != "hong_kong" else "Upcoming main board listings; dates are in each prospectus.",
            "markets": list(MARKETS)}


def _title(i: dict, what: str) -> str:
    board = f", {i['board']}" if i.get("board") and i["market"] in ("india", "china_a", "uk") else ""
    return f"IPO {what}: {i['company']} ({REGION[i['market']]}{board})"


def _note(i: dict) -> str:
    bits = [i.get("price") and f"Price {i['price']}", i.get("size") and f"size {i['size']}",
            i.get("symbol") and f"code {i['symbol']}"]
    return "; ".join(b for b in bits if b)


def events(start: date, days: int, markets: tuple[str, ...] = MARKETS) -> list[dict]:
    """Calendar events (key "ipo", kind "market") dated start..start+days:
    offer opens / closes, expected pricing (US) and listing day. Never raises."""
    from .econ_calendar import _event

    end = start + timedelta(days=days)
    out = []
    for m in markets:
        try:
            found, _ = items(m)
        except Exception as exc:  # noqa: BLE001
            logger.info("IPO events for %s failed: %s", m, exc)
            continue
        for i in found:
            steps = [("opens", "subscription day" if m == "china_a" else "opens"), ("lists", "lists")]
            if i.get("closes") and i.get("closes") != i.get("opens"):
                steps.insert(1, ("closes", "closes"))
            if m == "us" and i.get("stage") == "upcoming":
                steps.append(("price_date", "expected to price"))
            for field, what in steps:
                d = i.get(field)
                if not d or not start.isoformat() <= d <= end.isoformat():
                    continue
                e = _event("ipo", date.fromisoformat(d), _title(i, what), REGION[m], "market", "medium", _note(i),
                           "Exchange IPO lists")
                e["days_away"] = (date.fromisoformat(d) - start).days
                e["market"] = m
                out.append(e)
    out.sort(key=lambda e: (e["date"], e["title"]))
    return out
