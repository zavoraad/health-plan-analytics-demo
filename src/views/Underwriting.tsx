import { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import ChartCard from "../components/ChartCard";
import Slider from "../components/Slider";
import { api, type Underwriting as UW } from "../lib/api";
import { useApi } from "../lib/useApi";
import {
  DEFAULT_PLANS,
  PROGRAM_INFO,
  defaultPrograms,
  evaluateCare,
  pricePlan,
  type CareSummary,
  type Cohort,
  type PlanDesign,
  type Program,
} from "../lib/underwritingModels";

const axis = { fontSize: 12, fill: "#5A7682" };
const usd = (v: number, digits = 0) =>
  `$${v.toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
const pct = (v: number) => `${v}%`;
const x = (v: number) => `${v.toFixed(2)}×`;

// Rate-build assumptions. Defaults: 6% annual medical trend, projecting the
// CY2009 experience midpoint (Jul 2009) to a CY2011 rating-year midpoint
// (Jul 2011) = 24 months, priced to the 85% Medicare Advantage minimum MLR.
type Assumptions = { trend: number; months: number; lossRatio: number };
const DEFAULTS: Assumptions = { trend: 6, months: 24, lossRatio: 85 };

// careNetPmpm: book-level care management net savings at CY2009 cost
// levels; trended alongside claims, then taken off projected claims.
function rateBuild(experiencePmpm: number, a: Assumptions, careNetPmpm = 0) {
  const trendFactor = Math.pow(1 + a.trend / 100, a.months / 12);
  const projectedGross = experiencePmpm * trendFactor;
  const care = careNetPmpm * trendFactor;
  const projected = projectedGross - care;
  const premium = projected / (a.lossRatio / 100);
  return { trendFactor, projectedGross, care, projected, premium, retention: premium - projected };
}

export default function Underwriting() {
  const { data, loading, error } = useApi(api.underwriting);
  const [assume, setAssume] = useState<Assumptions>(DEFAULTS);
  const [programs, setPrograms] = useState<Program[] | null>(null);
  const [plans, setPlans] = useState<PlanDesign[]>(DEFAULT_PLANS);
  useEffect(() => {
    if (data && !programs) setPrograms(defaultPrograms(data.cohorts));
  }, [data, programs]);
  const care = useMemo(
    () => (data && programs ? evaluateCare(data.cohorts, programs, data.members) : null),
    [data, programs]
  );
  const err = error ? "Failed to load" : null;
  const rb = rateBuild(data?.experiencePmpm ?? 0, assume, care?.netPmpm ?? 0);

  return (
    <div className="flex flex-col gap-5">
      <StatRow data={data} loading={loading} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <RateBuildCard
          data={data}
          loading={loading}
          assume={assume}
          setAssume={setAssume}
          rb={rb}
        />
        <ChartCard
          title="Age Rating Table"
          subtitle="Indicated premium = required premium × age factor"
          loading={loading}
          error={err}
        >
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-oat-medium text-left text-xs uppercase tracking-wide text-slate">
                <th className="py-2 font-medium">Age</th>
                <th className="py-2 text-right font-medium">Members</th>
                <th className="py-2 text-right font-medium">Factor</th>
                <th className="py-2 text-right font-medium">Premium</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {data?.ageTable.map((r) => (
                <tr key={r.band} className="border-b border-oat-medium/60">
                  <td className="py-2 font-sans font-medium text-navy-900">
                    {r.band}
                  </td>
                  <td className="py-2 text-right text-slate">
                    {(r.members / 1000).toFixed(0)}K
                  </td>
                  <td className="py-2 text-right">{r.factor.toFixed(3)}</td>
                  <td className="py-2 text-right font-semibold text-navy-900">
                    {usd(rb.premium * r.factor)}
                  </td>
                </tr>
              ))}
              {data && (
                <tr>
                  <td className="py-2 font-sans font-medium text-lava-700">
                    ESRD
                  </td>
                  <td className="py-2 text-right text-slate">
                    {(data.esrd.members / 1000).toFixed(0)}K
                  </td>
                  <td className="py-2 text-right">
                    {(data.esrd.pmpm / data.experiencePmpm).toFixed(3)}
                  </td>
                  <td className="py-2 text-right font-semibold text-lava-700">
                    {usd((rb.premium * data.esrd.pmpm) / data.experiencePmpm)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <p className="mt-3 text-[11px] leading-snug text-slate">
            Factors are relative to the plan average. ESRD members cost{" "}
            {data ? `${x(data.esrd.factor)} non-ESRD members (${usd(data.esrd.pmpm)} vs ${usd(data.esrd.nonPmpm)} PMPM)` : "—"}
            . Under 65 = Medicare via disability / ESRD. Unknown = claimants with no demographic record.
          </p>
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChartCard
          title="Age / Sex Rating Curve"
          subtitle="CY2009 PMPM relative to plan average (1.00 = average)"
          loading={loading}
          error={err}
        >
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={data?.ageCurve}>
              <CartesianGrid strokeDasharray="3 3" stroke="#EEEDE9" />
              <XAxis dataKey="band" tick={axis} />
              <YAxis
                tick={axis}
                domain={[0, 1.5]}
                ticks={[0, 0.25, 0.5, 0.75, 1, 1.25, 1.5]}
                tickFormatter={(v) => v.toFixed(2)}
              />
              <Tooltip formatter={(v: number) => x(v)} />
              <Legend />
              <ReferenceLine y={1} stroke="#0B2026" strokeDasharray="4 4" />
              <Bar dataKey="male" name="Male" fill="#0E7C86" radius={[4, 4, 0, 0]} />
              <Bar dataKey="female" name="Female" fill="#F2A93B" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Risk Tier Mix"
          subtitle="Share of members vs share of cost, by risk score band"
          loading={loading}
          error={err}
        >
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={data?.risk.tiers}>
              <CartesianGrid strokeDasharray="3 3" stroke="#EEEDE9" />
              <XAxis dataKey="tier" tick={axis} />
              <YAxis tick={axis} tickFormatter={pct} />
              <Tooltip formatter={(v: number) => pct(v)} />
              <Legend />
              <Bar dataKey="memberShare" name="% of members" fill="#5A7682" radius={[4, 4, 0, 0]} />
              <Bar dataKey="costShare" name="% of cost" fill="#FF3621" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
          <p className="mt-2 text-[11px] leading-snug text-slate">
            Risk score = member allowed $ ÷ population median ($7,750). It's a
            relative cost index based on past claims, not a prospective HCC/RAF
            score.
          </p>
        </ChartCard>
      </div>

      {data && programs && care && (
        <CareManagementCard
          cohorts={data.cohorts}
          programs={programs}
          setPrograms={setPrograms}
          care={care}
          lives={data.members}
        />
      )}

      <PlanOfferingsCard
        basePmpm={rb.projected}
        lossRatio={assume.lossRatio}
        plans={plans}
        setPlans={setPlans}
        loading={loading || !data}
      />

      <ChartCard
        title="Cost Concentration"
        subtitle="Cumulative share of CY2009 spend, costliest members first"
        loading={loading}
        error={err}
      >
        <div className="flex flex-col gap-5 lg:flex-row">
          <div className="min-w-0 flex-1">
            <ResponsiveContainer width="100%" height={280}>
              <AreaChart data={data?.pareto.curve}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EEEDE9" />
                <XAxis
                  dataKey="members"
                  type="number"
                  domain={[0, 100]}
                  tick={axis}
                  tickFormatter={pct}
                  label={{ value: "% of members", position: "insideBottom", offset: -2, ...axis }}
                />
                <YAxis tick={axis} domain={[0, 100]} tickFormatter={pct} />
                <Tooltip
                  formatter={(v: number) => [pct(v), "% of spend"]}
                  labelFormatter={(l: number) => `Top ${l}% of members`}
                />
                <ReferenceLine
                  segment={[
                    { x: 0, y: 0 },
                    { x: 100, y: 100 },
                  ]}
                  stroke="#5A7682"
                  strokeDasharray="4 4"
                />
                <Area
                  type="monotone"
                  dataKey="spend"
                  stroke="#FF3621"
                  fill="#FF3621"
                  fillOpacity={0.15}
                  strokeWidth={2.5}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="grid grid-cols-3 gap-3 lg:w-56 lg:grid-cols-1">
            {data?.pareto.marks.slice(0, 4).map((m) => (
              <div key={m.top} className="rounded-lg bg-oat-light px-3 py-2">
                <div className="text-xs text-slate">Top {m.top}% of members</div>
                <div className="text-xl font-bold text-navy-900">
                  {m.spend}%{" "}
                  <span className="text-xs font-normal text-slate">of spend</span>
                </div>
              </div>
            ))}
            {data && (
              <div className="rounded-lg bg-oat-light px-3 py-2">
                <div className="text-xs text-slate">No claims in 2009</div>
                <div className="text-xl font-bold text-navy-900">
                  {data.pareto.zeroClaimShare}%{" "}
                  <span className="text-xs font-normal text-slate">of members</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </ChartCard>
    </div>
  );
}

function StatRow({ data, loading }: { data: UW | null; loading: boolean }) {
  const top5 = data?.pareto.marks.find((m) => m.top === 5)?.spend;
  const stats = [
    { label: "Experience PMPM", value: data && usd(data.experiencePmpm, 2), note: "CY2009 allowed, all members" },
    { label: "Avg Risk Score", value: data && data.risk.avgScore.toFixed(2), note: "1.00 = median member cost" },
    { label: "Top 5% Cost Share", value: top5 != null ? `${top5}%` : null, note: "of total spend" },
    { label: "ESRD Cost Load", value: data && x(data.esrd.factor), note: `${data?.esrd.share ?? "—"}% of members` },
  ];
  return (
    <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
      {stats.map((s) =>
        loading ? (
          <div key={s.label} className="card h-[96px] animate-pulse bg-oat-light" />
        ) : (
          <div key={s.label} className="card flex flex-col gap-1">
            <span className="card-title">{s.label}</span>
            <span className="text-2xl font-bold tracking-tight text-navy-900">
              {s.value ?? "—"}
            </span>
            <span className="text-xs text-slate">{s.note}</span>
          </div>
        )
      )}
    </div>
  );
}

function RateBuildCard({
  data,
  loading,
  assume,
  setAssume,
  rb,
}: {
  data: UW | null;
  loading: boolean;
  assume: Assumptions;
  setAssume: (a: Assumptions) => void;
  rb: ReturnType<typeof rateBuild>;
}) {
  const claimsShare = assume.lossRatio;
  const steps: [string, string, string?][] = data
    ? [
        ["Experience claims PMPM", usd(data.experiencePmpm, 2), "CY2009"],
        ["× Trend factor", rb.trendFactor.toFixed(4), `${assume.trend}%/yr · ${assume.months} mo`],
        ["= Projected claims PMPM", usd(rb.projectedGross, 2)],
        ...(Math.abs(rb.care) >= 0.005
          ? [[rb.care >= 0 ? "− Care management net savings" : "+ Care management net cost",
              usd(Math.abs(rb.care), 2), "see below"] as [string, string, string]]
          : []),
        ["÷ Target loss ratio", `${assume.lossRatio}%`],
      ]
    : [];

  return (
    <div className="card flex flex-col lg:col-span-2">
      <div className="mb-4 flex items-start justify-between">
        <div>
          <h3 className="text-base font-semibold text-navy-900">Rate Build</h3>
          <p className="text-sm text-slate">
            Experience-rated premium from actual claims, trended forward
          </p>
        </div>
        <div className="text-right">
          <div className="text-3xl font-bold tracking-tight text-navy-900">
            {loading || !data ? "—" : usd(rb.premium, 2)}
          </div>
          <div className="text-xs text-slate">Required premium PMPM</div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <div>
          <dl className="divide-y divide-oat-medium text-sm">
            {steps.map(([k, v, note]) => (
              <div key={k} className="flex items-baseline justify-between py-2">
                <dt className="text-slate">
                  {k}
                  {note && <span className="ml-1 text-[11px]">({note})</span>}
                </dt>
                <dd className="font-mono text-navy-900">{v}</dd>
              </div>
            ))}
            {data && (
              <div className="flex items-baseline justify-between py-2 font-semibold">
                <dt className="text-navy-900">= Required premium PMPM</dt>
                <dd className="font-mono text-lava-700">{usd(rb.premium, 2)}</dd>
              </div>
            )}
          </dl>

          <div className="mt-3 flex h-6 w-full overflow-hidden rounded-md bg-oat-medium">
            <div
              className="flex items-center justify-center bg-lava text-[11px] font-semibold text-white transition-all"
              style={{ width: `${claimsShare}%` }}
            >
              Claims {claimsShare}%
            </div>
            <div
              className="flex items-center justify-center bg-green text-[11px] font-semibold text-white transition-all"
              style={{ width: `${100 - claimsShare}%` }}
              title="Admin + margin"
            >
              {100 - claimsShare >= 10 ? `${100 - claimsShare}%` : ""}
            </div>
          </div>
          <div className="mt-1 flex justify-between text-xs text-slate">
            <span>Claims {usd(rb.projected)}</span>
            <span>Admin + margin {usd(rb.retention)}</span>
          </div>
        </div>

        <div className="flex flex-col gap-4">
          <Slider
            label="Annual medical trend"
            value={assume.trend}
            min={0}
            max={12}
            step={0.5}
            fmt={(v) => `${v}%`}
            onChange={(trend) => setAssume({ ...assume, trend })}
          />
          <Slider
            label="Projection period"
            value={assume.months}
            min={12}
            max={36}
            step={3}
            fmt={(v) => `${v} mo`}
            onChange={(months) => setAssume({ ...assume, months })}
          />
          <Slider
            label="Target loss ratio"
            value={assume.lossRatio}
            min={75}
            max={95}
            step={1}
            fmt={(v) => `${v}%`}
            onChange={(lossRatio) => setAssume({ ...assume, lossRatio })}
          />
          <button
            onClick={() => setAssume(DEFAULTS)}
            className="self-start text-xs font-medium text-slate underline-offset-2 hover:text-navy-900 hover:underline"
          >
            Reset to defaults
          </button>
        </div>
      </div>
    </div>
  );
}

const money = (v: number) =>
  Math.abs(v) >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : `$${(v / 1e6).toFixed(1)}M`;

function NumCell({
  value,
  onChange,
  step = 1,
  min = 0,
  max,
  prefix,
  suffix,
  label,
}: {
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  prefix?: string;
  suffix?: string;
  label: string;
}) {
  return (
    <label className="inline-flex items-center justify-end gap-0.5 font-mono text-navy-900">
      {prefix && <span className="text-slate">{prefix}</span>}
      <input
        type="number"
        aria-label={label}
        value={value}
        step={step}
        min={min}
        max={max}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v)) onChange(Math.max(min, max != null ? Math.min(max, v) : v));
        }}
        className="w-16 rounded border border-oat-medium bg-white px-1.5 py-0.5 text-right text-sm focus:border-lava focus:outline-none"
      />
      {suffix && <span className="text-slate">{suffix}</span>}
    </label>
  );
}

function CareManagementCard({
  cohorts,
  programs,
  setPrograms,
  care,
  lives,
}: {
  cohorts: Cohort[];
  programs: Program[];
  setPrograms: (p: Program[]) => void;
  care: CareSummary;
  lives: number;
}) {
  const update = (id: string, patch: Partial<Program>) =>
    setPrograms(programs.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const chart = cohorts
    .filter((c) => programs.find((p) => p.id === c.id)?.on)
    .map((c) => ({
      name: PROGRAM_INFO[c.id]?.cohort ?? c.id,
      investment: Math.round(care.results[c.id].investment / 1e6),
      savings: Math.round(care.results[c.id].savings / 1e6),
    }));

  return (
    <div className="card">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-navy-900">Care Management by Disease Cohort</h3>
          <p className="text-sm text-slate">
            Choose programs and assumptions; net savings flow into the Rate Build above
          </p>
        </div>
        <div className="flex gap-6 text-right">
          <div>
            <div className="text-xs text-slate">Investment</div>
            <div className="text-xl font-bold text-navy-900">{money(care.investment)}</div>
          </div>
          <div>
            <div className="text-xs text-slate">Gross savings</div>
            <div className="text-xl font-bold text-green">{money(care.savings)}</div>
          </div>
          <div>
            <div className="text-xs text-slate">ROI</div>
            <div className={`text-xl font-bold ${care.roi >= 1 ? "text-green" : "text-lava-700"}`}>
              {care.roi.toFixed(2)}:1
            </div>
          </div>
          <div>
            <div className="text-xs text-slate">Net PMPM</div>
            <div className={`text-xl font-bold ${care.netPmpm >= 0 ? "text-green" : "text-lava-700"}`}>
              {care.netPmpm >= 0 ? "−" : "+"}{usd(Math.abs(care.netPmpm), 2)}
            </div>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead>
            <tr className="border-b border-oat-medium text-left text-xs uppercase tracking-wide text-slate">
              <th className="py-2 font-medium">Cohort · program</th>
              <th className="py-2 text-right font-medium">Members</th>
              <th className="py-2 text-right font-medium">PMPM</th>
              <th className="py-2 text-right font-medium">Engaged</th>
              <th className="py-2 text-right font-medium">Cost PEMPM</th>
              <th className="py-2 text-right font-medium">Cost ↓</th>
              <th className="py-2 text-right font-medium">Investment</th>
              <th className="py-2 text-right font-medium">Savings</th>
              <th className="py-2 text-right font-medium">ROI</th>
            </tr>
          </thead>
          <tbody>
            {cohorts.map((c) => {
              const p = programs.find((x) => x.id === c.id)!;
              const r = care.results[c.id];
              const info = PROGRAM_INFO[c.id] ?? { cohort: c.id, program: "" };
              return (
                <tr key={c.id} className={`border-b border-oat-medium/60 ${p.on ? "" : "opacity-50"}`}>
                  <td className="py-2">
                    <label className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        checked={p.on}
                        onChange={(e) => update(c.id, { on: e.target.checked })}
                        className="mt-1 accent-lava"
                      />
                      <span>
                        <span className="font-medium text-navy-900">{info.cohort}</span>
                        <span className="block text-[11px] text-slate">{info.program}</span>
                      </span>
                    </label>
                  </td>
                  <td className="py-2 text-right font-mono text-slate">
                    {(c.members / 1000).toFixed(0)}K
                    <span className="block text-[11px]">{c.prevalence}%</span>
                  </td>
                  <td className="py-2 text-right font-mono">{usd(c.pmpm)}</td>
                  <td className="py-2 text-right">
                    <NumCell label={`${info.cohort} engagement`} value={p.engagement} max={100} suffix="%"
                      onChange={(engagement) => update(c.id, { engagement })} />
                  </td>
                  <td className="py-2 text-right">
                    <NumCell label={`${info.cohort} cost`} value={p.cost} step={5} prefix="$"
                      onChange={(cost) => update(c.id, { cost })} />
                  </td>
                  <td className="py-2 text-right">
                    <NumCell label={`${info.cohort} reduction`} value={p.reduction} step={0.5} max={50} suffix="%"
                      onChange={(reduction) => update(c.id, { reduction })} />
                  </td>
                  <td className="py-2 text-right font-mono">{money(r.investment)}</td>
                  <td className="py-2 text-right font-mono text-green">{money(r.savings)}</td>
                  <td className={`py-2 text-right font-mono font-semibold ${r.roi >= 1 ? "text-green" : "text-lava-700"}`}>
                    {r.roi.toFixed(2)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {chart.length > 0 && (
        <div className="mt-5">
          <div className="mb-1 text-xs font-medium text-slate">Annual investment vs savings by selected program ($M)</div>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={chart}>
              <CartesianGrid strokeDasharray="3 3" stroke="#EEEDE9" />
              <XAxis dataKey="name" tick={{ ...axis, fontSize: 11 }} interval={0} />
              <YAxis tick={axis} tickFormatter={(v) => `$${v}M`} />
              <Tooltip formatter={(v: number) => `$${v}M`} />
              <Legend />
              <Bar dataKey="investment" name="Investment" fill="#5A7682" radius={[4, 4, 0, 0]} />
              <Bar dataKey="savings" name="Savings" fill="#1CA876" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      <p className="mt-3 text-[11px] leading-snug text-slate">
        Cohorts come from claims data: members with ≥ 2 CY2009 claims with the condition as primary
        diagnosis, each assigned to one cohort by acuity (cancer → CKD → heart failure → COPD → diabetes →
        CAD → behavioral → asthma → hypertension), so savings never double count. Engagement, program cost
        (per engaged member per month) and cost reduction are illustrative assumptions; ROI = savings ÷
        investment over {lives.toLocaleString()} lives.
      </p>
    </div>
  );
}

function PlanOfferingsCard({
  basePmpm,
  lossRatio,
  plans,
  setPlans,
  loading,
}: {
  basePmpm: number;
  lossRatio: number;
  plans: PlanDesign[];
  setPlans: (p: PlanDesign[]) => void;
  loading: boolean;
}) {
  const update = (id: string, patch: Partial<PlanDesign>) =>
    setPlans(plans.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const priced = plans.map((p) => ({ plan: p, price: pricePlan(basePmpm, p, lossRatio) }));
  const ppo = priced.find((x) => x.plan.id === "ppo")?.price.premium ?? 0;
  const chart = priced.map(({ plan, price }) => ({
    name: plan.name,
    premium: Number(price.premium.toFixed(2)),
    member: Number(price.memberCost.toFixed(2)),
  }));

  return (
    <ChartCard
      title="Commercial Plan Offerings"
      subtitle="Premium by plan design, built from the projected claims above (after care management)"
      loading={loading}
    >
      <div className="grid grid-cols-1 gap-6 2xl:grid-cols-5">
        <div className="overflow-x-auto 2xl:col-span-3">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-oat-medium text-left text-xs uppercase tracking-wide text-slate">
                <th className="py-2 font-medium">Plan</th>
                <th className="py-2 text-right font-medium">Util.</th>
                <th className="py-2 text-right font-medium">Unit cost</th>
                <th className="py-2 text-right font-medium">AV</th>
                <th className="py-2 text-right font-medium">Premium</th>
                <th className="py-2 text-right font-medium">vs PPO</th>
                <th className="py-2 text-right font-medium">Member OOP</th>
              </tr>
            </thead>
            <tbody>
              {priced.map(({ plan, price }) => {
                const diff = ppo ? (price.premium / ppo - 1) * 100 : 0;
                return (
                  <tr key={plan.id} className="border-b border-oat-medium/60">
                    <td className="py-2 pr-2">
                      <span className="font-semibold text-navy-900">{plan.name}</span>
                      <span className="block text-[11px] text-slate">{plan.features}</span>
                    </td>
                    <td className="py-2 text-right">
                      <NumCell label={`${plan.name} utilization factor`} value={plan.utilization} step={0.01} max={1.5}
                        onChange={(utilization) => update(plan.id, { utilization })} />
                    </td>
                    <td className="py-2 text-right">
                      <NumCell label={`${plan.name} unit cost factor`} value={plan.unitCost} step={0.01} max={1.5}
                        onChange={(unitCost) => update(plan.id, { unitCost })} />
                    </td>
                    <td className="py-2 text-right">
                      <NumCell label={`${plan.name} actuarial value`} value={plan.av} min={50} max={100} suffix="%"
                        onChange={(av) => update(plan.id, { av })} />
                    </td>
                    <td className="py-2 text-right font-mono font-semibold text-navy-900">{usd(price.premium, 2)}</td>
                    <td className={`py-2 text-right font-mono ${diff <= 0 ? "text-green" : "text-lava-700"}`}>
                      {plan.id === "ppo" ? "—" : `${diff > 0 ? "+" : ""}${diff.toFixed(1)}%`}
                    </td>
                    <td className="py-2 text-right font-mono text-slate">{usd(price.memberCost, 2)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <button
            onClick={() => setPlans(DEFAULT_PLANS)}
            className="mt-2 text-xs font-medium text-slate underline-offset-2 hover:text-navy-900 hover:underline"
          >
            Reset plan factors
          </button>
        </div>
        <div className="2xl:col-span-2">
          <div className="mb-1 text-xs font-medium text-slate">Total cost PMPM: plan premium + member cost share</div>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={chart}>
              <CartesianGrid strokeDasharray="3 3" stroke="#EEEDE9" />
              <XAxis dataKey="name" tick={axis} />
              <YAxis tick={axis} tickFormatter={(v) => `$${v}`} />
              <Tooltip formatter={(v: number) => usd(v, 2)} />
              <Legend />
              <Bar dataKey="premium" name="Premium" stackId="a" fill="#0E7C86" />
              <Bar dataKey="member" name="Member cost share" stackId="a" fill="#F2A93B" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
      <p className="mt-3 text-[11px] leading-snug text-slate">
        Premium = projected allowed PMPM × utilization factor × unit-cost factor × actuarial value ÷ target
        loss ratio ({lossRatio}%). Factors are relative to a PPO and are illustrative commercial pricing
        assumptions: HMO/POS referral management lowers utilization, narrow/exclusive networks lower unit
        cost, and AV sets the plan vs member split (HDHP ≈ bronze/silver). The Rate Build premium above is
        on a 100% AV (total allowed) basis.
      </p>
    </ChartCard>
  );
}
