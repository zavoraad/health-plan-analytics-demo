"""Data access layer for the Health Plan Analytics demo.

Two families of queries over hls_healthcare.aaron_zavora_claims_demo:
  * Plan analytics (Overview / Utilization / Costs / Quality): aggregates over
    claim_header, claim_line and member.
  * FWA tab (Fraud, Waste & Abuse dashboard + SIU workbench): provider cost
    benchmarking from cost_percentile_reference, with drg_reference and
    member_risk_score for context.

All dashboard queries are AGGREGATES: they GROUP BY in the warehouse and return
tiny result sets; the large tables (112M+ claim rows, 78M benchmark rows) are
NEVER fetched in full. Results are cached in-memory with a TTL. The SIU
provider drill-downs are bounded per provider and capped (ROW_CAP).

Auth: on-behalf-of-user. Every query runs with the viewer's identity via a
WorkspaceClient built from the forwarded user token (see main.user_client).
Locally we fall back to the e2-demo-west CLI profile.
"""

from __future__ import annotations

import os
import threading
import time
from typing import Any, Callable

from databricks.sdk import WorkspaceClient
from databricks.sdk.service.sql import StatementParameterListItem, StatementState

# --- Configuration ---------------------------------------------------------
CATALOG = "hls_healthcare"
SCHEMA = "aaron_zavora_claims_demo"
TBL = f"{CATALOG}.{SCHEMA}"
WAREHOUSE_ID = os.getenv("DATABRICKS_WAREHOUSE_ID", "6674ed0664e1e8a3")
PROFILE = os.getenv("DATABRICKS_CONFIG_PROFILE", "e2-demo-west")

# --- Plan analytics configuration -------------------------------------------
# Analysis window: the last 6 months of "clean" claims data (runout complete).
CUR_START, CUR_END = "2009-07-01", "2009-12-31"
YEAR_START, YEAR_END = "2009-01-01", "2009-12-31"

DISPLAY_MONTHS = ["2009-07", "2009-08", "2009-09", "2009-10", "2009-11", "2009-12"]
MONTH_LABEL = {
    "2009-01": "Jan", "2009-02": "Feb", "2009-03": "Mar", "2009-04": "Apr",
    "2009-05": "May", "2009-06": "Jun", "2009-07": "Jul", "2009-08": "Aug",
    "2009-09": "Sep", "2009-10": "Oct", "2009-11": "Nov", "2009-12": "Dec",
}

CHAPTER_CASE = """
CASE
  WHEN dx LIKE 'V%' THEN 'Preventive / Screening'
  WHEN dx LIKE 'E%' THEN 'External Causes'
  WHEN TRY_CAST(substr(dx,1,3) AS INT) BETWEEN 1 AND 139 THEN 'Infectious Disease'
  WHEN TRY_CAST(substr(dx,1,3) AS INT) BETWEEN 140 AND 239 THEN 'Oncology / Neoplasms'
  WHEN TRY_CAST(substr(dx,1,3) AS INT) BETWEEN 240 AND 279 THEN 'Endocrine / Metabolic'
  WHEN TRY_CAST(substr(dx,1,3) AS INT) BETWEEN 290 AND 319 THEN 'Behavioral Health'
  WHEN TRY_CAST(substr(dx,1,3) AS INT) BETWEEN 320 AND 389 THEN 'Neurological / Sensory'
  WHEN TRY_CAST(substr(dx,1,3) AS INT) BETWEEN 390 AND 459 THEN 'Cardiovascular'
  WHEN TRY_CAST(substr(dx,1,3) AS INT) BETWEEN 460 AND 519 THEN 'Respiratory'
  WHEN TRY_CAST(substr(dx,1,3) AS INT) BETWEEN 520 AND 579 THEN 'Digestive'
  WHEN TRY_CAST(substr(dx,1,3) AS INT) BETWEEN 580 AND 629 THEN 'Genitourinary / Renal'
  WHEN TRY_CAST(substr(dx,1,3) AS INT) BETWEEN 710 AND 739 THEN 'Musculoskeletal'
  WHEN TRY_CAST(substr(dx,1,3) AS INT) BETWEEN 780 AND 799 THEN 'Symptoms / Ill-defined'
  WHEN TRY_CAST(substr(dx,1,3) AS INT) BETWEEN 800 AND 999 THEN 'Injury / Poisoning'
  ELSE 'Other'
END
"""


