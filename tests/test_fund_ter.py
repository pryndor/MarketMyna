"""Expense ratios from AMFI's TER file: latest row per scheme, matched by name."""

import io
from datetime import datetime

from openpyxl import Workbook

from marketmyna.services import fund_ter

HEAD = ["NSDL Scheme Code", "Scheme Name", "Scheme Type", "Scheme Category", "TER Date",
        "Regular Plan - Base Expense Ratio (BER) (%)", "Regular Plan - Brokerage cost (%)",
        "Regular Plan - Transaction Cost (%)", "Regular Plan - Statutory Levies (including GST) (%)",
        "Regular Plan - Total TER (%)", "Direct Plan - Base Expense Ratio (BER) (%)", "Direct Plan - Brokerage cost (%)",
        "Direct Plan - Transaction Cost (%)", "Direct Plan - Statutory Levies (including GST) (%)",
        "Direct Plan - Total TER (%)"]


def _xlsx(rows):
    wb = Workbook()
    ws = wb.active
    ws.append(HEAD)
    for r in rows:
        ws.append(r)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _r(name, day, reg, dir_):
    return ["X", name, "Open Ended", "Equity Scheme - Large Cap Fund", datetime(2026, 11, day),
            0.5, 0, 0, 0.2, reg, 0.14, 0, 0, 0.17, dir_]


def test_parse_keeps_latest_row_per_scheme():
    t = fund_ter.parse(_xlsx([_r("Acme Large Cap Fund", 20, 0.75, 0.35), _r("Acme Large Cap Fund", 22, 0.71, 0.31),
                              _r("Acme Large Cap Fund", 5, 0.9, 0.5)]))
    hit = t[fund_ter.norm("Acme Large Cap Fund")]
    assert hit["as_of"] == "2026-11-22" and hit["direct"] == 0.31 and hit["regular"] == 0.71 and hit["direct_base"] == 0.14


def test_row_matches_by_scheme_name_and_picks_its_plan():
    t = fund_ter.parse(_xlsx([_r("Acme Banking & PSU Fund", 22, 0.71, 0.31)]))
    direct = fund_ter.for_row({"name": "Acme Banking and PSU Fund - Direct Plan - Growth", "plan": "Direct"}, t)
    regular = fund_ter.for_row({"scheme": "Acme Banking & PSU Fund", "name": "whatever", "plan": "Regular"}, t)
    assert direct["ter"] == 0.31 and direct["plan"] == "Direct"
    assert regular["ter"] == 0.71 and regular["direct"] == 0.31
    assert fund_ter.for_row({"name": "Other Fund - Direct Plan - Growth", "plan": "Direct"}, t) is None


def test_mirror_csv_and_fallback(monkeypatch):
    csv_text = (",".join(f'"{h}"' for h in ["NSDL Scheme Code", "Scheme Name"] + HEAD[5:]) + "\n"
                + '"X","Acme Large Cap Fund",0.48,0.02,0.0,0.21,0.71,0.14,0.02,0.0,0.15,0.31\n')
    t = fund_ter.parse_csv(csv_text, "2026-11-23")
    assert t[fund_ter.norm("Acme Large Cap Fund")]["direct"] == 0.31 and t[fund_ter.norm("Acme Large Cap Fund")]["regular_base"] == 0.48

    big = {f"s{i}": {} for i in range(600)}

    def amfi_down():
        raise TimeoutError("connect timeout")

    monkeypatch.setattr(fund_ter, "_download_amfi", amfi_down)
    monkeypatch.setattr(fund_ter, "_download_mirror", lambda: big)
    assert fund_ter._download() is big
