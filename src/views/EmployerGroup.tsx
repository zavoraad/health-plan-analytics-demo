import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import ChartCard from "../components/ChartCard";
import Slider from "../components/Slider";
import { api, type Employer } from "../lib/api";
import {
  MONTHS,
  applyRecommendations,
  defaultConfig,
  evaluate,
  summarize,
  type Config,
  type ProductId,
  type ProductResult,
  usdBig,
} from "../lib/employerProducts";
import { useApi } from "../lib/useApi";

const axis = { fontSize: 12, fill: "#5A7682" };
const pm = (v: number) => `$${v.toFixed(2)}`;
const annual = (pmpm: number, lives: number) => usdBig(pmpm * lives * MONTHS);

const META: Record<ProductId, { name: string; blurb: string }> = {
  aso: {
    name: "Administrative Services Only (ASO)",
    blurb: "Claims processing, eligibility, ID cards, ERISA/HIPAA compliance support and reporting.",
  },
  network: {
    name: "Provider Network Access",
    blurb: "Rent our contracted hospital and physician networks at negotiated rates.",
  },
  specific: {
    name: "Specific Stop-Loss",
    blurb: "Reimburses any one member's claims above a per-person deductible.",
  },
  aggregate: {
    name: "Aggregate Stop-Loss",
    blurb: "Caps total plan claims above a corridor of expected claims.",
  },
  pbm: {
    name: "Pharmacy Benefit Management",
    blurb: "Prescription drug administration, formulary management and rebate programs.",
  },
  navigation: {
    name: "Care Navigation, Advocacy & Virtual Care",
    blurb: "Virtual primary/urgent care, mental health access and steerage to high-value providers.",
  },
  analytics: {
    name: "Data Analytics & Cost-Management Tools",
    blurb: "Claims reporting, transparency tools and point-of-service steering.",
  },
};
const ORDER: ProductId[] = ["aso", "network", "specific", "aggregate", "pbm", "navigation", "analytics"];

export default function EmployerGroup() {
  const { data, loading, error } = useApi(api.employer);
  const [config, setConfig] = useState<Config | null>(null);
  useEffect(() => {
    if (data && !config) setConfig(defaultConfig(data));
  }, [data, config]);

  if (error) return <div className="card text-sm text-lava-700">Failed to load employer data.</div>;
  if (loading || !data || !config) return <LoadingState />;
  return <Configurator d={data} config={config} setConfig={setConfig} />;
}

function LoadingState() {
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="card h-[96px] animate-pulse bg-oat-light" />
        ))}
      </div>
      <div className="card h-[480px] animate-pulse bg-oat-light" />
    </div>
  );
}

