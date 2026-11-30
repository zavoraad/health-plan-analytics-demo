"""Unit tests for backend/underwriting.py (pure roll-ups, no warehouse).

Run: PYTHONPATH=backend python -m pytest tests
"""

import underwriting as u


def cell(band, sex, esrd, pct, members, allowed, zero=0):
    return {"age_band": band, "sex": sex, "esrd": esrd, "pct": pct,
            "members": members, "allowed": allowed, "zero_claim": zero}


# 4 members-groups, 100 members each; plan PMPM = 480,000 / 400 / 12 = $100
CELLS = [
    cell("65-69", "1", "0", 1, 100, 240_000),   # $200 PMPM
    cell("65-69", "2", "0", 2, 100, 120_000),   # $100 PMPM
    cell("85+",   "1", "1", 3, 100, 120_000),   # $100 PMPM, ESRD
    cell("85+",   "2", "0", 4, 100, 0, zero=100),
]


def test_experience_pmpm_and_factors_are_relative_to_plan_average():
    r = u.rating_factors(CELLS)
    assert r["members"] == 400
    assert r["experiencePmpm"] == 100.0
    assert {t["band"]: t["factor"] for t in r["ageTable"]} == {"65-69": 1.5, "85+": 0.5}
    assert r["ageCurve"][0] == {"band": "65-69", "male": 2.0, "female": 1.0}
    # members-weighted average of age factors is 1.0 by construction
    avg = sum(t["factor"] * t["members"] for t in r["ageTable"]) / r["members"]
    assert abs(avg - 1.0) < 1e-9


def test_esrd_factor_is_relative_to_non_esrd():
    e = u.rating_factors(CELLS)["esrd"]
    assert e["pmpm"] == 100 and e["nonPmpm"] == 100  # 360K / 300 / 12
    assert e["factor"] == 1.0 and e["share"] == 25.0


def test_pareto_is_monotone_from_origin_to_100():
    p = u.pareto(CELLS)
    spend = [c["spend"] for c in p["curve"]]
    assert p["curve"][0] == {"pct": 0, "members": 0.0, "spend": 0.0}
    assert spend == sorted(spend) and spend[-1] == 100.0
    assert p["marks"] == [{"top": 1, "spend": 50.0}]
    assert p["zeroClaimShare"] == 25.0


def test_risk_mix_shares_sum_to_100_and_order_by_tier():
    tiers = [{"tier": 6, "members": 10, "allowed": 900, "avg_rs": 12.0},
             {"tier": 1, "members": 90, "allowed": 100, "avg_rs": 0.2}]
    r = u.risk_mix(tiers)
    assert [t["tier"] for t in r["tiers"]] == ["< 0.5", "10+"]
    assert sum(t["costShare"] for t in r["tiers"]) == 100.0
    assert r["avgScore"] == round((12.0 * 10 + 0.2 * 90) / 100, 2)


def test_cohorts_follow_acuity_order_and_shares_sum_to_100():
    rows = [{"cohort": "none", "members": 80, "allowed": 96_000},
            {"cohort": "chf", "members": 20, "allowed": 144_000}]
    c = u.cohorts(rows)
    assert [r["id"] for r in c] == ["chf", "none"]
    assert c[0]["pmpm"] == 600.0 and c[1]["pmpm"] == 100.0
    assert sum(r["costShare"] for r in c) == 100.0
    assert sum(r["prevalence"] for r in c) == 100.0


def test_unknown_demographics_count_as_lives_but_stay_off_the_age_sex_curve():
    cells = CELLS + [cell("Unknown", "U", "0", 5, 100, 120_000)]
    r = u.rating_factors(cells)
    assert r["members"] == 500
    assert [t["band"] for t in r["ageTable"]][-1] == "Unknown"
    assert "Unknown" not in [c["band"] for c in r["ageCurve"]]
    assert set(r["sexFactors"]) == {"male", "female"}
