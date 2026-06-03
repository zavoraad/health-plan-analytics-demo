"""FastAPI backend for the Health Plan Analytics demo.

Serves aggregate metrics (utilization, costs, quality) computed from the
hls_healthcare.aaron_zavora_claims_demo claims tables, plus a Genie proxy.
In production it also serves the built React frontend (../dist).
"""

from __future__ import annotations

import os
import threading
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import db
import genie

app = FastAPI(title="Health Plan Analytics API")

# CORS for local Vite dev server.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Brand colors for the cost-mix donut (matches the frontend palette).
SRC_COLORS = {"Inpatient": "#FF3621", "Outpatient": "#0E7C86", "Professional": "#F2A93B"}

PLAN_NAME = "Meridian Health Plan"
PLAN_SEGMENT = "Medicare · CMS DE-SynPUF claims"
AS_OF = "Jul – Dec 2009"


# --- Helpers ----------------------------------------------------------------
def _pivot_monthly():
    """Return {month: {Inpatient:{claims,allowed}, ...}} for display months only."""
    out: dict[str, dict] = {m: {} for m in db.DISPLAY_MONTHS}
    half = {"H1": {}, "H2": {}}  # for deltas: allowed/claims by src per half
    for r in db.monthly_by_src():
        month = r["month"]
        label = db.SRC_LABEL.get(r["clm_src"])
        if not label:
            continue
        rec = {"claims": int(r["claims"]), "allowed": float(r["allowed"])}
        if month in out:
            out[month][label] = rec
        # accumulate halves
        bucket = "H2" if month >= "2009-07" else "H1"
        agg = half[bucket].setdefault(label, {"claims": 0, "allowed": 0.0})
        agg["claims"] += rec["claims"]
        agg["allowed"] += rec["allowed"]
    return out, half


def _pct_change(cur: float, prior: float) -> float:
    if not prior:
        return 0.0
    return round((cur - prior) / prior * 100, 1)


# --- Metadata + KPIs --------------------------------------------------------
@app.get("/api/meta")
def meta():
    return {
        "plan": PLAN_NAME,
        "segment": PLAN_SEGMENT,
        "asOf": AS_OF,
        "members": db.members(),
    }


@app.get("/api/kpis")
def kpis():
    n_members = db.members()
    pivot, half = _pivot_monthly()

    # PMPM per half = total allowed / members / months(6)
    def half_pmpm(h):
        tot = sum(v["allowed"] for v in half[h].values())
        return tot / n_members / 6

    pmpm_cur, pmpm_prior = half_pmpm("H2"), half_pmpm("H1")

    # Denial rate (overall) + H2 vs H1 from monthly join
    dov = db.denial_overall()
    dm = {r["month"]: r for r in db.denial_monthly()}
    def half_denial(months):
        d = sum(int(dm[m]["denied"]) for m in months if m in dm)
        t = sum(int(dm[m]["total"]) for m in months if m in dm)
        return (d / t * 100) if t else 0
    h2_months = [m for m in dm if m >= "2009-07"]
    h1_months = [m for m in dm if m < "2009-07"]
    den_cur, den_prior = half_denial(h2_months), half_denial(h1_months)

    # Readmission rate
    rm = db.readmit_monthly()
    def half_readmit(pred):
        a = sum(int(r["admissions"]) for r in rm if pred(r["month"]))
        rr = sum(int(r["readmits"]) for r in rm if pred(r["month"]))
        return (rr / a * 100) if a else 0
    rm_cur = half_readmit(lambda m: m >= "2009-07")
    rm_prior = half_readmit(lambda m: m < "2009-07")

    # ALOS
    al = db.alos_monthly()
    def half_alos(pred):
        vals = [float(r["alos"]) for r in al if pred(r["month"]) and r["alos"] is not None]
        return sum(vals) / len(vals) if vals else 0
    al_cur = half_alos(lambda m: m >= "2009-07")
    al_prior = half_alos(lambda m: m < "2009-07")

    return [
        {
            "id": "members", "label": "Total Members",
            "value": f"{n_members:,}", "delta": 0.0,
            "deltaLabel": "enrolled", "goodDirection": "up",
        },
        {
            "id": "pmpm", "label": "Medical Cost PMPM",
            "value": f"${pmpm_cur:,.0f}",
            "delta": _pct_change(pmpm_cur, pmpm_prior),
            "deltaLabel": "vs prior 6 mo", "goodDirection": "down",
        },
        {
            "id": "denial", "label": "Claim Denial Rate",
            "value": f"{dov['rate']:.1f}%",
            "delta": _pct_change(den_cur, den_prior),
            "deltaLabel": "vs prior 6 mo", "goodDirection": "down",
        },
        {
            "id": "alos", "label": "Avg Length of Stay",
            "value": f"{al_cur:.1f} days",
            "delta": _pct_change(al_cur, al_prior),
            "deltaLabel": "vs prior 6 mo", "goodDirection": "down",
        },
        {
            "id": "readmit", "label": "30-Day Readmission",
            "value": f"{rm_cur:.1f}%",
            "delta": _pct_change(rm_cur, rm_prior),
            "deltaLabel": "vs prior 6 mo", "goodDirection": "down",
        },
    ]


