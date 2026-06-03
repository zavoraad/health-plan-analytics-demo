# Meridian Health Plan — Analytics Demo

A health-plan analytics dashboard (**Utilization**, **Costs**, **Quality**)
backed by **live claims data** in `hls_healthcare.aaron_zavora_claims_demo`
(CMS DE-SynPUF Medicare claims), with an **Ask Genie** panel wired to a
Databricks Genie Space.

## Architecture

```
React (Vite + TS + Recharts)        FastAPI backend
  src/                                backend/
    App.tsx          KPI strip + views   main.py    # /api/* endpoints + Genie proxy
    views/*.tsx      4 dashboard views    db.py      # cached AGGREGATE queries
    components/*     Sidebar/Header/...    genie.py   # Genie Space client
    lib/api.ts       typed API client
    lib/useApi.ts    fetch hook
        │  /api proxy (vite.config.ts → :8800)  │
        └────────────────────────────────────────┘
                         ▼
       Databricks SQL Warehouse (Statement Execution API)
       + Genie Space  01f117dad52a14098f4f6b2153480c07
```

### Data strategy — aggregates only
The claim tables are 112M+ rows and are **never fetched in full**. Every query
in `backend/db.py` is a `GROUP BY` aggregate that returns a tiny result set,
and results are **cached in-memory (1h TTL)** and pre-warmed on startup, so the
dashboard renders instantly without re-hitting the warehouse.

### Analysis window
The dashboard anchors on the **last 6 clean months (Jul–Dec 2009)**. Later 2010
months taper off due to synthetic claims runout, so 2009 H2 is "current" and
2009 H1 is the comparison period for KPI deltas.

## Run locally

**1. Backend** (needs the `e2-demo-west` Databricks CLI profile):
```bash
uv venv --python 3.11 .venv && uv pip install -r requirements.txt
cd backend
DATABRICKS_CONFIG_PROFILE=e2-demo-west ../.venv/bin/python -m uvicorn main:app --port 8800
```

**2. Frontend:**
```bash
npm install
npm run dev   # http://localhost:5173  (proxies /api → :8800)
```

## What's real vs. substituted

| Area | Source |
|------|--------|
| Members, PMPM, cost trends/mix | ✅ Real — `claim_header.clm_allowed_amt` by `clm_src` |
| Utilization per 1,000, top clinical categories | ✅ Real — claim counts; ICD-9 chapter of primary dx |
| Top cost drivers | ✅ Real — allowed $ by ICD-9 diagnosis chapter |
| Denial rate, denial reasons | ✅ Real — `claim_line.paid_status` / `denial_reason` |
| 30-day readmission, avg length of stay | ✅ Real — inpatient window over `srv_strt/end_dt`, `bed_days` |
| Ask Genie | ✅ Real — live Genie Space conversation API |
| **Pharmacy cost bucket** | ➖ Not in source (medical claims only) — cost mix is IP/OP/Professional |
| **MLR KPI** | ↪️ Replaced with **Claim Denial Rate** — true MLR needs premium/enrollment data not in this catalog |
| **HEDIS / CMS Star** | ↪️ Quality view uses **claims-integrity** metrics (denials, readmissions, ALOS) — no HEDIS/Star tables in source |

> To restore a true **MLR** or **HEDIS/Star** view, point me at a premium/
> enrollment or quality-measure table and I'll join it.

## Deploy as a Databricks App (later)
```bash
npm run build                 # emits ./dist (served by FastAPI in prod)
databricks apps deploy        # uses app.yaml
```
Attach the SQL warehouse and Genie Space as app resources, and the injected
service-principal credentials replace the local CLI profile automatically.