function Configurator({
  d,
  config: c,
  setConfig,
}: {
  d: Employer;
  config: Config;
  setConfig: (c: Config) => void;
}) {
  const results = useMemo(() => evaluate(d, c), [d, c]);
  const sum = useMemo(() => summarize(d, c, results), [d, c, results]);
  const recommended = useMemo(() => {
    const rc = applyRecommendations(c, results, d);
    return summarize(d, rc, evaluate(d, rc));
  }, [d, c, results]);
  const set = <K extends keyof Config>(k: K, v: Partial<Config[K]>) =>
    setConfig({ ...c, [k]: { ...c[k], ...v } });

  return (
    <div className="flex flex-col gap-5">
      <div className="card flex flex-col gap-1 border-l-4 border-l-lava">
        <span className="card-title">Proposal for your self-funded plan</span>
        <p className="text-sm text-slate">
          Built from your CY2009 claims experience: {d.lives.toLocaleString()} covered lives,
          treated as a single self-insured employer. Turn each offering on or off and adjust its terms;
          the badges show what we recommend based on your data.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Covered Lives" value={d.lives.toLocaleString()} note="Incl. claimants with no demographic record" />
        <Stat
          label="Annual Medical Claims"
          value={`$${(d.annualClaims / 1e9).toFixed(2)}B`}
          note={`${pm(d.pmpm)} PMPM allowed`}
        />
        <Stat
          label="High-Cost Claimants"
          value={d.claimantsOver50k.toLocaleString()}
          note={`over $50K · largest $${(d.stopLoss.maxClaim / 1000).toFixed(0)}K`}
        />
        <Stat
          label="Steerable Spend"
          value={`${d.steerage.pct}%`}
          note="excess cost at high-cost providers"
        />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <div className="flex flex-col gap-4 xl:col-span-2">
          {ORDER.map((id) => (
            <ProductCard key={id} id={id} r={results[id]} lives={d.lives}
              onToggle={id === "aso" ? undefined : (on) => set(id as Exclude<ProductId, "aso">, { on })}>
              {id === "aso" && (
                <Slider label="Admin fee" value={c.aso.fee} min={20} max={60} step={1}
                  fmt={(v) => `$${v} PMPM`} onChange={(fee) => set("aso", { fee })} />
              )}
              {id === "network" && (
                <>
                  <Slider label="Network access fee" value={c.network.fee} min={0} max={10} step={0.5}
                    fmt={(v) => `$${v.toFixed(2)} PMPM`} onChange={(fee) => set("network", { fee })} />
                  <Slider label="Avg discount off billed charges" value={c.network.discount} min={20} max={60} step={1}
                    fmt={(v) => `${v}%`} onChange={(discount) => set("network", { discount })} />
                </>
              )}
              {id === "specific" && (
                <>
                  <DeductiblePicker d={d} value={c.specific.deductible}
                    onChange={(deductible) => set("specific", { deductible })} />
                  <Slider label="Premium load over expected recoveries" value={c.specific.load} min={10} max={60} step={5}
                    fmt={(v) => `${v}%`} onChange={(load) => set("specific", { load })} />
                </>
              )}
              {id === "aggregate" && (
                <>
                  <Slider label="Attachment corridor" value={c.aggregate.corridor} min={110} max={130} step={5}
                    fmt={(v) => `${v}% of expected`} onChange={(corridor) => set("aggregate", { corridor })} />
                  <Slider label="Aggregate premium" value={c.aggregate.fee} min={0.25} max={3} step={0.25}
                    fmt={(v) => `$${v.toFixed(2)} PMPM`} onChange={(fee) => set("aggregate", { fee })} />
                  <div className="md:col-span-2">
                    <MonthlyVolatility d={d} corridor={c.aggregate.corridor} />
                  </div>
                </>
              )}
              {id === "pbm" && (
                <>
                  <Slider label="Current Rx spend (assumed)" value={c.pbm.rxPmpm} min={40} max={200} step={5}
                    fmt={(v) => `$${v} PMPM`} onChange={(rxPmpm) => set("pbm", { rxPmpm })} />
                  <Slider label="Rx savings (formulary + rebates)" value={c.pbm.savingsPct} min={0} max={25} step={1}
                    fmt={(v) => `${v}%`} onChange={(savingsPct) => set("pbm", { savingsPct })} />
                  <Slider label="PBM admin fee" value={c.pbm.fee} min={0} max={5} step={0.25}
                    fmt={(v) => `$${v.toFixed(2)} PMPM`} onChange={(fee) => set("pbm", { fee })} />
                </>
              )}
              {id === "navigation" && (
                <>
                  <Slider label="Program fee" value={c.navigation.fee} min={1} max={8} step={0.25}
                    fmt={(v) => `$${v.toFixed(2)} PMPM`} onChange={(fee) => set("navigation", { fee })} />
                  <Slider label="Share of steerable spend captured" value={c.navigation.capture} min={0} max={30} step={1}
                    fmt={(v) => `${v}%`} onChange={(capture) => set("navigation", { capture })} />
                </>
              )}
              {id === "analytics" && (
                <Slider label="Platform fee" value={c.analytics.fee} min={0.25} max={3} step={0.25}
                  fmt={(v) => `$${v.toFixed(2)} PMPM`} onChange={(fee) => set("analytics", { fee })} />
              )}
            </ProductCard>
          ))}
        </div>

        <div className="flex flex-col gap-4 xl:sticky xl:top-0 xl:self-start">
          <SummaryCard d={d} sum={sum} recommendedTotal={recommended.total}
            onRecommend={() => setConfig(applyRecommendations(c, results, d))}
            onReset={() => setConfig(defaultConfig(d))} />
          <ValueChart results={results} />
        </div>
      </div>

      <p className="text-[11px] leading-snug text-slate">
        Claims, claimant counts, stop-loss recoveries, claims volatility and steerable spend come from the
        claims catalog. Fees, discounts, loads, capture rates and pharmacy spend are illustrative pricing
        assumptions (there are no pharmacy claims in the source data). Population is Medicare DE-SynPUF,
        used here as a stand-in for an employer's covered lives.
      </p>
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="card flex flex-col gap-1">
      <span className="card-title">{label}</span>
      <span className="text-2xl font-bold tracking-tight text-navy-900">{value}</span>
      <span className="text-xs text-slate">{note}</span>
    </div>
  );
}

