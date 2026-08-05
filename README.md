# FWA Shield — Fraud, Waste & Abuse Detection

A two-page FWA detection app for **Meridian Health Plan**, styled after the
reference FWA Shield app and backed entirely by **live data** in
`hls_healthcare.aaron_zavora_claims_demo.cost_percentile_reference`.

- **FWA Dashboard** — plan-wide cost-outlier overview
- **SIU Workbench** — drill into one provider's full benchmark row set

## Architecture

```
React (Vite + TS + Recharts)          FastAPI backend
  src/                                  backend/
    App.tsx           2-page shell        main.py  # /api/* endpoints + Genie proxy
    components/
      Shell.tsx       rail + header       db.py    # cached aggregate queries
      StatTile.tsx    KPI tile            genie.py # Genie Space client
      RiskPill.tsx    risk badge
      SegmentedToggle.tsx
      GeniePanel.tsx
    views/
      Dashboard.tsx   overview
      Siu.tsx         provider drill-down
    lib/api.ts        typed API client
    lib/format.ts     money / compact formatters
        │  /api proxy (vite.config.ts → :8800)  │
        └────────────────────────────────────────┘
                         ▼
       Databricks SQL Warehouse (Statement Execution API)
       + Genie Space  01f117dad52a14098f4f6b2153480c07
```

## The dataset

Two tables:

**`drg_reference`** — `drg_cd` → `drg_description` (644 codes, 3-char zero-padded,
joining cleanly to `cost_percentile_reference.code` with no normalisation). It
covers 633 of the 740 DRG codes actually billed; the remaining 107 are
retired/invalid MS-DRGs (`000`, `002`, `007`, …) carrying ~12% of DRG claim
volume. Those are LEFT JOINed and shown as "No description (retired DRG)" rather
than dropped, so row counts and totals still reconcile. Procedure codes
(CPT/HCPCS) have **no** description table in this catalog, so the Description
column only appears on the DRG basis.

**`cost_percentile_reference`** — one row per **(provider, code_type, code)**:
the provider's own cost stats (`provider_claim_count`, `provider_avg_cost`,
`provider_total_cost`) alongside national benchmarks (`national_avg_cost`,
`national_median_cost`, `national_percentile_25/75`).

| | |
|---|---|
| Total rows | 78,815,842 |
| `code_type` values | `PROCEDURE` (77.9M rows, 901,056 providers) · `DRG` (901K rows, 51,187 providers) |
| Rows per provider | avg 87, max 5,554 |

**DRG covers far fewer providers than procedures** (51K vs 901K). A provider can
have procedure rows but no DRG rows, so provider search is scoped by the
selected basis and shows an explanatory empty state.

## Metrics — all derived, none modelled

There are no risk scores, fraud-type labels, NPIs, specialties, or dollar
savings in the source data, so this app **does not invent them**. Everything
shown is computed from real percentile columns:

| Metric | Definition |
|---|---|
| **Peer ratio** | Claim-weighted provider avg cost ÷ national avg cost for the same codes |
| **Risk tier** | Peer ratio cut at the observed distribution: High ≥ 1.55 (~top 5%), Medium ≥ 1.23, else Low. Thresholds come from measured percentiles (p50=1.11, p75=1.23, p95=1.54), not round guesses |
| **Excess vs. national avg** | Σ (provider avg − national avg) × claims, over rows above the national average |
| **Above national P75** | Rows where the provider's avg cost exceeds the national 75th percentile — a screening signal, labelled as such in the UI |
| **Variance %** | Per-code provider avg vs. national avg |

The dashboard and SIU compute peer ratio the same way, so a provider's tier is
identical on both screens.

### Aggregates only
The dashboard never fetches the 78M-row table: every query is a `GROUP BY` that
returns a tiny result set, cached in-memory (1h TTL). The one non-aggregate
query is a single provider's full row set, which is bounded (avg 87 rows) —
selecting a provider returns **all** their rows, as intended.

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

## Deployed Databricks App

Live at **health-plan-analytics-demo** in `e2-demo-field-eng`:
https://health-plan-analytics-demo-1444828305810485.aws.databricksapps.com

### SQL Warehouse
`app.yaml` points at `9d8a677b3c55b8a7` (`dqx-studio-sql-warehouse`). Note this
warehouse is **owned by another user** and auto-stops after 10 min — the two
previous IDs in git history are dead (one deleted, one revoked), which is what
broke the app before. Consider provisioning your own warehouse.

### Auth — on-behalf-of-user
Every query runs with the **viewer's own identity** via the forwarded
`x-forwarded-access-token` header (`backend/main.py:user_client`). Viewers only
see data they can already access. Locally the backend falls back to the
`e2-demo-west` CLI profile. User-auth scopes: `sql`, `dashboards.genie`.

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

## Not yet built

The SIU **Claims** and **Members** toggles are placeholders — the toggle is
wired, the panel is empty. `cost_percentile_reference` is provider-keyed, so
those views need a different source table.
