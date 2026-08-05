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
from datetime import date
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
    # Excess cost, same formula as the dashboard KPI: summed only over codes
    # billed ABOVE the national average, so below-average codes don't net it out.
    excess_cost = 0.0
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
        code_excess = (p_avg - n_avg) * p_claims if p_avg > n_avg else 0.0
        excess_cost += code_excess
        if variance is not None and variance > 0:
            above += 1

        services.append({
            "code": r["code"],
            "description": r.get("drg_description") or None,
            "excess": round(code_excess, 2),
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
            # Spend above the national benchmark for this provider — the
            # savings opportunity if their costs were brought to benchmark.
            "excessCost": round(excess_cost, 2),
            "excessSharePct": (
                round(excess_cost / total_cost * 100, 1) if total_cost else 0
            ),
            "peerRatio": round(peer_ratio, 2),
            "tier": (
                "High" if peer_ratio >= db.TIER_HIGH
                else "Medium" if peer_ratio >= db.TIER_MED
                else "Low"
            ),
        },
        "services": services,
    }


@app.get("/api/siu/provider/{provider}/members")
def siu_provider_members(provider: str, request: Request):
    """Risk-adjustment context for a provider's member panel.

    risk_score is a member's total allowed amount / the population median, so
    1.0 is the median member. `riskAdjustedPeerRatio` divides the provider's raw
    peer ratio by their panel's average risk — a provider 2x national cost with a
    2x-sicker panel lands near 1.0 and is likely explained by case mix.
    """
    pid = "".join(ch for ch in provider if ch.isalnum())
    if not pid:
        return JSONResponse(status_code=400, content={"error": "invalid provider"})

    w = user_client(request)
    rows = db.provider_members(w, pid)
    r = rows[0] if rows else {}
    members = int(r.get("members") or 0)
    if not members:
        return JSONResponse(
            status_code=404,
            content={"error": "no member claims found for this provider"},
        )

    def f(key):
        v = r.get(key)
        return round(float(v), 3) if v is not None else None

    return {
        "provider": pid,
        "members": members,
        "scored": int(r.get("scored") or 0),
        "avgRisk": f("avg_risk"),
        "medianRisk": f("median_risk"),
        "minRisk": f("min_risk"),
        "maxRisk": f("max_risk"),
        "highRisk": int(r.get("high_risk") or 0),
        "lowRisk": int(r.get("low_risk") or 0),
    }


SEX = {"1": "Male", "2": "Female"}
RACE = {"1": "White", "2": "Black", "3": "Other", "5": "Hispanic"}


def _age(birth_dt: str | None) -> int | None:
    """birth_dt arrives as a YYYYMMDD string."""
    if not birth_dt or len(birth_dt) < 4 or not birth_dt[:4].isdigit():
        return None
    return date.today().year - int(birth_dt[:4])


@app.get("/api/siu/provider/{provider}/claims")
def siu_provider_claims(provider: str, request: Request):
    """Every claim a provider billed (capped), highest allowed amount first."""
    pid = "".join(ch for ch in provider if ch.isalnum())
    if not pid:
        return JSONResponse(status_code=400, content={"error": "invalid provider"})

    w = user_client(request)
    rows = db.provider_claims(w, pid)
    tot = (db.provider_claims_total(w, pid) or [{}])[0]
    total = int(tot.get("claims") or 0)

    return {
        "provider": pid,
        "total": total,
        "shown": len(rows),
        "truncated": total > len(rows),
        "totalAllowed": float(tot.get("allowed") or 0),
        "claims": [
            {
                "claimId": r["clm_id"],
                "memberId": r["member_id"],
                "source": db.SRC_LABEL.get(r["clm_src"], r["clm_src"]),
                "serviceDate": str(r["srv_strt_dt"]) if r["srv_strt_dt"] else None,
                "lines": int(r["lines_"] or 0),
                "allowed": float(r["allowed"] or 0),
                "deniedLines": int(r["denied_lines"] or 0),
                "drgCode": (r["drg_cd"] or "").strip() or None,
            }
            for r in rows
        ],
    }


