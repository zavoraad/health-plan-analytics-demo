import { useState } from "react";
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
import { api, type Underwriting as UW } from "../lib/api";
import { useApi } from "../lib/useApi";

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

function rateBuild(experiencePmpm: number, a: Assumptions) {
  const trendFactor = Math.pow(1 + a.trend / 100, a.months / 12);
  const projected = experiencePmpm * trendFactor;
  const premium = projected / (a.lossRatio / 100);
  return { trendFactor, projected, premium, retention: premium - projected };
}

export default function Underwriting() {
  const { data, loading, error } = useApi(api.underwriting);
  const [assume, setAssume] = useState<Assumptions>(DEFAULTS);
  const err = error ? "Failed to load" : null;
  const rb = rateBuild(data?.experiencePmpm ?? 0, assume);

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
            . Under 65 = Medicare via disability / ESRD.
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
        ["= Projected claims PMPM", usd(rb.projected, 2)],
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

function Slider({
  label,
  value,
  min,
  max,
  step,
  fmt,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  fmt: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs font-medium text-slate">
        <span>{label}</span>
        <span className="font-mono text-navy-900">{fmt(value)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-lava"
      />
      <div className="flex justify-between text-[11px] text-slate">
        <span>{fmt(min)}</span>
        <span>{fmt(max)}</span>
      </div>
    </div>
  );
}