# Local-dev fallback client (no forwarded token outside Databricks Apps).
_local_client: WorkspaceClient | None = None
_local_lock = threading.Lock()


def local_client() -> WorkspaceClient:
    global _local_client
    if _local_client is None:
        with _local_lock:
            if _local_client is None:
                _local_client = WorkspaceClient(profile=PROFILE)
    return _local_client


def run_sql(
    w: WorkspaceClient,
    sql: str,
    params: dict[str, str] | None = None,
) -> list[dict[str, Any]]:
    """Execute an aggregate SQL statement and return rows as dicts.

    `params` are bound server-side as named markers (:name) — use it for
    anything derived from user input rather than interpolating into `sql`.
    """
    resp = w.statement_execution.execute_statement(
        warehouse_id=WAREHOUSE_ID,
        statement=sql,
        wait_timeout="50s",
        parameters=(
            [StatementParameterListItem(name=k, value=v) for k, v in params.items()]
            if params
            else None
        ),
    )
    while resp.status and resp.status.state in (
        StatementState.PENDING,
        StatementState.RUNNING,
    ):
        time.sleep(1)
        resp = w.statement_execution.get_statement(resp.statement_id)

    if not resp.status or resp.status.state != StatementState.SUCCEEDED:
        msg = (resp.status.error.message if resp.status and resp.status.error else "unknown")
        raise RuntimeError(f"SQL failed: {msg}")

    cols = [c.name for c in resp.manifest.schema.columns]
    data = (resp.result.data_array or []) if resp.result else []
    return [dict(zip(cols, row)) for row in data]


# --- Tiny TTL cache ---------------------------------------------------------
_cache: dict[str, tuple[float, Any]] = {}
_cache_lock = threading.Lock()
CACHE_TTL = int(os.getenv("CACHE_TTL_SECONDS", "3600"))


def cached(key: str, producer: Callable[[], Any]) -> Any:
    now = time.time()
    with _cache_lock:
        hit = _cache.get(key)
        if hit and now - hit[0] < CACHE_TTL:
            return hit[1]
    value = producer()
    with _cache_lock:
        _cache[key] = (now, value)
    return value


# --- Plan analytics: aggregate queries (each takes the viewer's WorkspaceClient)
# The covered population is everyone in `member` PLUS anyone with a claim,
# even with no demographic record (~145K IDs). Those people count as lives
# and their claims are kept; they land in an 'Unknown' age/sex bucket.
POPULATION = f"SELECT DESYNPUF_ID FROM {TBL}.member UNION SELECT DESYNPUF_ID FROM {TBL}.claim_header"


def q_members(w):
    return int(run_sql(w, f"SELECT COUNT(*) AS n FROM ({POPULATION})")[0]["n"])


def q_monthly_by_src(w):
    return run_sql(w, f"""
        SELECT date_format(srv_strt_dt,'yyyy-MM') AS month, clm_src,
               COUNT(*) AS claims, ROUND(SUM(clm_allowed_amt)) AS allowed
        FROM {TBL}.claim_header
        WHERE srv_strt_dt BETWEEN DATE'{YEAR_START}' AND DATE'{YEAR_END}'
        GROUP BY 1, 2
    """)


def q_cost_drivers(w):
    return run_sql(w, f"""
        SELECT {CHAPTER_CASE} AS category,
               ROUND(SUM(amt)) AS allowed, COUNT(*) AS claims
        FROM (
            SELECT ICD9_DGNS_CDS[0] AS dx, clm_allowed_amt AS amt
            FROM {TBL}.claim_header
            WHERE srv_strt_dt BETWEEN DATE'{CUR_START}' AND DATE'{CUR_END}'
              AND size(ICD9_DGNS_CDS) > 0
        )
        GROUP BY category ORDER BY allowed DESC LIMIT 8
    """)