function Badge({ r }: { r: ProductResult }) {
  if (r.id === "aso")
    return <span className="rounded-full bg-navy-900/10 px-2 py-0.5 text-[11px] font-semibold text-navy-900">Required</span>;
  return r.recommended ? (
    <span className="rounded-full bg-green/10 px-2 py-0.5 text-[11px] font-semibold text-green">Recommended</span>
  ) : (
    <span className="rounded-full bg-oat-medium px-2 py-0.5 text-[11px] font-semibold text-slate">Not recommended</span>
  );
}

function ProductCard({
  id,
  r,
  lives,
  onToggle,
  children,
}: {
  id: ProductId;
  r: ProductResult;
  lives: number;
  onToggle?: (on: boolean) => void;
  children: ReactNode;
}) {
  const m = META[id];
  return (
    <div className={`card transition-opacity ${r.on ? "" : "opacity-60"}`}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-navy-900">{m.name}</h3>
            <Badge r={r} />
          </div>
          <p className="text-sm text-slate">{m.blurb}</p>
        </div>
        {onToggle ? (
          <button
            role="switch"
            aria-checked={r.on}
            aria-label={`Include ${m.name}`}
            onClick={() => onToggle(!r.on)}
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${r.on ? "bg-lava" : "bg-oat-medium"}`}
          >
            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${r.on ? "left-[22px]" : "left-0.5"}`} />
          </button>
        ) : (
          <span className="shrink-0 text-xs font-medium text-slate">Always included</span>
        )}
      </div>

      <p className="mt-3 rounded-lg bg-oat-light px-3 py-2 text-xs leading-relaxed text-navy-800">
        {r.rationale}
      </p>

      {r.on && <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">{children}</div>}

      <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 border-t border-oat-medium pt-3 text-xs text-slate">
        <span>Cost <span className="font-mono text-navy-900">{pm(r.fees)}</span> PMPM</span>
        {r.savings > 0 && (
          <span>{id === "network" ? "Avoided cost" : "Savings"} <span className="font-mono text-green">{pm(r.savings)}</span></span>
        )}
        {r.reimbursed > 0 && (
          <span>Expected recoveries <span className="font-mono text-green">{pm(r.reimbursed)}</span></span>
        )}
        <span className="ml-auto font-semibold">
          Net{" "}
          <span className={`font-mono ${r.net >= 0 ? "text-green" : "text-lava-700"}`}>
            {r.net >= 0 ? "+" : "−"}{pm(Math.abs(r.net))}
          </span>{" "}
          PMPM · {annual(r.net, lives)}/yr
        </span>
      </div>
    </div>
  );
}

function DeductiblePicker({ d, value, onChange }: { d: Employer; value: number; onChange: (v: number) => void }) {
  return (
    <div className="md:col-span-2">
      <div className="mb-1 text-xs font-medium text-slate">Specific deductible (per member, per year)</div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {d.stopLoss.tiers.map((t) => {
          const active = t.deductible === value;
          const rec = t.deductible === d.stopLoss.recommendedDeductible;
          return (
            <button
              key={t.deductible}
              onClick={() => onChange(t.deductible)}
              className={`rounded-lg border px-2 py-1.5 text-left transition-colors ${
                active ? "border-lava bg-lava/5" : "border-oat-medium hover:border-slate"
              }`}
            >
              <div className="text-sm font-semibold text-navy-900">
                ${t.deductible / 1000}K{rec && <span className="ml-1 text-[10px] text-green">★</span>}
              </div>
              <div className="text-[11px] text-slate">{t.claimants.toLocaleString()} claimants</div>
              <div className="text-[11px] text-slate">{pm(t.excessPmpm)} PMPM</div>
            </button>
          );
        })}
      </div>
      <div className="mt-1 text-[11px] text-slate">★ recommended · PMPM = expected recoveries from CY2009 claims</div>
    </div>
  );
}

