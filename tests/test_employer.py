"""Unit tests for backend/employer.py (pure roll-ups, no warehouse).

Run: PYTHONPATH=backend python -m pytest tests
"""

import employer as e

TOTAL = 1_200_000.0
TIERS = [  # deliberately unsorted
    {"ded": 50_000, "claimants": 3, "excess": 20_000, "total": TOTAL, "max_claim": 90_000},
    {"ded": 25_000, "claimants": 10, "excess": 120_000, "total": TOTAL, "max_claim": 90_000},
    {"ded": 75_000, "claimants": 1, "excess": 6_000, "total": TOTAL, "max_claim": 90_000},
]


def test_stop_loss_sorts_tiers_and_recommends_lowest_within_retention_target():
    sl = e.stop_loss(TIERS, lives=100)
    assert [t["deductible"] for t in sl["tiers"]] == [25_000, 50_000, 75_000]
    assert sl["tiers"][0]["excessPct"] == 10.0            # 120K / 1.2M
    assert sl["tiers"][1]["excessPmpm"] == round(20_000 / 100 / 12, 2)
    # 25K → 10% and 50K → 1.67% are above 1%; 75K → 0.5% is the first within
    assert sl["recommendedDeductible"] == 75_000


def test_stop_loss_falls_back_to_highest_deductible():
    heavy = [dict(t, excess=TOTAL * 0.05) for t in TIERS]
    assert e.stop_loss(heavy, lives=100)["recommendedDeductible"] == 75_000


def test_volatility_flat_months_have_zero_cv():
    months = [{"month": f"2009-{m:02d}", "claims": 100.0} for m in range(1, 13)]
    v = e.volatility(months)
    assert v["monthlyCv"] == 0.0 and v["annualCv"] == 0.0
    assert v["monthly"][0] == {"month": "Jan", "claims": 100.0, "pctOfAvg": 100.0}


def test_volatility_annual_cv_is_monthly_over_sqrt12():
    months = [{"month": f"2009-{m:02d}", "claims": 90.0 if m % 2 else 110.0} for m in range(1, 13)]
    v = e.volatility(months)
    assert v["monthlyCv"] == 0.1
    assert abs(v["annualCv"] - 0.1 / 12 ** 0.5) < 1e-4


def test_steerage_overall_pct_is_spend_weighted():
    rows = [{"code_type": "DRG", "total": 300.0, "steerable": 30.0},
            {"code_type": "PROCEDURE", "total": 100.0, "steerable": 50.0}]
    s = e.steerage(rows)
    assert s["pct"] == 20.0  # 80 / 400, not the 30% simple average
    assert s["byType"] == [{"type": "Inpatient (DRG)", "pct": 10.0},
                           {"type": "Outpatient & professional", "pct": 50.0}]