def q_denial_reasons(w):
    return run_sql(w, f"""
        SELECT COALESCE(NULLIF(denial_reason,''),'Other') AS reason, COUNT(*) AS n
        FROM {TBL}.claim_line
        WHERE paid_status = 'DENIED'
        GROUP BY 1 ORDER BY n DESC LIMIT 6
    """)


def q_denial_overall(w):
    rows = run_sql(w, f"SELECT paid_status, COUNT(*) AS n FROM {TBL}.claim_line GROUP BY paid_status")
    by = {r["paid_status"]: int(r["n"]) for r in rows}
    denied, paid = by.get("DENIED", 0), by.get("PAID", 0)
    total = denied + paid
    return {"denied": denied, "paid": paid, "rate": (denied / total * 100) if total else 0}


def q_denial_monthly(w):
    return run_sql(w, f"""
        SELECT date_format(h.srv_strt_dt,'yyyy-MM') AS month,
               SUM(CASE WHEN l.paid_status='DENIED' THEN 1 ELSE 0 END) AS denied,
               COUNT(*) AS total
        FROM {TBL}.claim_line l
        JOIN {TBL}.claim_header h ON l.clm_id = h.CLM_ID
        WHERE h.srv_strt_dt BETWEEN DATE'{YEAR_START}' AND DATE'{YEAR_END}'
        GROUP BY 1
    """)


def q_readmit_monthly(w):
    return run_sql(w, f"""
        WITH inp AS (
            SELECT DESYNPUF_ID, srv_strt_dt AS adm,
                   LAG(srv_end_dt) OVER (PARTITION BY DESYNPUF_ID ORDER BY srv_strt_dt) AS prev_dis
            FROM {TBL}.claim_header
            WHERE clm_src='INP' AND srv_strt_dt BETWEEN DATE'{YEAR_START}' AND DATE'{YEAR_END}'
        )
        SELECT date_format(adm,'yyyy-MM') AS month,
               COUNT(*) AS admissions,
               SUM(CASE WHEN prev_dis IS NOT NULL AND datediff(adm, prev_dis) BETWEEN 0 AND 30
                        THEN 1 ELSE 0 END) AS readmits
        FROM inp GROUP BY 1
    """)


def q_alos_monthly(w):
    return run_sql(w, f"""
        SELECT date_format(srv_strt_dt,'yyyy-MM') AS month,
               ROUND(AVG(CAST(bed_days AS DOUBLE)), 1) AS alos
        FROM {TBL}.claim_header
        WHERE clm_src='INP'
          AND srv_strt_dt BETWEEN DATE'{YEAR_START}' AND DATE'{YEAR_END}'
          AND bed_days RLIKE '^[0-9]+$'
        GROUP BY 1
    """)


AGE_BAND_CASE = """
CASE WHEN age IS NULL THEN 'Unknown'
     WHEN age < 65 THEN '<65'
     WHEN age < 70 THEN '65-69'
     WHEN age < 75 THEN '70-74'
     WHEN age < 80 THEN '75-79'
     WHEN age < 85 THEN '80-84'
     ELSE '85+' END
"""


def q_underwriting_cells(w):
    """One scan feeding the whole Underwriting view.

    Per-member 2009 allowed $ over the full population (no claims = $0; no
    demographic record = Unknown age/sex), ranked into
    cost percentiles, then collapsed to (age_band, sex, esrd, pct) cells —
    ~2.4K rows. Python rolls these up into rating factors and the Pareto curve.
    """
    return run_sql(w, f"""
        WITH spend AS (
            SELECT DESYNPUF_ID, SUM(clm_allowed_amt) AS amt
            FROM {TBL}.claim_header
            WHERE srv_strt_dt BETWEEN DATE'{YEAR_START}' AND DATE'{YEAR_END}'
            GROUP BY 1
        ),
        m AS (
            SELECT 2009 - TRY_CAST(substr(m.birth_dt, 1, 4) AS INT) AS age,
                   COALESCE(m.sex_ident_cd, 'U') AS sex,
                   CASE WHEN m.ESRD_IND = 'Y' THEN 1 ELSE 0 END AS esrd,
                   COALESCE(s.amt, 0) AS amt
            FROM ({POPULATION}) p
            LEFT JOIN {TBL}.member m USING (DESYNPUF_ID)
            LEFT JOIN spend s USING (DESYNPUF_ID)
        ),
        r AS (SELECT *, NTILE(100) OVER (ORDER BY amt DESC) AS pct FROM m)
        SELECT {AGE_BAND_CASE} AS age_band, sex, esrd, pct,
               COUNT(*) AS members, ROUND(SUM(amt)) AS allowed,
               SUM(CASE WHEN amt = 0 THEN 1 ELSE 0 END) AS zero_claim
        FROM r GROUP BY ALL
    """)


