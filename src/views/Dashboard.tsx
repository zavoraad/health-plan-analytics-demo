import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertTriangle, DollarSign, Search, Users } from "lucide-react";
import RiskPill from "../components/RiskPill";
import SegmentedToggle from "../components/SegmentedToggle";
import StatTile from "../components/StatTile";
import { api } from "../lib/api";
import type { RateKind } from "../lib/api";
import { compact, money, usd } from "../lib/format";
import { useApi } from "../lib/useApi";

const axis = { fontSize: 12, fill: "#5A6474" };

export default function Dashboard({
  rate,
  setRate,
  onInspect,
}: {
  rate: RateKind;
  setRate: (r: RateKind) => void;
  onInspect: (provider: string) => void;
}) {
  const { data, loading, error } = useApi(() => api.dashboard(rate), [rate]);
  const k = data?.kpis;

  return (
    <div className="flex flex-col gap-5">
      <div className="card flex flex-wrap items-center justify-between gap-4">
        <SegmentedToggle
          label="Benchmark basis"
          options={[
            { id: "drg" as RateKind, label: "DRG Rate" },
            { id: "procedure" as RateKind, label: "Procedure Rate" },
          ]}
          value={rate}
          onChange={setRate}
        />
        <p className="max-w-md text-xs leading-relaxed text-muted">
          Every figure is computed from{" "}
          <span className="font-mono">cost_percentile_reference</span>. “Outlier”
          means a provider’s own average cost for a code exceeds the national
          benchmark for that same code — not a modelled fraud score.
        </p>
      </div>

      {error ? (
        <div className="card text-sm text-risk-high">
          Failed to load dashboard: {error}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile
              icon={Users}
              tint="text-brand-blue"
              loading={loading}
              value={k ? compact(k.providers) : "—"}
              label="Providers Benchmarked"
              caption={k ? `${compact(k.codeRows)} provider-code rows` : ""}
            />
            <StatTile
              icon={Search}
              tint="text-risk-high"
              loading={loading}
              value={k ? `${k.aboveP75Pct}%` : "—"}
              label="Rows Above National P75"
              caption={k ? `${compact(k.aboveP75)} of ${compact(k.codeRows)}` : ""}
            />
            <StatTile
              icon={DollarSign}
              tint="text-risk-med"
              loading={loading}
              value={k ? money(k.excessCost) : "—"}
              label="Excess vs. National Avg"
              caption="Sum of above-average cost × claims"
            />
            <StatTile
              icon={AlertTriangle}
              tint="text-brand-purple"
              loading={loading}
              value={
                data
                  ? compact(
                      data.tiers.find((t) => t.tier === "High")?.providers ?? 0
                    )
                  : "—"
              }
              label="High-Risk Providers"
              caption="Peer ratio ≥ 1.55 (top ~5%)"
            />
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <div className="card lg:col-span-2">
              <h3 className="card-title text-base">
                Top Codes by Excess Spend
              </h3>
              <p className="card-sub mb-4">
                Summed (provider avg − national avg) × claims, for rows billing
                above the national average
              </p>
              {loading ? (
                <div className="h-[300px] animate-pulse rounded-lg bg-canvas" />
              ) : (
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={data?.topCodes}>
                    <XAxis dataKey="code" tick={axis} />
                    <YAxis tick={axis} tickFormatter={(v) => money(v)} />
                    <Tooltip
                      formatter={(v: number) => [money(v), "Excess"]}
                      // DRG codes are opaque on their own, so surface the
                      // description in the tooltip where there's room for it.
                      labelFormatter={(l) => {
                        const hit = data?.topCodes.find((c) => c.code === l);
                        return hit?.description
                          ? `${l} — ${hit.description}`
                          : `Code ${l}`;
                      }}
                    />
                    <Bar dataKey="excess" fill="#1565C0" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>

            <div className="card">
              <h3 className="card-title text-base">Risk Distribution</h3>
              <p className="card-sub mb-2">
                Providers by peer ratio (≥10 codes billed)
              </p>
              {loading ? (
                <div className="h-[300px] animate-pulse rounded-lg bg-canvas" />
              ) : (
                <>
                  <ResponsiveContainer width="100%" height={210}>
                    <PieChart>
                      <Pie
                        data={data?.tiers}
                        dataKey="providers"
                        nameKey="tier"
                        innerRadius={58}
                        outerRadius={92}
                        paddingAngle={2}
                      >
                        {(data?.tiers ?? []).map((t) => (
                          <Cell key={t.tier} fill={t.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(v: number, n) => [
                          `${v.toLocaleString()} providers`,
                          n,
                        ]}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="mt-2 flex flex-col gap-2">
                    {(data?.tiers ?? []).map((t) => (
                      <div
                        key={t.tier}
                        className="flex items-center justify-between text-sm"
                      >
                        <span className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ background: t.color }}
                          />
                          {t.tier} Risk
                        </span>
                        <span className="font-semibold text-ink">
                          {compact(t.providers)}{" "}
                          <span className="font-normal text-muted">
                            ({t.share}%)
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="card">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3 className="card-title text-base">
                  Highest Peer-Ratio Providers
                </h3>
                <p className="card-sub">
                  Claim-weighted avg cost vs. national avg for the same codes ·
                  ≥50 claims and ≥10 codes
                </p>
              </div>
              <span className="pill bg-risk-high/10 text-risk-high">
                {data?.outliers.length ?? 0} flagged
              </span>
            </div>

            <div className="max-h-[460px] overflow-auto rounded-lg border border-black/[0.08]">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-canvas text-left">
                  <tr>
                    <th className="th">Provider</th>
                    <th className="th text-right">Peer Ratio</th>
                    <th className="th">Risk</th>
                    <th className="th text-right">Claims</th>
                    <th className="th text-right">Codes</th>
                    <th className="th text-right">Avg Cost</th>
                    <th className="th text-right">Nat’l Avg</th>
                    <th className="th text-right">Total Cost</th>
                    <th className="th text-right">Above P75</th>
                    <th className="th" />
                  </tr>
                </thead>
                <tbody>
                  {loading
                    ? Array.from({ length: 6 }).map((_, i) => (
                        <tr key={i} className="border-t border-black/[0.06]">
                          <td colSpan={10} className="px-4 py-3">
                            <div className="h-4 animate-pulse rounded bg-canvas" />
                          </td>
                        </tr>
                      ))
                    : (data?.outliers ?? []).map((o) => (
                        <tr
                          key={o.provider}
                          className="border-t border-black/[0.06] hover:bg-canvas"
                        >
                          <td className="px-4 py-3 font-mono font-semibold">
                            {o.provider}
                          </td>
                          <td className="px-4 py-3 text-right font-bold text-risk-high">
                            {o.peerRatio}×
                          </td>
                          <td className="px-4 py-3">
                            <RiskPill tier={o.tier} />
                          </td>
                          <td className="px-4 py-3 text-right">
                            {o.claims.toLocaleString()}
                          </td>
                          <td className="px-4 py-3 text-right">{o.codes}</td>
                          <td className="px-4 py-3 text-right font-medium">
                            {usd(o.avgCost)}
                          </td>
                          <td className="px-4 py-3 text-right text-muted">
                            {usd(o.nationalAvgCost)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {money(o.cost)}
                          </td>
                          <td className="px-4 py-3 text-right text-muted">
                            {o.hot}/{o.codes}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              onClick={() => onInspect(o.provider)}
                              className="rounded-full border border-black/10 px-3 py-1 text-xs font-semibold text-brand-blue hover:bg-canvas"
                            >
                              Investigate
                            </button>
                          </td>
                        </tr>
                      ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