@app.get("/api/siu/provider/{provider}/member-list")
def siu_provider_member_list(provider: str, request: Request):
    """A provider's member panel: demographics + risk score, sickest first."""
    pid = "".join(ch for ch in provider if ch.isalnum())
    if not pid:
        return JSONResponse(status_code=400, content={"error": "invalid provider"})

    w = user_client(request)
    rows = db.provider_member_list(w, pid)
    summary = db.provider_members(w, pid)
    s = summary[0] if summary else {}
    total = int(s.get("members") or 0)

    def num(v):
        return round(float(v), 2) if v is not None else None

    return {
        "provider": pid,
        "total": total,
        "shown": len(rows),
        "truncated": total > len(rows),
        "summary": {
            "members": total,
            "scored": int(s.get("scored") or 0),
            "avgRisk": num(s.get("avg_risk")),
            "medianRisk": num(s.get("median_risk")),
            "highRisk": int(s.get("high_risk") or 0),
            "lowRisk": int(s.get("low_risk") or 0),
        },
        "members": [
            {
                "memberId": r["member_id"],
                "claims": int(r["claims"] or 0),
                "allowed": float(r["allowed"] or 0),
                "sex": SEX.get(r["sex_ident_cd"] or ""),
                "race": RACE.get(r["race_cd"] or ""),
                "state": r["state_cd"],
                "age": _age(r["birth_dt"]),
                "deceased": bool(r["death_dt"]),
                "esrd": (r["ESRD_IND"] or "") == "Y",
                "riskScore": num(r["risk_score"]),
                "totalAllowed": float(r["total_allowed_amt"] or 0)
                if r["total_allowed_amt"] is not None
                else None,
            }
            for r in rows
        ],
    }


# --- Letter generation ------------------------------------------------------
LETTER_TOP_N = 8  # codes to itemise in the letter body