def q_risk_tiers(w):
    """Members and lifetime allowed $ by risk-score band.

    risk_score in this catalog = member total allowed ÷ population median
    allowed ($7,750) — a retrospective relative-cost index, not HCC/RAF.
    """
    return run_sql(w, f"""
        SELECT CASE WHEN risk_score < 0.5 THEN 1 WHEN risk_score < 1 THEN 2
                    WHEN risk_score < 2 THEN 3 WHEN risk_score < 5 THEN 4
                    WHEN risk_score < 10 THEN 5 ELSE 6 END AS tier,
               COUNT(*) AS members, ROUND(SUM(total_allowed_amt)) AS allowed,
               AVG(risk_score) AS avg_rs
        FROM {TBL}.member_risk_score GROUP BY 1 ORDER BY 1
    """)


# Chronic-condition cohorts for care management. A member qualifies with >= 2
# CY2009 claims carrying the condition as PRIMARY dx (HEDIS-style), then is
# assigned to ONE cohort by acuity hierarchy (first match wins), so cohort
# savings never double count. Order matters.
COHORT_RULES = [
    ("cancer", "TRY_CAST(substr(dx,1,3) AS INT) BETWEEN 140 AND 208"),
    ("ckd", "dx LIKE '585%'"),
    ("chf", "dx LIKE '428%'"),
    ("copd", "substr(dx,1,3) IN ('491','492','496')"),
    ("diabetes", "dx LIKE '250%'"),
    ("cad", "substr(dx,1,3) IN ('410','411','412','413','414')"),
    ("behavioral", "substr(dx,1,3) IN ('296','300','309','311')"),
    ("asthma", "dx LIKE '493%'"),
    ("hypertension", "substr(dx,1,3) IN ('401','402','403','404','405')"),
]


def q_disease_cohorts(w):
    counts = ",\n               ".join(f"COUNT_IF({cond}) AS {name}" for name, cond in COHORT_RULES)
    case = " ".join(f"WHEN {name} >= 2 THEN '{name}'" for name, _ in COHORT_RULES)
    return run_sql(w, f"""
        WITH c AS (
            SELECT h.DESYNPUF_ID, h.clm_allowed_amt AS amt, h.ICD9_DGNS_CDS[0] AS dx
            FROM {TBL}.claim_header h
            WHERE h.srv_strt_dt BETWEEN DATE'{YEAR_START}' AND DATE'{YEAR_END}'
        ),
        f AS (
            SELECT DESYNPUF_ID, SUM(amt) AS amt,
               {counts}
            FROM c GROUP BY 1
        ),
        m AS (
            SELECT p.DESYNPUF_ID, f.* EXCEPT (DESYNPUF_ID)
            FROM ({POPULATION}) p LEFT JOIN f USING (DESYNPUF_ID)
        )
        SELECT CASE {case} ELSE 'none' END AS cohort,
               COUNT(*) AS members, ROUND(SUM(COALESCE(amt, 0))) AS allowed
        FROM m GROUP BY 1
    """)


# --- Employer group (the whole book as one self-insured employer) ----------
# Full population (incl. claimants without a demographic record), matching
# the Underwriting view and the shared member count.
SPECIFIC_DEDUCTIBLES = (25_000, 50_000, 75_000, 100_000, 125_000, 150_000)