function MonthlyVolatility({ d, corridor }: { d: Employer; corridor: number }) {
  return (
    <div>
      <div className="mb-1 text-xs font-medium text-slate">
        Monthly claims vs average (CY2009) · dashed line = {corridor}% attachment
      </div>
      <ResponsiveContainer width="100%" height={140}>
        <LineChart data={d.volatility.monthly}>
          <CartesianGrid strokeDasharray="3 3" stroke="#EEEDE9" />
          <XAxis dataKey="month" tick={axis} />
          <YAxis tick={axis} domain={[80, 135]} ticks={[80, 100, 120]} tickFormatter={(v) => `${v}%`} width={40} />
          <Tooltip formatter={(v: number) => [`${v}%`, "of avg month"]} />
          <ReferenceLine y={100} stroke="#5A7682" />
          <ReferenceLine y={corridor} stroke="#FF3621" strokeDasharray="4 4" />
          <Line type="monotone" dataKey="pctOfAvg" stroke="#0E7C86" strokeWidth={2} dot={{ r: 2 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function SummaryCard({
  d,
  sum,
  recommendedTotal,
  onRecommend,
  onReset,
}: {
  d: Employer;
  sum: ReturnType<typeof summarize>;
  recommendedTotal: number;
  onRecommend: () => void;
  onReset: () => void;
}) {
  const rows: [string, number, string?][] = [
    ["Medical claims (in-network)", sum.claims],
    ...(sum.networkUplift ? [["+ Out-of-network uplift", sum.networkUplift, "text-lava-700"] as [string, number, string]] : []),
    ["+ Pharmacy spend (assumed)", sum.rx],
    ["− PBM & navigation savings", -sum.savings, "text-green"],
    ["+ Admin & service fees", sum.fees],
    ["+ Stop-loss premiums", sum.stopLossPremium],
    ["− Expected stop-loss recoveries", -sum.reimbursed, "text-green"],
  ];
  const gap = sum.total - recommendedTotal;
  return (
    <div className="card">
      <h3 className="text-base font-semibold text-navy-900">Your Plan Cost</h3>
      <p className="text-sm text-slate">Selected configuration, PMPM</p>
      <div className="mt-3 text-3xl font-bold tracking-tight text-navy-900">{pm(sum.total)}</div>
      <div className="text-xs text-slate">{annual(sum.total, d.lives)} per year · {d.lives.toLocaleString()} lives</div>

      <dl className="mt-4 divide-y divide-oat-medium text-sm">
        {rows.map(([k, v, cls]) => (
          <div key={k} className="flex justify-between py-1.5">
            <dt className="text-slate">{k}</dt>
            <dd className={`font-mono ${cls ?? "text-navy-900"}`}>{v < 0 ? "−" : ""}{pm(Math.abs(v))}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-3 rounded-lg bg-oat-light px-3 py-2 text-xs">
        <div className="flex justify-between">
          <span className="text-slate">Network value (avoided billed charges)</span>
          <span className="font-mono font-semibold text-green">{annual(sum.networkValue, d.lives)}/yr</span>
        </div>
        <div className="mt-1 flex justify-between">
          <span className="text-slate">Net value of other add-on services</span>
          <span className={`font-mono font-semibold ${sum.serviceValue >= 0 ? "text-green" : "text-lava-700"}`}>
            {annual(sum.serviceValue, d.lives)}/yr
          </span>
        </div>
        <div className="mt-1 flex justify-between">
          <span className="text-slate">vs recommended package</span>
          <span className={`font-mono font-semibold ${gap <= 0.005 ? "text-green" : "text-lava-700"}`}>
            {Math.abs(gap) < 0.005 ? "matches" : `${gap > 0 ? "+" : "−"}${pm(Math.abs(gap))} PMPM`}
          </span>
        </div>
      </div>

      <div className="mt-4 flex gap-2">
        <button onClick={onRecommend} className="flex-1 rounded-lg bg-lava px-3 py-2 text-sm font-semibold text-white hover:bg-lava-700">
          Apply recommendations
        </button>
        <button onClick={onReset} className="rounded-lg border border-oat-medium px-3 py-2 text-sm font-medium text-slate hover:text-navy-900">
          Reset
        </button>
      </div>
    </div>
  );
}

function ValueChart({ results }: { results: Record<ProductId, ProductResult> }) {
  const short: Record<ProductId, string> = {
    aso: "ASO", network: "Network", specific: "Specific SL", aggregate: "Aggregate SL",
    pbm: "PBM", navigation: "Navigation", analytics: "Analytics",
  };
  const data = ORDER.filter((id) => id !== "aso" && id !== "network" && results[id].on).map((id) => ({
    name: short[id],
    net: Number(results[id].net.toFixed(2)),
  }));
  return (
    <ChartCard title="Net Value by Add-On Service" subtitle="Savings + recoveries − fees, PMPM">
      <ResponsiveContainer width="100%" height={Math.max(120, data.length * 38)}>
        <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#EEEDE9" />
          <XAxis type="number" tick={axis} tickFormatter={(v) => `$${v}`} />
          <YAxis type="category" dataKey="name" tick={axis} width={90} />
          <Tooltip formatter={(v: number) => [pm(v), "net PMPM"]} />
          <ReferenceLine x={0} stroke="#5A7682" />
          <Bar dataKey="net" radius={4}>
            {data.map((r) => <Cell key={r.name} fill={r.net >= 0 ? "#1CA876" : "#FF3621"} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <p className="mt-1 text-[11px] text-slate">
        Network access is left out of this chart: its value (avoided billed charges) is already in your claims and shown in the summary above.
      </p>
    </ChartCard>
  );
}