@app.get("/api/siu/provider/{provider}/letter")
def siu_provider_letter(provider: str, request: Request, rate: str = "procedure"):
    """Draft a peer-variance notification letter for a provider.

    Assembled entirely from figures already on screen — no new metrics and no
    invented findings. Deliberately framed as an educational//inquiry notice
    rather than an allegation, since above-benchmark cost is a screening signal.
    Returned as text for the reviewer to edit; nothing is sent.
    """
    pid = "".join(ch for ch in provider if ch.isalnum())
    if not pid:
        return JSONResponse(status_code=400, content={"error": "invalid provider"})

    detail = siu_provider(pid, request, rate)
    if isinstance(detail, JSONResponse):  # provider not found
        return detail

    s = detail["summary"]
    basis = "DRG" if rate == "drg" else "procedure"
    services = sorted(
        (v for v in detail["services"] if (v["variancePct"] or 0) > 0),
        key=lambda v: v["variancePct"] or 0,
        reverse=True,
    )[:LETTER_TOP_N]

    # Risk context is best-effort: a provider with no linkable member claims
    # still gets a letter, just without the case-mix paragraph.
    risk = None
    try:
        rr = siu_provider_members(pid, request)
        if not isinstance(rr, JSONResponse):
            risk = rr
    except Exception:  # noqa: BLE001
        risk = None

    lines = [
        f"Date: {date.today():%B %d, %Y}",
        "",
        f"Provider ID: {pid}",
        "",
        "RE: Comparative billing review — cost variance relative to peers",
        "",
        "Dear Provider,",
        "",
        f"As part of {PLAN_NAME}'s routine payment-integrity program, we "
        f"periodically compare each provider's billed costs against national "
        f"benchmarks for the same {basis} codes. This letter summarises what our "
        f"review found for your practice and invites your response.",
        "",
        "SUMMARY OF REVIEW",
        "",
        f"  Codes reviewed:               {s['codeCount']:,}",
        f"  Claims reviewed:              {s['totalClaims']:,}",
        f"  Total allowed amount:         ${s['totalCost']:,.2f}",
        f"  Average cost per claim:       ${s['avgCostPerClaim']:,.2f}",
        f"  Peer ratio (cost vs. national): {s['peerRatio']}x",
        f"  Codes above national average: {s['codesAboveNational']:,} "
        f"of {s['codeCount']:,}",
        f"  Codes above national 75th pct: {s['codesAboveP75']:,} "
        f"of {s['codeCount']:,}",
        "",
    ]

    if services:
        lines += [
            f"CODES WITH THE LARGEST VARIANCE (top {len(services)})",
            "",
            f"  {'Code':<8} {'Claims':>7} {'Your avg':>12} {'National avg':>13} "
            f"{'Variance':>10}",
            f"  {'-'*8} {'-'*7} {'-'*12} {'-'*13} {'-'*10}",
        ]
        for v in services:
            label = v["code"]
            lines.append(
                f"  {label:<8} {v['claims']:>7,} ${v['avgCost']:>11,.2f} "
                f"${v['nationalAvgCost']:>12,.2f} {v['variancePct']:>9.1f}%"
            )
            if v.get("description"):
                lines.append(f"           {v['description']}")
        lines.append("")

    if risk and risk.get("avgRisk") is not None:
        avg = risk["avgRisk"]
        direction = (
            "higher than" if avg > 1.1 else "lower than" if avg < 0.9 else "in line with"
        )
        lines += [
            "MEMBER CASE MIX",
            "",
            f"  Attributed members:      {risk['members']:,}",
            f"  Average member risk:     {avg} ({direction} the median member)",
            f"  Members at 2x+ risk:     {risk['highRisk']:,}",
            "",
            f"We note your member panel's average risk score is {avg}, which is "
            f"{direction} the median member. Case mix is one of several factors "
            f"that can legitimately explain higher-than-benchmark costs, and we "
            f"have taken it into account in preparing this notice.",
            "",
        ]

    lines += [
        "WHAT THIS MEANS",
        "",
        "A cost variance above the national benchmark is a screening signal, not "
        "a finding of improper billing. Differences in patient acuity, "
        "specialty, site of service, and local cost structures can all produce "
        "legitimate variance.",
        "",
        "REQUESTED ACTION",
        "",
        "Please review the codes listed above and let us know within 30 days "
        "whether there are clinical or operational factors we should account "
        "for. If you believe our benchmark comparison is inaccurate, please "
        "provide supporting documentation and we will re-review.",
        "",
        "No payment adjustment or recovery action is being taken as a result of "
        "this letter.",
        "",
        "Sincerely,",
        "",
        "Special Investigations Unit",
        PLAN_NAME,
        "",
        "-" * 70,
        f"Benchmarks derived from cost_percentile_reference ({basis} basis). "
        "Draft generated for internal review — verify before sending.",
    ]

    return {
        "provider": pid,
        "rate": rate,
        "generatedOn": date.today().isoformat(),
        "letter": "\n".join(lines),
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


class ProviderAsk(BaseModel):
    message: str | None = None
    rate: str = "procedure"
    conversation_id: str | None = None


@app.post("/api/siu/provider/{provider}/genie")
def siu_provider_genie(provider: str, body: ProviderAsk, request: Request):
    """Chat with Genie about one provider.

    The provider id and catalog are prepended so Genie keeps the subject in
    scope; it writes and runs its own SQL from there. Keep questions focused —
    broad multi-part prompts make Genie emit a single sprawling query that can
    come back empty.
    """
    pid = "".join(ch for ch in provider if ch.isalnum())
    if not pid or not (body.message or "").strip():
        return JSONResponse(
            status_code=400, content={"error": "provider and message are required"}
        )

    prompt = (
        f"In {db.CATALOG}.{db.SCHEMA}, for servicing provider {pid} "
        f"(claim_line.servicing_prvdr): {body.message.strip()}"
    )
    try:
        return genie.ask(user_client(request), prompt, body.conversation_id)
    except Exception as e:  # noqa: BLE001
        return JSONResponse(status_code=502, content={"error": str(e)})


@app.get("/api/siu/provider/{provider}/analysis")
def siu_provider_analysis(provider: str, request: Request, rate: str = "procedure"):
    """Deterministic narrative summary + recommended next steps.

    Built from the same verified figures the UI already shows, NOT from an LLM.
    The Genie space is a SQL analyst — it declines to give investigative
    recommendations, and broad analytical prompts make it return misleading
    empty results. So the summary is derived here where the numbers are known
    to be right, and Genie handles the follow-up Q&A instead.
    """
    pid = "".join(ch for ch in provider if ch.isalnum())
    if not pid:
        return JSONResponse(status_code=400, content={"error": "invalid provider"})

    detail = siu_provider(pid, request, rate)
    if isinstance(detail, JSONResponse):
        return detail

    s = detail["summary"]
    basis = "DRG" if rate == "drg" else "procedure"
    top = sorted(
        (v for v in detail["services"] if v["excess"] > 0),
        key=lambda v: v["excess"],
        reverse=True,
    )[:5]

    risk = siu_provider_members(pid, request)
    risk = None if isinstance(risk, JSONResponse) else risk
    avg_risk = (risk or {}).get("avgRisk")
    risk_adj = round(s["peerRatio"] / avg_risk, 2) if avg_risk else None

    # --- Summary ---
    summary = [
        f"Provider {pid} billed {s['codeCount']:,} distinct {basis} codes across "
        f"{s['totalClaims']:,} claims, totalling ${s['totalCost']:,.0f} allowed "
        f"(${s['avgCostPerClaim']:,.2f} per claim).",
        f"Their claim-weighted cost runs {s['peerRatio']}× the national average "
        f"for the same codes, placing them in the {s['tier'].lower()} risk tier. "
        f"{s['codesAboveNational']:,} of {s['codeCount']:,} codes bill above the "
        f"national average and {s['codesAboveP75']:,} exceed the national 75th "
        f"percentile.",
        f"Spend above benchmark totals ${s['excessCost']:,.0f}, or "
        f"{s['excessSharePct']}% of this provider's allowed amount — the "
        f"theoretical savings opportunity if their costs came to benchmark.",
    ]
    if risk and avg_risk:
        summary.append(
            f"Their panel of {risk['members']:,} members carries an average risk "
            f"score of {avg_risk} against a population median of 1.0, with "
            f"{risk['highRisk']:,} members at 2× or higher risk. Adjusting the "
            f"peer ratio for case mix gives {risk_adj}×."
        )

    # --- Findings ---
    findings = []
    if top:
        v = top[0]
        label = v["code"] + (f" — {v['description']}" if v.get("description") else "")
        findings.append(
            f"Code {label} is the single largest contributor: {v['claims']:,} "
            f"claims at ${v['avgCost']:,.2f} versus a national average of "
            f"${v['nationalAvgCost']:,.2f} ({v['variancePct']:+.1f}%), "
            f"${v['excess']:,.0f} of excess."
        )
        concentration = sum(v["excess"] for v in top)
        if s["excessCost"]:
            findings.append(
                f"The top {len(top)} codes account for "
                f"${concentration:,.0f} ({concentration / s['excessCost'] * 100:.0f}%) "
                f"of total excess — the variance is concentrated, not spread evenly."
            )
    if s["codeCount"]:
        share = s["codesAboveP75"] / s["codeCount"] * 100
        findings.append(
            f"{share:.0f}% of this provider's codes bill above the national 75th "
            f"percentile."
            + (
                " That is a broad pattern rather than a few outlier codes."
                if share >= 40
                else " That is a limited subset of their billing."
            )
        )
    if risk_adj is not None:
        findings.append(
            f"Risk-adjusted peer ratio is {risk_adj}×"
            + (
                ", so case mix does not explain the variance."
                if risk_adj >= db.TIER_MED
                else ", so the raw variance is largely explained by a sicker-"
                "than-median member panel."
            )
        )

    # --- Recommendations ---
    recs = []
    if top:
        codes = ", ".join(v["code"] for v in top[:3])
        recs.append(
            f"Pull and review the source claims for codes {codes} — the largest "
            f"excess contributors — to confirm documentation supports the billed "
            f"level of service."
        )
    if risk_adj is not None and risk_adj < db.TIER_MED:
        recs.append(
            "Before escalating, note the panel is sicker than median; consider "
            "comparing this provider against a specialty- and acuity-matched peer "
            "group rather than the national average."
        )
    else:
        recs.append(
            "Compare against a specialty-matched peer group to rule out that the "
            "national average is the wrong benchmark for this provider's mix."
        )
    recs.append(
        f"Send the peer-variance notification letter to open a documented dialogue "
        f"and give the provider 30 days to supply clinical context."
    )
    if s["totalClaims"] < 100:
        recs.append(
            f"Treat the ratio cautiously: only {s['totalClaims']:,} claims, so a "
            f"handful of high-cost services can move it materially."
        )
    recs.append(
        "Check whether the same pattern appears in adjacent periods, to separate "
        "a persistent billing practice from a one-off."
    )
    recs.append(
        "Use the chat below to interrogate the underlying claims, members, and "
        "denials for this provider before deciding whether to escalate."
    )

    return {
        "provider": pid,
        "rate": rate,
        "summary": summary,
        "findings": findings,
        "recommendations": recs,
        "savingsOpportunity": s["excessCost"],
    }


# --- Static frontend (production) -------------------------------------------
_dist = Path(__file__).resolve().parent.parent / "dist"


if _dist.exists():
    app.mount("/", StaticFiles(directory=str(_dist), html=True), name="static")