def q_employer_stoploss(w):
    """Specific stop-loss exposure at each deductible, from CY2009 member claims."""
    deds = ",".join(str(d) for d in SPECIFIC_DEDUCTIBLES)
    return run_sql(w, f"""
        WITH s AS (
            SELECT h.DESYNPUF_ID, SUM(h.clm_allowed_amt) AS amt
            FROM {TBL}.claim_header h
            WHERE h.srv_strt_dt BETWEEN DATE'{YEAR_START}' AND DATE'{YEAR_END}'
            GROUP BY 1
        ),
        d AS (SELECT explode(array({deds})) AS ded)
        SELECT ded, COUNT_IF(amt > ded) AS claimants,
               ROUND(SUM(GREATEST(amt - ded, 0))) AS excess,
               ROUND(SUM(amt)) AS total, MAX(amt) AS max_claim
        FROM s CROSS JOIN d GROUP BY ded ORDER BY ded
    """)


def q_employer_monthly(w):
    """CY2009 monthly claims, full population (aggregate stop-loss volatility)."""
    return run_sql(w, f"""
        SELECT date_format(h.srv_strt_dt, 'yyyy-MM') AS month,
               ROUND(SUM(h.clm_allowed_amt)) AS claims
        FROM {TBL}.claim_header h
        WHERE h.srv_strt_dt BETWEEN DATE'{YEAR_START}' AND DATE'{YEAR_END}'
        GROUP BY 1 ORDER BY 1
    """)


def q_steerage(w):
    """Spend above national median at high-cost providers (avg > national p75).

    This is the pool care navigation can steer to median-cost providers.
    """
    return run_sql(w, f"""
        SELECT code_type, ROUND(SUM(provider_total_cost)) AS total,
               ROUND(SUM(CASE WHEN provider_avg_cost > national_percentile_75
                              THEN (provider_avg_cost - national_median_cost) * provider_claim_count
                              ELSE 0 END)) AS steerable
        FROM {TBL}.cost_percentile_reference GROUP BY 1
    """)


# --- Plan analytics: cached accessors (shared cache; aggregates are identical per viewer)
def members(w): return cached("members", lambda: q_members(w))
def monthly_by_src(w): return cached("monthly_by_src", lambda: q_monthly_by_src(w))
def cost_drivers(w): return cached("cost_drivers", lambda: q_cost_drivers(w))
def denial_reasons(w): return cached("denial_reasons", lambda: q_denial_reasons(w))
def denial_overall(w): return cached("denial_overall", lambda: q_denial_overall(w))
def denial_monthly(w): return cached("denial_monthly", lambda: q_denial_monthly(w))
def readmit_monthly(w): return cached("readmit_monthly", lambda: q_readmit_monthly(w))
def alos_monthly(w): return cached("alos_monthly", lambda: q_alos_monthly(w))
def underwriting_cells(w): return cached("underwriting_cells", lambda: q_underwriting_cells(w))
def risk_tiers(w): return cached("risk_tiers", lambda: q_risk_tiers(w))
def employer_stoploss(w): return cached("employer_stoploss", lambda: q_employer_stoploss(w))
def employer_monthly(w): return cached("employer_monthly", lambda: q_employer_monthly(w))
def steerage(w): return cached("steerage", lambda: q_steerage(w))
def disease_cohorts(w): return cached("disease_cohorts", lambda: q_disease_cohorts(w))


# --- FWA tab: provider cost benchmarking ------------------------------------
# cost_percentile_reference is one row per (provider, code_type, code) with the
# provider's own cost stats alongside national benchmarks. 78M rows overall, but
# bounded per provider (avg ~87, max ~5.6k), so fetching a single provider's
# full set is cheap. code_type is 'DRG' or 'PROCEDURE'.
REF = f"{TBL}.cost_percentile_reference"

# drg_reference maps drg_cd -> drg_description (644 codes, all 3-char zero-padded,
# matching REF.code exactly — no normalisation needed). It covers 633 of the 740
# DRG codes actually billed; the rest are retired/invalid MS-DRGs (000, 002, …)
# carrying ~12% of DRG claim volume. Those are LEFT JOINed and surfaced without a
# description rather than dropped, so totals still reconcile.
DRG_REF = f"{TBL}.drg_reference"

