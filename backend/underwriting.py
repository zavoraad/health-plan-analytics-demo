"""Underwriting roll-ups — pure functions over the cached aggregate rows.

Inputs are the small result sets from db.underwriting_cells / db.risk_tiers;
nothing here touches the warehouse, so it's trivially testable.
"""

from __future__ import annotations

from collections import defaultdict
from typing import Any, Iterable

AGE_BANDS = ["<65", "65-69", "70-74", "75-79", "80-84", "85+", "Unknown"]
SEX_LABEL = {"1": "male", "2": "female"}
TIER_LABEL = {1: "< 0.5", 2: "0.5 – 1", 3: "1 – 2", 4: "2 – 5", 5: "5 – 10", 6: "10+"}
EXPERIENCE_MONTHS = 12  # calendar-year 2009 experience period
PARETO_MARKS = (1, 5, 10, 20, 50)


def _sum(rows: Iterable[dict], key: str) -> float:
    return sum(float(r[key]) for r in rows)


def _pmpm(allowed: float, members: float) -> float:
    return allowed / members / EXPERIENCE_MONTHS if members else 0.0


def _group(rows: Iterable[dict], key) -> dict[Any, tuple[float, float]]:
    """Group rows by key(row) → (members, allowed)."""
    acc: dict[Any, list[float]] = defaultdict(lambda: [0.0, 0.0])
    for r in rows:
        a = acc[key(r)]
        a[0] += float(r["members"])
        a[1] += float(r["allowed"])
    return {k: (m, al) for k, (m, al) in acc.items()}


def rating_factors(cells: list[dict]) -> dict:
    n, total = _sum(cells, "members"), _sum(cells, "allowed")
    base = _pmpm(total, n)
    factor = lambda m, al: round(_pmpm(al, m) / base, 3) if base else 0.0  # noqa: E731

    by_band = _group(cells, lambda r: r["age_band"])
    by_band_sex = _group(cells, lambda r: (r["age_band"], SEX_LABEL.get(str(r["sex"]))))
    by_sex = _group(cells, lambda r: SEX_LABEL.get(str(r["sex"])))
    by_esrd = _group(cells, lambda r: int(r["esrd"]))

    age_curve = [
        {"band": b,
         **{s: factor(*by_band_sex[(b, s)]) for s in ("male", "female") if (b, s) in by_band_sex}}
        for b in AGE_BANDS
        if any((b, s) in by_band_sex for s in ("male", "female"))
    ]
    age_table = [
        {"band": b, "members": int(by_band[b][0]),
         "pmpm": round(_pmpm(by_band[b][1], by_band[b][0])), "factor": factor(*by_band[b])}
        for b in AGE_BANDS if b in by_band
    ]
    esrd_m, esrd_al = by_esrd.get(1, (0.0, 0.0))
    non_m, non_al = by_esrd.get(0, (0.0, 0.0))
    non_pmpm = _pmpm(non_al, non_m)
    return {
        "members": int(n),
        "experiencePmpm": round(base, 2),
        "ageCurve": age_curve,
        "ageTable": age_table,
        "sexFactors": {s: factor(*v) for s, v in by_sex.items() if s},
        "esrd": {
            "members": int(esrd_m),
            "share": round(esrd_m / n * 100, 1) if n else 0.0,
            "pmpm": round(_pmpm(esrd_al, esrd_m)),
            "nonPmpm": round(non_pmpm),
            "factor": round(_pmpm(esrd_al, esrd_m) / non_pmpm, 2) if non_pmpm else 0.0,
        },
    }


def pareto(cells: list[dict]) -> dict:
    """Cumulative spend share by cost percentile (pct 1 = costliest 1%)."""
    by_pct = _group(cells, lambda r: int(r["pct"]))
    n = sum(m for m, _ in by_pct.values())
    total = sum(al for _, al in by_pct.values()) or 1.0
    curve, cum_m, cum_al = [{"pct": 0, "members": 0.0, "spend": 0.0}], 0.0, 0.0
    for p in sorted(by_pct):
        cum_m += by_pct[p][0]
        cum_al += by_pct[p][1]
        curve.append({"pct": p, "members": round(cum_m / n * 100, 1),
                      "spend": round(cum_al / total * 100, 1)})
    at = {c["pct"]: c["spend"] for c in curve}
    marks = [{"top": p, "spend": at[p]} for p in PARETO_MARKS if p in at]
    zero = sum(float(r.get("zero_claim") or 0) for r in cells)
    return {"curve": curve, "marks": marks,
            "zeroClaimShare": round(zero / n * 100, 1) if n else 0.0}


def risk_mix(tiers: list[dict]) -> dict:
    n, total = _sum(tiers, "members"), _sum(tiers, "allowed")
    rows = [
        {"tier": TIER_LABEL[int(t["tier"])],
         "memberShare": round(float(t["members"]) / n * 100, 1),
         "costShare": round(float(t["allowed"]) / total * 100, 1),
         "avgScore": round(float(t["avg_rs"]), 2),
         "members": int(t["members"])}
        for t in sorted(tiers, key=lambda t: int(t["tier"]))
    ]
    avg = sum(float(t["avg_rs"]) * float(t["members"]) for t in tiers) / n if n else 0.0
    return {"tiers": rows, "avgScore": round(avg, 2)}


COHORT_ORDER = ["cancer", "ckd", "chf", "copd", "diabetes", "cad",
                "behavioral", "asthma", "hypertension", "none"]


def cohorts(rows: list[dict]) -> list[dict]:
    """Mutually exclusive disease cohorts with their CY2009 cost."""
    n = sum(float(r["members"]) for r in rows)
    total = sum(float(r["allowed"]) for r in rows) or 1.0
    by = {r["cohort"]: r for r in rows}
    return [
        {"id": c, "members": int(by[c]["members"]),
         "prevalence": round(float(by[c]["members"]) / n * 100, 2) if n else 0.0,
         "pmpm": round(_pmpm(float(by[c]["allowed"]), float(by[c]["members"])), 2),
         "costShare": round(float(by[c]["allowed"]) / total * 100, 1)}
        for c in COHORT_ORDER if c in by
    ]


def summarize(cells: list[dict], tiers: list[dict], cohort_rows: list[dict]) -> dict:
    return {**rating_factors(cells), "pareto": pareto(cells), "risk": risk_mix(tiers),
            "cohorts": cohorts(cohort_rows)}
