"""Data access layer for the Health Plan demo.

All queries are AGGREGATES — they GROUP BY in the warehouse and return tiny
result sets. The large claim tables (112M+ rows) are NEVER fetched in full.
Results are cached in-memory with a TTL so the dashboard renders instantly and
the warehouse isn't re-hit on every request.
"""

from __future__ import annotations

import os
import threading
import time
from typing import Any, Callable

from databricks.sdk import WorkspaceClient
from databricks.sdk.service.sql import StatementState

# --- Configuration ---------------------------------------------------------
CATALOG = "hls_healthcare"
SCHEMA = "aaron_zavora_claims_demo"
TBL = f"{CATALOG}.{SCHEMA}"
WAREHOUSE_ID = os.getenv("DATABRICKS_WAREHOUSE_ID", "4b9b953939869799")
PROFILE = os.getenv("DATABRICKS_CONFIG_PROFILE", "e2-demo-west")

# Analysis window: the last 6 months of "clean" claims data (runout complete).
# Earlier 2010 months in this synthetic dataset taper off due to claims runout,
# so we anchor the dashboard on 2009 H2 with H1 as the comparison period.
CUR_START, CUR_END = "2009-07-01", "2009-12-31"   # current period (H2 2009)
PRIOR_START, PRIOR_END = "2009-01-01", "2009-06-30"  # comparison (H1 2009)
YEAR_START, YEAR_END = "2009-01-01", "2009-12-31"   # full year for trends/deltas

DISPLAY_MONTHS = ["2009-07", "2009-08", "2009-09", "2009-10", "2009-11", "2009-12"]
MONTH_LABEL = {
    "2009-01": "Jan", "2009-02": "Feb", "2009-03": "Mar", "2009-04": "Apr",
    "2009-05": "May", "2009-06": "Jun", "2009-07": "Jul", "2009-08": "Aug",
    "2009-09": "Sep", "2009-10": "Oct", "2009-11": "Nov", "2009-12": "Dec",
}

# clm_src -> friendly label
SRC_LABEL = {"INP": "Inpatient", "OUTP": "Outpatient", "CAR": "Professional"}

# ICD-9 chapter -> clinical category (for cost drivers / top conditions)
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

# --- Workspace client (lazy singleton) -------------------------------------
_client: WorkspaceClient | None = None
_client_lock = threading.Lock()


def client() -> WorkspaceClient:
    global _client
    if _client is None:
        with _client_lock:
            if _client is None:
                # Deployed (Databricks Apps) injects DATABRICKS_CLIENT_ID; locally
                # we use the named CLI profile.
                if os.getenv("DATABRICKS_CLIENT_ID"):
                    _client = WorkspaceClient()
                else:
                    _client = WorkspaceClient(profile=PROFILE)
    return _client


def run_sql(sql: str) -> list[dict[str, Any]]:
    """Execute an aggregate SQL statement and return rows as dicts."""
    w = client()
    resp = w.statement_execution.execute_statement(
        warehouse_id=WAREHOUSE_ID, statement=sql, wait_timeout="50s"
    )
    # Poll if the warehouse needs more than the inline wait window.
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
    data = resp.result.data_array or [] if resp.result else []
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
    value = producer()  # produce outside the lock (queries are slow)
    with _cache_lock:
        _cache[key] = (now, value)
    return value


# --- Aggregate queries ------------------------------------------------------
def q_members() -> int:
    rows = run_sql(f"SELECT COUNT(*) AS n FROM {TBL}.member")
    return int(rows[0]["n"])


def q_monthly_by_src() -> list[dict]:
    """Monthly claims + allowed $ by claim source, full year (for trends/deltas)."""
    return run_sql(
        f"""
        SELECT date_format(srv_strt_dt,'yyyy-MM') AS month, clm_src,
               COUNT(*) AS claims, ROUND(SUM(clm_allowed_amt)) AS allowed
        FROM {TBL}.claim_header
        WHERE srv_strt_dt BETWEEN DATE'{YEAR_START}' AND DATE'{YEAR_END}'
        GROUP BY 1, 2
        """
    )


def q_cost_drivers() -> list[dict]:
    """Top clinical categories by allowed $ in the current period (primary dx)."""
    return run_sql(
        f"""
        SELECT {CHAPTER_CASE} AS category,
               ROUND(SUM(amt)) AS allowed, COUNT(*) AS claims
        FROM (
            SELECT ICD9_DGNS_CDS[0] AS dx, clm_allowed_amt AS amt
            FROM {TBL}.claim_header
            WHERE srv_strt_dt BETWEEN DATE'{CUR_START}' AND DATE'{CUR_END}'
              AND size(ICD9_DGNS_CDS) > 0
        )
        GROUP BY category
        ORDER BY allowed DESC
        LIMIT 8
        """
    )