# member_risk_score: member_id -> risk_score, where risk_score is that member's
# total allowed amount / the population median (so 1.0 == median member, 2.0 ==
# twice the median). 1.98M members, no nulls.
#
# Linking a provider to its members needs claim_line.servicing_prvdr -> clm_id ->
# claim_header.DESYNPUF_ID. Note servicing_prvdr — NOT claim_header's *_PHYSN_NPI
# columns. cost_percentile_reference is built from servicing_prvdr, and only that
# key reproduces provider_claim_count (verified: 810 lines for 4979320487, which
# matches the reference table, vs 4 via AT_PHYSN_NPI).
RISK = f"{TBL}.member_risk_score"
HDR = f"{TBL}.claim_header"
LINE = f"{TBL}.claim_line"


# Tiers are cut on the observed distribution of provider peer ratio — the
# claim-weighted ratio of a provider's own avg cost to the national avg for the
# same codes. For procedures: p50=1.11, p75=1.23, p95=1.54. Cutting at 1.55 /
# 1.23 makes "High" the genuine top ~5% rather than a round guess, and keeps the
# tier consistent with the metric the outlier worklist ranks on.
TIER_HIGH, TIER_MED = 1.55, 1.23
MIN_CODES = 10  # ignore providers with too few codes to rank meaningfully


def q_fwa_totals(w, code_type: str):
    return run_sql(w, f"""
        SELECT COUNT(DISTINCT provider) AS providers,
               COUNT(*)                 AS code_rows,
               SUM(provider_claim_count) AS claims,
               SUM(provider_total_cost)  AS cost,
               SUM(CASE WHEN provider_avg_cost > national_percentile_75
                        THEN 1 ELSE 0 END) AS above_p75,
               SUM(CASE WHEN provider_avg_cost > national_avg_cost
                        THEN (provider_avg_cost - national_avg_cost) * provider_claim_count
                        ELSE 0 END) AS excess_cost
        FROM {REF}
        WHERE code_type = :code_type
    """, {"code_type": code_type})


def q_fwa_tiers(w, code_type: str):
    return run_sql(w, f"""
        WITH p AS (
            SELECT provider,
                   SUM(provider_avg_cost * provider_claim_count)
                     / SUM(provider_claim_count) AS p_avg,
                   SUM(national_avg_cost * provider_claim_count)
                     / SUM(provider_claim_count) AS n_avg,
                   SUM(provider_total_cost) AS cost
            FROM {REF}
            WHERE code_type = :code_type
            GROUP BY provider
            HAVING COUNT(*) >= {MIN_CODES}
               AND SUM(provider_claim_count) > 0
        )
        SELECT CASE WHEN p_avg / NULLIF(n_avg, 0) >= {TIER_HIGH} THEN 'High'
                    WHEN p_avg / NULLIF(n_avg, 0) >= {TIER_MED}  THEN 'Medium'
                    ELSE 'Low' END AS tier,
               COUNT(*) AS providers, SUM(cost) AS cost
        FROM p GROUP BY 1
    """, {"code_type": code_type})


def q_fwa_top_codes(w, code_type: str, limit: int = 8):
    """Codes with the most excess spend vs. the national average."""
    return run_sql(w, f"""
        WITH agg AS (
            SELECT code,
                   COUNT(DISTINCT provider) AS providers,
                   SUM(provider_claim_count) AS claims,
                   SUM((provider_avg_cost - national_avg_cost) * provider_claim_count)
                     AS excess
            FROM {REF}
            WHERE code_type = :code_type AND provider_avg_cost > national_avg_cost
            GROUP BY code ORDER BY excess DESC LIMIT {int(limit)}
        )
        SELECT a.code, a.providers, a.claims, a.excess, d.drg_description
        FROM agg a LEFT JOIN {DRG_REF} d ON a.code = d.drg_cd
        ORDER BY a.excess DESC
    """, {"code_type": code_type})


