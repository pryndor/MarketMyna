"""Expense ratio (TER) of every mutual fund scheme, Direct and Regular plan.

AMFI publishes each scheme's Total Expense Ratio for the current month as one
Excel file with a row per scheme per day the fee changed. We keep the latest
row per scheme, matched to our listings by scheme name (the name in AMFI's NAV
file without plan and option; ~99.9% match). Cached on disk for a day.

Total TER = base expense ratio + brokerage + transaction cost + GST/levies:
what the investor actually pays out of the fund each year.
"""

from __future__ import annotations

import io
import json
import logging
import re
import threading
import time
from datetime import date
from pathlib import Path

import requests

logger = logging.getLogger(__name__)

TTL = 24 * 3600
RETRY_AFTER_FAILURE = 3600  # nothing loaded: try again in an hour, never on every request
BASE = "https://www.amfiindia.com"
# AMFI's site refuses connections from some server regions (our host abroad
# gets a timeout). A public mirror republishes the same file daily as CSV with
# AMFI's own column names (no date column), so it's the fallback.
MIRROR = "https://raw.githubusercontent.com/captn3m0/india-mutual-fund-ter-tracker/main/data.csv"
HEADERS = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64)", "Referer": f"{BASE}/ter-of-mf-schemes"}

_lock = threading.Lock()
_first = threading.Lock()
_mem: tuple[float, dict] | None = None
_refreshing = False


def norm(name: str) -> str:
    """Scheme name reduced to letters and digits, so small spelling marks don't matter."""
    return re.sub(r"[^a-z0-9]+", " ", str(name).lower().replace("&", " and ")).strip()


def scheme_name(row: dict) -> str:
    """The scheme's name without plan and option ("X Fund - Direct Plan - Growth" -> "X Fund")."""
    if row.get("scheme"):
        return str(row["scheme"])
    name = str(row.get("name") or "")
    parts = name.split(" - ")
    return " - ".join(parts[:-2]) if len(parts) >= 3 else parts[0]


def _cache_path() -> Path:
    p = Path.home() / ".stockpulse" / "cache"
    p.mkdir(parents=True, exist_ok=True)
    return p / "fund_ter.json"


def _num(v) -> float | None:
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return round(x, 2) if 0 <= x < 10 else None


def _financial_year(today: date) -> str:
    start = today.year if today.month >= 4 else today.year - 1
    return f"{start}-{start + 1}"


def parse(xlsx: bytes) -> dict:
    """{normalised scheme name: latest fees} from AMFI's TER Excel file.
    Streams the sheet so the 40k-row file doesn't sit in memory as a table."""
    from openpyxl import load_workbook

    wb = load_workbook(io.BytesIO(xlsx), read_only=True, data_only=True)
    rows = wb.active.iter_rows(values_only=True)
    head = [str(h or "").strip().lower() for h in next(rows)]

    def col(*words):
        return next(i for i, h in enumerate(head) if all(w in h for w in words))

    i_name, i_cat, i_date = col("scheme name"), col("scheme category"), col("ter date")
    i_rt, i_dt = col("regular", "total ter"), col("direct", "total ter")
    i_rb, i_db = col("regular", "base expense"), col("direct", "base expense")
    out: dict[str, dict] = {}
    for r in rows:
        if not r or not r[i_name]:
            continue
        day = r[i_date]
        day = day.strftime("%Y-%m-%d") if hasattr(day, "strftime") else str(day or "")[:10]
        key = norm(r[i_name])
        if key in out and out[key]["as_of"] > day:
            continue
        out[key] = {"name": str(r[i_name]).strip(), "category": r[i_cat], "as_of": day,
                    "regular": _num(r[i_rt]), "direct": _num(r[i_dt]),
                    "regular_base": _num(r[i_rb]), "direct_base": _num(r[i_db])}
    wb.close()
    return out


def parse_csv(text: str, as_of: str) -> dict:
    """The mirror's CSV (AMFI's columns, latest row per scheme) in parse()'s shape."""
    import csv

    rows = csv.reader(io.StringIO(text))
    head = [h.strip().lower() for h in next(rows)]

    def col(*words):
        return next(i for i, h in enumerate(head) if all(w in h for w in words))

    i_name = col("scheme name")
    i_rt, i_dt = col("regular", "total ter"), col("direct", "total ter")
    i_rb, i_db = col("regular", "base expense"), col("direct", "base expense")
    out: dict[str, dict] = {}
    for r in rows:
        if len(r) <= max(i_name, i_rt, i_dt, i_rb, i_db) or not r[i_name].strip():
            continue
        out[norm(r[i_name])] = {"name": r[i_name].strip(), "category": None, "as_of": as_of,
                                "regular": _num(r[i_rt]), "direct": _num(r[i_dt]),
                                "regular_base": _num(r[i_rb]), "direct_base": _num(r[i_db])}
    return out