def q_denial_reasons() -> list[dict]:
    return run_sql(
        f"""
        SELECT COALESCE(NULLIF(denial_reason,''),'Other') AS reason, COUNT(*) AS n
        FROM {TBL}.claim_line
        WHERE paid_status = 'DENIED'
        GROUP BY 1
        ORDER BY n DESC
        LIMIT 6
        """
    )


def q_denial_overall() -> dict:
    rows = run_sql(
        f"SELECT paid_status, COUNT(*) AS n FROM {TBL}.claim_line GROUP BY paid_status"
    )
    by = {r["paid_status"]: int(r["n"]) for r in rows}
    denied, paid = by.get("DENIED", 0), by.get("PAID", 0)
    total = denied + paid
    return {"denied": denied, "paid": paid, "rate": (denied / total * 100) if total else 0}


def q_denial_monthly() -> list[dict]:
    """Denial rate by month — joins line->header for the service date (heavier; cached)."""
    return run_sql(
        f"""
        SELECT date_format(h.srv_strt_dt,'yyyy-MM') AS month,
               SUM(CASE WHEN l.paid_status='DENIED' THEN 1 ELSE 0 END) AS denied,
               COUNT(*) AS total
        FROM {TBL}.claim_line l
        JOIN {TBL}.claim_header h ON l.clm_id = h.CLM_ID
        WHERE h.srv_strt_dt BETWEEN DATE'{YEAR_START}' AND DATE'{YEAR_END}'
        GROUP BY 1
        """
    )


def q_readmit_monthly() -> list[dict]:
    """30-day inpatient readmissions by month (window over prior discharge)."""
    return run_sql(
        f"""
        WITH inp AS (
            SELECT DESYNPUF_ID, srv_strt_dt AS adm,
                   LAG(srv_end_dt) OVER (PARTITION BY DESYNPUF_ID ORDER BY srv_strt_dt) AS prev_dis
            FROM {TBL}.claim_header
            WHERE clm_src='INP'
              AND srv_strt_dt BETWEEN DATE'{YEAR_START}' AND DATE'{YEAR_END}'
        )
        SELECT date_format(adm,'yyyy-MM') AS month,
               COUNT(*) AS admissions,
               SUM(CASE WHEN prev_dis IS NOT NULL
                         AND datediff(adm, prev_dis) BETWEEN 0 AND 30
                        THEN 1 ELSE 0 END) AS readmits
        FROM inp
        GROUP BY 1
        """
    )


def q_alos_monthly() -> list[dict]:
    return run_sql(
        f"""
        SELECT date_format(srv_strt_dt,'yyyy-MM') AS month,
               ROUND(AVG(CAST(bed_days AS DOUBLE)), 1) AS alos
        FROM {TBL}.claim_header
        WHERE clm_src='INP'
          AND srv_strt_dt BETWEEN DATE'{YEAR_START}' AND DATE'{YEAR_END}'
          AND bed_days RLIKE '^[0-9]+$'
        GROUP BY 1
        """
    )


# --- Cached accessors -------------------------------------------------------
def members() -> int:
    return cached("members", q_members)


def monthly_by_src() -> list[dict]:
    return cached("monthly_by_src", q_monthly_by_src)


def cost_drivers() -> list[dict]:
    return cached("cost_drivers", q_cost_drivers)


def denial_reasons() -> list[dict]:
    return cached("denial_reasons", q_denial_reasons)


def denial_overall() -> dict:
    return cached("denial_overall", q_denial_overall)


def denial_monthly() -> list[dict]:
    return cached("denial_monthly", q_denial_monthly)


def readmit_monthly() -> list[dict]:
    return cached("readmit_monthly", q_readmit_monthly)


def alos_monthly() -> list[dict]:
    return cached("alos_monthly", q_alos_monthly)


def prewarm() -> None:
    """Populate the cache in the background so first page loads are instant."""
    for fn in (
        members, monthly_by_src, cost_drivers, denial_reasons,
        denial_overall, readmit_monthly, alos_monthly, denial_monthly,
    ):
        try:
            fn()
        except Exception as e:  # noqa: BLE001 - prewarm is best-effort
            print(f"[prewarm] {fn.__name__} failed: {e}")