def q_fwa_outliers(w, code_type: str, min_claims: int = 50, limit: int = 25):
    """Highest peer-ratio providers — the Provider Analysis worklist."""
    return run_sql(w, f"""
        WITH p AS (
            SELECT provider,
                   COUNT(*) AS codes,
                   SUM(provider_claim_count) AS claims,
                   SUM(provider_total_cost)  AS cost,
                   SUM(CASE WHEN provider_avg_cost > national_percentile_75
                            THEN 1 ELSE 0 END) AS hot,
                   SUM(provider_avg_cost  * provider_claim_count)
                     / SUM(provider_claim_count) AS p_avg,
                   SUM(national_avg_cost  * provider_claim_count)
                     / SUM(provider_claim_count) AS n_avg
            FROM {REF}
            WHERE code_type = :code_type
            GROUP BY provider
            HAVING SUM(provider_claim_count) >= {int(min_claims)}
               AND COUNT(*) >= {MIN_CODES}
        )
        SELECT provider, codes, claims, cost, hot, p_avg, n_avg,
               p_avg / NULLIF(n_avg, 0) AS peer_ratio
        FROM p
        ORDER BY peer_ratio DESC
        LIMIT {int(limit)}
    """, {"code_type": code_type})


def q_provider_search(w, term: str, code_type: str, limit: int = 20):
    """Providers whose id starts with `term`, ranked by claim volume."""
    return run_sql(w, f"""
        SELECT provider,
               SUM(provider_claim_count) AS claims,
               SUM(provider_total_cost)  AS total_cost,
               COUNT(*)                  AS codes
        FROM {REF}
        WHERE code_type = :code_type AND provider LIKE :pattern
        GROUP BY provider
        ORDER BY claims DESC
        LIMIT {int(limit)}
    """, {"code_type": code_type, "pattern": f"{term}%"})


def q_provider_detail(w, provider: str, code_type: str):
    """All rows for one provider — every code they billed, with benchmarks.

    LEFT JOINs the DRG description so retired codes without one still appear.
    """
    return run_sql(w, f"""
        SELECT r.code, r.provider_claim_count, r.provider_avg_cost,
               r.provider_total_cost, r.national_claim_count, r.national_avg_cost,
               r.national_median_cost, r.national_percentile_25,
               r.national_percentile_75, d.drg_description
        FROM {REF} r
        LEFT JOIN {DRG_REF} d ON r.code = d.drg_cd
        WHERE r.provider = :provider AND r.code_type = :code_type
        ORDER BY r.provider_total_cost DESC
    """, {"provider": provider, "code_type": code_type})


def q_provider_members(w, provider: str):
    """Risk profile of the members a provider served.

    Aggregate-only: returns one summary row plus a small histogram, never the
    member list. Population median risk_score is 1.0 by construction, so
    avg_risk > 1 means this provider's panel is sicker than the median member —
    which is the context needed before calling a cost variance an outlier.
    """
    return run_sql(w, f"""
        WITH pm AS (
            SELECT DISTINCT h.DESYNPUF_ID AS member_id
            FROM {LINE} l
            JOIN {HDR} h ON l.clm_id = h.CLM_ID
            WHERE l.servicing_prvdr = :provider
        )
        SELECT COUNT(*)                        AS members,
               COUNT(m.member_id)              AS scored,
               AVG(m.risk_score)               AS avg_risk,
               PERCENTILE(m.risk_score, 0.5)   AS median_risk,
               MIN(m.risk_score)               AS min_risk,
               MAX(m.risk_score)               AS max_risk,
               SUM(CASE WHEN m.risk_score >= 2 THEN 1 ELSE 0 END) AS high_risk,
               SUM(CASE WHEN m.risk_score <  0.5 THEN 1 ELSE 0 END) AS low_risk
        FROM pm LEFT JOIN {RISK} m ON pm.member_id = m.member_id
    """, {"provider": provider})


MEMBER = f"{TBL}.member"

SRC_LABEL = {"INP": "Inpatient", "OUTP": "Outpatient", "CAR": "Professional"}

