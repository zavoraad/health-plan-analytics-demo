# Meridian Health Plan — Analytics Demo

A health-plan analytics dashboard (**Utilization**, **Costs**, **Quality**,
**Underwriting**, **Employer Group**, **Fraud, Waste & Abuse**)
backed by **live claims data** in `hls_healthcare.aaron_zavora_claims_demo`
(CMS DE-SynPUF Medicare claims), with an **Ask Genie** panel wired to a
Databricks Genie Space.

## Architecture

```
React (Vite + TS + Recharts)        FastAPI backend
  src/                                backend/
    App.tsx          KPI strip + views   main.py    # /api/* endpoints + Genie proxy
    views/*.tsx      6 dashboard views    db.py      # cached AGGREGATE queries
    components/*     Sidebar/Header/...    genie.py   # Genie Space client
                                          underwriting.py # pure rating roll-ups
                                          employer.py     # self-insured roll-ups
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

## Underwriting view

Experience-rated pricing built from the claims data:

- **Rate Build:** experience claims PMPM × `(1 + trend)^(months/12)` ÷ target
  loss ratio = required premium PMPM. Defaults: 6% trend, 24 months (CY2009
  experience midpoint → CY2011 rating-year midpoint), 85% loss ratio (the MA
  minimum MLR).
- **Age Rating Table:** indicated premium per age band (required premium ×
  age factor), plus an ESRD row.
- **Age/Sex Rating Curve**, **Risk Tier Mix**, and **Cost Concentration**
  (Pareto of CY2009 spend, plus the share of members with no claims).
- **Care Management by Disease Cohort:** 9 chronic cohorts + no-chronic,
  from claims (>= 2 CY2009 claims with the condition as primary dx; each
  member assigned to one cohort by acuity so savings never double count).
  Per-program engagement %, cost per engaged member per month and cost
  reduction % are editable; investment, savings and ROI roll up, and the
  net PMPM flows into the Rate Build.
- **Commercial Plan Offerings:** HMO, EPO, POS, PPO and HDHP/HSA priced
  from the projected claims: allowed × utilization factor × unit-cost
  factor × actuarial value ÷ target loss ratio, with the member
  cost share shown. Factors are editable assumptions relative to a PPO.

Data comes from cached aggregate scans (`db.underwriting_cells`, ~2.4K
rows; `db.disease_cohorts`, 10 rows) and the small `member_risk_score`
roll-up. The math lives in
`backend/underwriting.py` as pure functions:

```bash
PYTHONPATH=backend .venv/bin/python -m pytest tests
```

## Employer Group view (self-insured proposal)

The plan's pitch to a self-insured employer, treating the whole book
(2.29M covered lives, including ~145K claimants with no demographic record) as **one employer**. Each offering can be toggled
and configured, gets a data-driven **Recommended / Not recommended**
badge, and rolls into a live total plan cost PMPM:

| Offering | Real data behind it | Assumptions (sliders) |
|---|---|---|
| ASO | claims volume | admin fee |
| Provider network access | allowed $ (already at network rates) | discount off billed, access fee |
| Specific stop-loss | per-member CY2009 claims → claimants and expected recoveries at $25K–$150K; recommends the lowest deductible with recoveries <= 1% of claims | premium load |
| Aggregate stop-loss | monthly claims volatility → chance of hitting the corridor | corridor, premium |
| PBM | (no pharmacy claims in source) | Rx PMPM, savings %, fee |
| Care navigation & virtual care | `cost_percentile_reference`: excess cost at providers above national p75 vs median (27.8% of spend) | capture %, fee |
| Analytics & cost tools | — | platform fee |

Math: `backend/employer.py` (data roll-ups) and
`src/lib/employerProducts.ts` (pricing + recommendations), both pure.

## Fraud, Waste & Abuse tab

One top-level tab with two sub-pages (`src/views/Fwa.tsx`):

- **FWA Dashboard** (`FwaDashboard.tsx`, `GET /api/dashboard?rate=`): plan-wide
  cost outliers. Every figure comes from `cost_percentile_reference`. An
  "outlier" is a provider whose own average cost for a code exceeds the national
  benchmark for that code; it is a screening signal, not a modelled fraud score.
  Risk tiers cut the claim-weighted peer ratio at 1.55 (High, about the top 5%)
  and 1.23 (Medium).
- **SIU Workbench** (`FwaSiu.tsx`, `GET /api/siu/*`): drill into one provider's
  codes, claims, member panel and risk mix, with a deterministic analysis
  summary, a draft peer-variance letter, and provider-scoped Genie chat.
  "Investigate" on the dashboard opens the workbench with that provider loaded.

The benchmark basis (DRG vs. procedure rate) is shared across both sub-pages.
The FWA tab is desktop-only; `/mobile` shows the analytics views.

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
| **MLR (Overview)** | ➕ Interactive card: `(Premium − Costs) ÷ Premium × 100`, with premium set by a $400–$800 slider (assumption — no premium in source); Costs is the real medical PMPM |
| Underwriting — rate build | ✅ Real experience PMPM (CY2009 allowed ÷ all members ÷ 12); trend, projection period and target loss ratio are slider assumptions |
| Underwriting — age/sex & ESRD factors | ✅ Real — CY2009 PMPM by age band (from `member.birth_dt`), sex, `ESRD_IND`, relative to plan average |
| Underwriting — risk tiers | ✅ Real — `member_risk_score` bands. Note `risk_score` = member allowed ÷ population median ($7,750): a retrospective cost index, **not** HCC/RAF |
| Underwriting — cost concentration | ✅ Real — cumulative CY2009 spend by member cost percentile |
| **HEDIS / CMS Star** | ↪️ Quality view uses **claims-integrity** metrics (denials, readmissions, ALOS) — no HEDIS/Star tables in source |

> To restore a true **MLR** or **HEDIS/Star** view, point me at a premium/
> enrollment or quality-measure table and I'll join it.

## Deployed Databricks App

Live in `e2-demo-field-eng`:
- **health-plan-analytics-v2** (all tabs, including Underwriting and FWA):
  https://health-plan-analytics-v2-1444828305810485.aws.databricksapps.com
- **health-plan-analytics-demo** (original analytics views):
  https://health-plan-analytics-demo-1444828305810485.aws.databricksapps.com

Queries run on the `genie-hls-claims-shared-DO-NOT-DELETE` warehouse
(`6674ed0664e1e8a3`), the same one the Genie space uses.

### Auth — on-behalf-of-user
The app runs every query with the **viewer's own identity** via the forwarded
`x-forwarded-access-token` header (`backend/main.py:user_client`). No service
principal grants are needed — viewers only see data they can already access.
Locally the backend falls back to the `e2-demo-west` CLI profile.

User-auth scopes enabled on the app: `sql`, `dashboards.genie`.

### Deploy / redeploy
The frontend must be built and shipped alongside the backend (the Apps runtime
runs only Python, not `npm`). `dist/` is gitignored, so deploy from a clean
staged directory rather than the repo root:

```bash
npm run build                         # -> ./dist
STAGE=/tmp/hp-app-deploy              # clean dir: backend/ dist/ app.yaml requirements.txt
rm -rf "$STAGE" && mkdir -p "$STAGE"
cp -R backend dist "$STAGE"/ && cp app.yaml requirements.txt "$STAGE"/

WS=/Workspace/Users/<you>/apps/health-plan-analytics-demo
databricks sync "$STAGE" "$WS" --profile e2-demo-west --full
databricks apps deploy health-plan-analytics-demo --source-code-path "$WS" --profile e2-demo-west
```

To grant other users access: `databricks apps set-permissions` (CAN_USE).