# --- Views ------------------------------------------------------------------
@app.get("/api/overview")
def overview():
    n = db.members()
    pivot, _ = _pivot_monthly()
    pmpm_trend, ip_trend = [], []
    for m in db.DISPLAY_MONTHS:
        rec = pivot[m]
        total_allowed = sum(v["allowed"] for v in rec.values())
        pmpm_trend.append({"month": db.MONTH_LABEL[m], "total": round(total_allowed / n)})
        ip_claims = rec.get("Inpatient", {}).get("claims", 0)
        ip_trend.append({"month": db.MONTH_LABEL[m], "per1000": round(ip_claims / n * 1000, 1)})

    # cost mix (current period total by source)
    mix = {}
    for m in db.DISPLAY_MONTHS:
        for label, v in pivot[m].items():
            mix[label] = mix.get(label, 0) + v["allowed"]
    cost_mix = [
        {"name": k, "value": round(v / n / 6), "color": SRC_COLORS.get(k, "#5A7682")}
        for k, v in sorted(mix.items(), key=lambda x: -x[1])
    ]

    # readmission rate trend
    rm = {r["month"]: r for r in db.readmit_monthly()}
    readmit_trend = []
    for m in db.DISPLAY_MONTHS:
        r = rm.get(m)
        rate = (int(r["readmits"]) / int(r["admissions"]) * 100) if r and int(r["admissions"]) else 0
        readmit_trend.append({"month": db.MONTH_LABEL[m], "rate": round(rate, 1)})

    return {"pmpmTrend": pmpm_trend, "costMix": cost_mix,
            "inpatientTrend": ip_trend, "readmitTrend": readmit_trend}


@app.get("/api/utilization")
def utilization():
    n = db.members()
    pivot, _ = _pivot_monthly()
    trend = []
    for m in db.DISPLAY_MONTHS:
        rec = pivot[m]
        trend.append({
            "month": db.MONTH_LABEL[m],
            "inpatient": round(rec.get("Inpatient", {}).get("claims", 0) / n * 1000, 1),
            "outpatient": round(rec.get("Outpatient", {}).get("claims", 0) / n * 1000, 1),
            "professional": round(rec.get("Professional", {}).get("claims", 0) / n * 1000, 1),
        })
    by_category = [
        {"category": d["category"], "claims": int(d["claims"])}
        for d in db.cost_drivers()
    ]
    return {"trend": trend, "byCategory": by_category}


@app.get("/api/costs")
def costs():
    n = db.members()
    pivot, _ = _pivot_monthly()
    trend = []
    for m in db.DISPLAY_MONTHS:
        rec = pivot[m]
        trend.append({
            "month": db.MONTH_LABEL[m],
            "inpatient": round(rec.get("Inpatient", {}).get("allowed", 0) / n),
            "outpatient": round(rec.get("Outpatient", {}).get("allowed", 0) / n),
            "professional": round(rec.get("Professional", {}).get("allowed", 0) / n),
        })

    mix = {}
    for m in db.DISPLAY_MONTHS:
        for label, v in pivot[m].items():
            mix[label] = mix.get(label, 0) + v["allowed"]
    cost_mix = [
        {"name": k, "value": round(v / n / 6), "color": SRC_COLORS.get(k, "#5A7682")}
        for k, v in sorted(mix.items(), key=lambda x: -x[1])
    ]

    drivers_raw = db.cost_drivers()
    total = sum(float(d["allowed"]) for d in drivers_raw) or 1
    drivers = [
        {
            "condition": d["category"],
            "pmpm": round(float(d["allowed"]) / n / 6),
            "share": round(float(d["allowed"]) / total * 100, 1),
        }
        for d in drivers_raw
    ]
    return {"trend": trend, "mix": cost_mix, "drivers": drivers}


@app.get("/api/quality")
def quality():
    reasons = [
        {"measure": r["reason"], "n": int(r["n"])} for r in db.denial_reasons()
    ]
    dm = {r["month"]: r for r in db.denial_monthly()}
    denial_trend = []
    for m in db.DISPLAY_MONTHS:
        r = dm.get(m)
        rate = (int(r["denied"]) / int(r["total"]) * 100) if r and int(r["total"]) else 0
        denial_trend.append({"month": db.MONTH_LABEL[m], "denialRate": round(rate, 1)})

    al = {r["month"]: r for r in db.alos_monthly()}
    alos_trend = [
        {"month": db.MONTH_LABEL[m], "alos": float(al[m]["alos"]) if m in al and al[m]["alos"] is not None else 0}
        for m in db.DISPLAY_MONTHS
    ]
    return {"denialReasons": reasons, "denialTrend": denial_trend, "alosTrend": alos_trend}


# --- Genie ------------------------------------------------------------------
class GenieAsk(BaseModel):
    message: str
    conversation_id: str | None = None


@app.post("/api/genie/ask")
def genie_ask(body: GenieAsk):
    try:
        return genie.ask(body.message, body.conversation_id)
    except Exception as e:  # noqa: BLE001
        return JSONResponse(status_code=502, content={"error": str(e)})


# --- Static frontend (production) -------------------------------------------
_dist = Path(__file__).resolve().parent.parent / "dist"
if _dist.exists():
    app.mount("/", StaticFiles(directory=str(_dist), html=True), name="static")


# --- Startup ----------------------------------------------------------------
@app.on_event("startup")
def _startup():
    if os.getenv("SKIP_PREWARM") != "1":
        threading.Thread(target=db.prewarm, daemon=True).start()