# Claims per provider are long-tailed (avg 122, p99 862, max 583,990), so the
# claim and member lists are capped rather than unbounded like the code list.
ROW_CAP = 500


def q_provider_claims(w, provider: str, limit: int = ROW_CAP):
    """One row per claim for a provider, highest allowed amount first."""
    return run_sql(w, f"""
        SELECT l.clm_id, h.DESYNPUF_ID AS member_id, h.clm_src, h.srv_strt_dt,
               COUNT(*) AS lines_,
               SUM(l.line_alowd_amt) AS allowed,
               SUM(CASE WHEN l.paid_status = 'DENIED' THEN 1 ELSE 0 END) AS denied_lines,
               MAX(h.CLM_DRG_CD) AS drg_cd
        FROM {LINE} l
        JOIN {HDR} h ON l.clm_id = h.CLM_ID
        WHERE l.servicing_prvdr = :provider
        GROUP BY 1, 2, 3, 4
        ORDER BY allowed DESC
        LIMIT {int(limit)}
    """, {"provider": provider})


def q_provider_claims_total(w, provider: str):
    """Total claim count, so the UI can say when the list is truncated."""
    return run_sql(w, f"""
        SELECT COUNT(DISTINCT clm_id) AS claims,
               SUM(line_alowd_amt)    AS allowed
        FROM {LINE} WHERE servicing_prvdr = :provider
    """, {"provider": provider})


def q_provider_member_list(w, provider: str, limit: int = ROW_CAP):
    """A provider's members with demographics and risk score, sickest first.

    LEFT JOINs both member and member_risk_score — some members served appear in
    claims but not in the demographic table, and are shown with blanks rather
    than dropped.
    """
    return run_sql(w, f"""
        WITH pm AS (
            SELECT h.DESYNPUF_ID AS member_id,
                   COUNT(DISTINCT l.clm_id) AS claims,
                   SUM(l.line_alowd_amt)    AS allowed
            FROM {LINE} l
            JOIN {HDR} h ON l.clm_id = h.CLM_ID
            WHERE l.servicing_prvdr = :provider
            GROUP BY 1
        )
        SELECT pm.member_id, pm.claims, pm.allowed,
               mb.sex_ident_cd, mb.race_cd, mb.state_cd, mb.birth_dt,
               mb.death_dt, mb.ESRD_IND,
               r.risk_score, r.total_allowed_amt
        FROM pm
        LEFT JOIN {MEMBER} mb ON pm.member_id = mb.DESYNPUF_ID
        LEFT JOIN {RISK}   r  ON pm.member_id = r.member_id
        ORDER BY r.risk_score DESC NULLS LAST
        LIMIT {int(limit)}
    """, {"provider": provider})


# --- FWA tab: cached accessors (shared cache; aggregates are identical per viewer)
def fwa_totals(w, code_type):
    return cached(f"totals:{code_type}", lambda: q_fwa_totals(w, code_type))


def fwa_tiers(w, code_type):
    return cached(f"tiers:{code_type}", lambda: q_fwa_tiers(w, code_type))


def fwa_top_codes(w, code_type):
    return cached(f"topcodes:{code_type}", lambda: q_fwa_top_codes(w, code_type))


def fwa_outliers(w, code_type):
    return cached(f"outliers:{code_type}", lambda: q_fwa_outliers(w, code_type))


def provider_search(w, term, code_type):
    return cached(f"psearch:{code_type}:{term}", lambda: q_provider_search(w, term, code_type))


def provider_detail(w, provider, code_type):
    return cached(f"pdetail:{code_type}:{provider}", lambda: q_provider_detail(w, provider, code_type))


def provider_members(w, provider):
    return cached(f"pmembers:{provider}", lambda: q_provider_members(w, provider))


def provider_claims(w, provider):
    return cached(f"pclaims:{provider}", lambda: q_provider_claims(w, provider))


def provider_claims_total(w, provider):
    return cached(f"pclaimstot:{provider}", lambda: q_provider_claims_total(w, provider))


def provider_member_list(w, provider):
    return cached(f"pmemlist:{provider}", lambda: q_provider_member_list(w, provider))
