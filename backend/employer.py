"""Employer Group roll-ups: the whole book treated as one self-insured employer.

Pure functions over the cached aggregates in db.py. These turn the data into
the facts behind the product recommendations (stop-loss exposure, claims
volatility, steerable spend). Pricing inputs such as fees and loads are
assumptions and are set in the UI.
"""

from __future__ import annotations

import math

MONTHS = 12
# Recommend the lowest specific deductible whose expected reimbursements are
# at most this share of annual claims, i.e. the employer keeps ~99% of the risk.
RETENTION_TARGET = 0.01
STEER_LABEL = {"DRG": "Inpatient (DRG)", "PROCEDURE": "Outpatient & professional"}
MONTH_LABEL = {f"2009-{m:02d}": n for m, n in enumerate(
    "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(), start=1)}


def stop_loss(tiers: list[dict], lives: int) -> dict:
    rows = sorted(tiers, key=lambda t: int(t["ded"]))
    total = float(rows[0]["total"]) if rows else 0.0
    out = [
        {"deductible": int(t["ded"]), "claimants": int(t["claimants"]),
         "excess": float(t["excess"]),
         "excessPct": round(float(t["excess"]) / total * 100, 2) if total else 0.0,
         "excessPmpm": round(float(t["excess"]) / lives / MONTHS, 2) if lives else 0.0}
        for t in rows
    ]
    within = [r for r in out if r["excessPct"] <= RETENTION_TARGET * 100]
    recommended = within[0]["deductible"] if within else (out[-1]["deductible"] if out else 0)
    return {"annualClaims": total,
            "maxClaim": float(rows[0]["max_claim"]) if rows else 0.0,
            "tiers": out, "recommendedDeductible": recommended}


def volatility(monthly: list[dict]) -> dict:
    vals = [float(m["claims"]) for m in monthly]
    if not vals:
        return {"monthly": [], "monthlyCv": 0.0, "annualCv": 0.0}
    mean = sum(vals) / len(vals)
    sd = math.sqrt(sum((v - mean) ** 2 for v in vals) / len(vals))
    cv = sd / mean if mean else 0.0
    return {
        "monthly": [{"month": MONTH_LABEL.get(m["month"], m["month"]),
                     "claims": float(m["claims"]),
                     "pctOfAvg": round(float(m["claims"]) / mean * 100, 1)}
                    for m in monthly],
        "monthlyCv": round(cv, 4),
        # Rough annual CV assuming independent months. It's an upper-bound
        # style proxy: seasonality inflates the monthly CV.
        "annualCv": round(cv / math.sqrt(MONTHS), 4),
    }


def steerage(rows: list[dict]) -> dict:
    total = sum(float(r["total"]) for r in rows)
    steer = sum(float(r["steerable"]) for r in rows)
    return {
        "pct": round(steer / total * 100, 1) if total else 0.0,
        "byType": [{"type": STEER_LABEL.get(r["code_type"], r["code_type"]),
                    "pct": round(float(r["steerable"]) / float(r["total"]) * 100, 1)}
                   for r in sorted(rows, key=lambda r: r["code_type"]) if float(r["total"])],
    }


def summarize(lives: int, tiers: list[dict], monthly: list[dict], steer_rows: list[dict]) -> dict:
    sl = stop_loss(tiers, lives)
    by_ded = {t["deductible"]: t for t in sl["tiers"]}
    return {
        "lives": lives,
        "annualClaims": sl["annualClaims"],
        "pmpm": round(sl["annualClaims"] / lives / MONTHS, 2) if lives else 0.0,
        "claimantsOver50k": by_ded.get(50_000, {}).get("claimants", 0),
        "claimantsOver100k": by_ded.get(100_000, {}).get("claimants", 0),
        "stopLoss": sl,
        "volatility": volatility(monthly),
        "steerage": steerage(steer_rows),
    }
