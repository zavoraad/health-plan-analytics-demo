"""FastAPI backend for the FWA (Fraud, Waste & Abuse) detection app.

Two surfaces, both driven by cost_percentile_reference: a dashboard of
plan-wide cost-outlier aggregates, and an SIU workbench that drills into one
provider's full row set. Plus a Genie proxy.

Auth: on-behalf-of-user. Each request runs with the viewer's identity using
the forwarded `x-forwarded-access-token`; locally we fall back to the CLI
profile. In production this also serves the built React frontend (../dist).
"""

from __future__ import annotations

import os
from pathlib import Path

from databricks.sdk import WorkspaceClient
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import db
import genie

app = FastAPI(title="FWA Detection API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

PLAN_NAME = "Meridian Health Plan"
PLAN_SEGMENT = "Medicare · CMS DE-SynPUF claims"


def user_client(request: Request) -> WorkspaceClient:
    """Build a WorkspaceClient for the current viewer (on-behalf-of-user).

    On Databricks Apps the user's token arrives in `x-forwarded-access-token`.
    Locally there's no such header, so we fall back to the CLI profile.
    """
    token = request.headers.get("x-forwarded-access-token")
    if token:
        host = os.environ.get("DATABRICKS_HOST") or db.local_client().config.host
        # Force PAT so the SDK ignores the app SP's ambient OAuth env vars
        # (DATABRICKS_CLIENT_ID/SECRET) — otherwise Config rejects "more than
        # one authorization method configured: oauth and pat".
        return WorkspaceClient(host=host, token=token, auth_type="pat")
    return db.local_client()


CODE_TYPE = {"drg": "DRG", "procedure": "PROCEDURE"}


def _code_type(rate: str) -> str:
    return CODE_TYPE.get(rate, "PROCEDURE")


@app.get("/api/meta")
def meta():
    return {"plan": PLAN_NAME, "segment": PLAN_SEGMENT}


# --- Dashboard --------------------------------------------------------------
TIER_COLOR = {"High": "#C62828", "Medium": "#E65100", "Low": "#2E7D32"}
TIER_ORDER = {"High": 0, "Medium": 1, "Low": 2}


@app.get("/api/dashboard")
def dashboard(request: Request, rate: str = "procedure"):
    """Plan-wide cost-outlier overview.

    Every number here is computed from cost_percentile_reference — there are no
    modelled fraud scores. "Outlier" means the provider's own average cost for a
    code exceeds the national benchmark for that same code.
    """
    w = user_client(request)
    ct = _code_type(rate)

    t = db.fwa_totals(w, ct)[0]
    code_rows = int(t["code_rows"] or 0)
    above = int(t["above_p75"] or 0)

    tiers = sorted(
        (
            {
                "tier": r["tier"],
                "providers": int(r["providers"] or 0),
                "cost": float(r["cost"] or 0),
                "color": TIER_COLOR.get(r["tier"], "#5A6474"),
            }
            for r in db.fwa_tiers(w, ct)
        ),
        key=lambda x: TIER_ORDER.get(x["tier"], 9),
    )
    ranked = sum(x["providers"] for x in tiers) or 1
    for x in tiers:
        x["share"] = round(x["providers"] / ranked * 100, 1)

    top_codes = [
        {
            "code": r["code"],
            "providers": int(r["providers"] or 0),
            "claims": int(r["claims"] or 0),
            "excess": round(float(r["excess"] or 0)),
            # Only DRG codes have descriptions; procedure codes (CPT/HCPCS) have
            # no lookup table in this catalog.
            "description": r.get("drg_description") or None,
        }
        for r in db.fwa_top_codes(w, ct)
    ]

    outliers = []
    for r in db.fwa_outliers(w, ct):
        p_avg, n_avg = float(r["p_avg"] or 0), float(r["n_avg"] or 0)
        codes, hot = int(r["codes"] or 0), int(r["hot"] or 0)
        ratio = float(r["peer_ratio"] or 0)
        hot_share = hot / codes if codes else 0
        outliers.append({
            "provider": r["provider"],
            "codes": codes,
            "claims": int(r["claims"] or 0),
            "cost": round(float(r["cost"] or 0)),
            "hot": hot,
            "hotShare": round(hot_share * 100, 1),
            "avgCost": round(p_avg, 2),
            "nationalAvgCost": round(n_avg, 2),
            "peerRatio": round(ratio, 2),
            "variancePct": round((p_avg - n_avg) / n_avg * 100, 1) if n_avg else None,
            "tier": (
                "High" if ratio >= db.TIER_HIGH
                else "Medium" if ratio >= db.TIER_MED
                else "Low"
            ),
        })

    return {
        "rate": rate,
        "kpis": {
            "providers": int(t["providers"] or 0),
            "codeRows": code_rows,
            "claims": int(t["claims"] or 0),
            "cost": float(t["cost"] or 0),
            "aboveP75": above,
            "aboveP75Pct": round(above / code_rows * 100, 1) if code_rows else 0,
            "excessCost": float(t["excess_cost"] or 0),
        },
        "tiers": tiers,
        "topCodes": top_codes,
        "outliers": outliers,
    }


# --- SIU --------------------------------------------------------------------


@app.get("/api/siu/providers")
def siu_providers(request: Request, q: str = "", rate: str = "procedure"):
    """Typeahead over providers. 901k of them, so we never list them all."""
    term = "".join(ch for ch in q if ch.isalnum())
    if len(term) < 3:
        return {"providers": []}
    w = user_client(request)
    rows = db.provider_search(w, term, _code_type(rate))
    return {"providers": [
        {"provider": r["provider"],
         "claims": int(r["claims"] or 0),
         "totalCost": float(r["total_cost"] or 0),
         "codes": int(r["codes"] or 0)}
        for r in rows
    ]}


@app.get("/api/siu/provider/{provider}")
def siu_provider(provider: str, request: Request, rate: str = "procedure"):
    """Every row in cost_percentile_reference for one provider.

    Each row carries the provider's own cost next to the national benchmark;
    `variancePct` is the provider's avg vs. the national avg, which is the
    number an investigator actually sorts on.
    """
    pid = "".join(ch for ch in provider if ch.isalnum())
    if not pid:
        return JSONResponse(status_code=400, content={"error": "invalid provider"})

    w = user_client(request)
    rows = db.provider_detail(w, pid, _code_type(rate))
    if not rows:
        return JSONResponse(status_code=404, content={"error": "provider not found"})

    services, total_cost, total_claims, above = [], 0.0, 0, 0
    # Claim-weighted sums so the provider's peer ratio here matches the one the
    # dashboard computes in SQL — otherwise the two screens disagree on tier.
    w_provider, w_national = 0.0, 0.0
    for r in rows:
        p_avg = float(r["provider_avg_cost"] or 0)
        n_avg = float(r["national_avg_cost"] or 0)
        p_total = float(r["provider_total_cost"] or 0)
        p_claims = int(r["provider_claim_count"] or 0)
        p75 = float(r["national_percentile_75"] or 0)
        variance = ((p_avg - n_avg) / n_avg * 100) if n_avg else None

        total_cost += p_total
        total_claims += p_claims
        w_provider += p_avg * p_claims
        w_national += n_avg * p_claims
        if variance is not None and variance > 0:
            above += 1

        services.append({
            "code": r["code"],
            "description": r.get("drg_description") or None,
            "claims": p_claims,
            "avgCost": round(p_avg, 2),
            "totalCost": round(p_total, 2),
            "nationalAvgCost": round(n_avg, 2),
            "nationalMedianCost": round(float(r["national_median_cost"] or 0), 2),
            "nationalP25": round(float(r["national_percentile_25"] or 0), 2),
            "nationalP75": round(p75, 2),
            "nationalClaimCount": int(r["national_claim_count"] or 0),
            "variancePct": round(variance, 1) if variance is not None else None,
            # Above the national 75th percentile is the usual first-pass flag.
            "aboveP75": bool(p75 and p_avg > p75),
        })

    peer_ratio = (w_provider / w_national) if w_national else 0.0
    return {
        "provider": pid,
        "rate": rate,
        "summary": {
            "codeCount": len(services),
            "totalClaims": total_claims,
            "totalCost": round(total_cost, 2),
            "avgCostPerClaim": round(total_cost / total_claims, 2) if total_claims else 0,
            "codesAboveNational": above,
            "codesAboveP75": sum(1 for s in services if s["aboveP75"]),
            "peerRatio": round(peer_ratio, 2),
            "tier": (
                "High" if peer_ratio >= db.TIER_HIGH
                else "Medium" if peer_ratio >= db.TIER_MED
                else "Low"
            ),
        },
        "services": services,
    }


# --- Genie ------------------------------------------------------------------
class GenieAsk(BaseModel):
    message: str
    conversation_id: str | None = None


@app.post("/api/genie/ask")
def genie_ask(body: GenieAsk, request: Request):
    try:
        return genie.ask(user_client(request), body.message, body.conversation_id)
    except Exception as e:  # noqa: BLE001
        return JSONResponse(status_code=502, content={"error": str(e)})


# --- Static frontend (production) -------------------------------------------
_dist = Path(__file__).resolve().parent.parent / "dist"


if _dist.exists():
    app.mount("/", StaticFiles(directory=str(_dist), html=True), name="static")
