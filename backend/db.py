"""Data access layer for the FWA (Fraud, Waste & Abuse) detection app.

Everything reads hls_healthcare.aaron_zavora_claims_demo.cost_percentile_reference
— one row per (provider, code_type, code) holding the provider's own cost stats
next to national benchmarks.

All dashboard queries are AGGREGATES — they GROUP BY in the warehouse and return
tiny result sets; the 78M-row table is NEVER fetched in full. Results are cached
in-memory with a TTL so the dashboard renders instantly. The one non-aggregate
query is a single provider's full row set, which is bounded (avg ~87 rows).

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
WAREHOUSE_ID = os.getenv("DATABRICKS_WAREHOUSE_ID", "9d8a677b3c55b8a7")
PROFILE = os.getenv("DATABRICKS_CONFIG_PROFILE", "e2-demo-west")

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


# --- SIU: provider cost benchmarking --------------------------------------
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


# --- Cached accessors (cache is shared; aggregates are identical per viewer) ---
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