def _download_mirror() -> dict:
    r = requests.get(MIRROR, timeout=(5, 60), headers={"User-Agent": HEADERS["User-Agent"]})
    r.raise_for_status()
    return parse_csv(r.text, date.today().isoformat())


def _download() -> dict:
    try:
        table = _download_amfi()
    except Exception as exc:
        logger.info("Fund TER: AMFI unavailable (%s); using the mirror", exc)
        table = _download_mirror()
    if len(table) < 500:  # a broken or partial file: keep yesterday's
        raise RuntimeError(f"TER file has only {len(table)} schemes")
    return table


def _download_amfi() -> dict:
    year = _financial_year(date.today())
    s = requests.Session()
    months = s.get(f"{BASE}/api/populate-ter-month", params={"year": year}, headers=HEADERS,
                   timeout=(5, 30)).json()
    if not months:
        raise RuntimeError(f"No TER months for {year}")
    month = months[0]["MonthNumber"]
    r = s.get(f"{BASE}/api/populate-te-rdata-revised", headers=HEADERS, timeout=(5, 120),
              params={"MF_ID": "All", "Month": month, "strCat": "-1", "strType": "-1", "excel": "true"})
    r.raise_for_status()
    table = parse(r.content)
    logger.info("Fund TER: %d schemes for %s", len(table), month)
    return table


def _refresh(old: dict | None) -> dict:
    global _mem
    try:
        fresh = _download()
        _cache_path().write_text(json.dumps(fresh))
    except Exception as exc:
        logger.info("Fund TER download failed: %s", exc)
        with _lock:  # keep serving what we had; try again later
            _mem = (time.time() - TTL + RETRY_AFTER_FAILURE, old or {})
        return old or {}
    with _lock:
        _mem = (time.time(), fresh)
    return fresh


def table() -> dict:
    """All schemes' fees: memory, then disk (a day), then AMFI. Once a file
    exists, an expired one is still served while a fresh copy is fetched in
    the background; a failed download keeps the last good file."""
    global _mem, _refreshing
    now = time.time()
    with _lock:
        if _mem and now - _mem[0] < TTL:
            return _mem[1]
    path = _cache_path()
    old: dict | None = None
    try:
        if path.exists():
            old = json.loads(path.read_text())
            if now - path.stat().st_mtime < TTL:
                with _lock:
                    _mem = (now, old)
                return old
    except Exception:
        old = None
    if old:
        with _lock:
            _mem = (now - TTL + RETRY_AFTER_FAILURE, old)  # serve it while a fresh copy is fetched
            start, _refreshing = not _refreshing, True
        if start:
            def run():
                global _refreshing
                try:
                    _refresh(old)
                finally:
                    _refreshing = False
            threading.Thread(target=run, name="fund-ter-refresh", daemon=True).start()
        return old
    with _first:  # no file yet: one download, others wait for it
        with _lock:
            if _mem and time.time() - _mem[0] < TTL:
                return _mem[1]
        return _refresh(None)


def for_row(row: dict, fees: dict | None = None) -> dict | None:
    """Fees for one listing row, with the row's own plan picked out."""
    hit = (fees if fees is not None else table()).get(norm(scheme_name(row)))
    if not hit:
        return None
    direct = str(row.get("plan") or "").lower().startswith("direct")
    return {"ter": hit["direct" if direct else "regular"], "base": hit["direct_base" if direct else "regular_base"],
            "direct": hit["direct"], "regular": hit["regular"], "as_of": hit["as_of"],
            "plan": "Direct" if direct else "Regular"}


def build(code: str) -> dict:
    from ..data.listings import get_store

    row = next((r for r in get_store().rows("india") if r.get("type") == "mf" and str(r["symbol"]) == str(code)), None)
    if row is None:
        return {"status": "unknown", "note": "No such scheme."}
    fees = for_row(row)
    if not fees or fees["ter"] is None:
        return {"status": "missing", "note": "Expense ratio not published for this scheme."}
    return {"status": "ok", "code": str(code), **fees}
