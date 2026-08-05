import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  FileSearch,
  Layers,
  Receipt,
  Search,
  TrendingUp,
} from "lucide-react";
import RiskPill from "../components/RiskPill";
import SegmentedToggle from "../components/SegmentedToggle";
import StatTile from "../components/StatTile";
import { api } from "../lib/api";
import { compact, money, usd } from "../lib/format";
import { useApi } from "../lib/useApi";
import type { ProviderHit, ProviderService, RateKind } from "../lib/api";

// SIU workbench. Picking a provider pulls every row that provider has in
// cost_percentile_reference — their own cost per code next to the national
// benchmark — so an investigator can see exactly which codes run hot.
export type SiuEntity = "providers" | "claims" | "members";

const ENTITIES: { id: SiuEntity; label: string }[] = [
  { id: "providers", label: "Providers" },
  { id: "claims", label: "Claims" },
  { id: "members", label: "Members" },
];

const RATES: { id: RateKind; label: string }[] = [
  { id: "drg", label: "DRG Rate" },
  { id: "procedure", label: "Procedure Rate" },
];

type SortKey = "totalCost" | "variancePct" | "claims" | "code";

export default function Siu({
  rate,
  setRate,
  handoff,
  clearHandoff,
}: {
  rate: RateKind;
  setRate: (r: RateKind) => void;
  handoff: string | null;
  clearHandoff: () => void;
}) {
  const [entity, setEntity] = useState<SiuEntity>("providers");
  const [term, setTerm] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>("totalCost");

  // A provider handed off from the dashboard's "Investigate" button.
  useEffect(() => {
    if (handoff) {
      setEntity("providers");
      setSelected(handoff);
      setTerm(handoff);
      clearHandoff();
    }
  }, [handoff, clearHandoff]);

  // Debounce the typeahead so we don't fire a query per keystroke.
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(term), 300);
    return () => clearTimeout(t);
  }, [term]);

  const { data: hits, loading: searching } = useApi(
    () =>
      debounced.replace(/\W/g, "").length >= 3
        ? api.siuProviders(debounced, rate)
        : Promise.resolve({ providers: [] as ProviderHit[] }),
    [debounced, rate]
  );

  const {
    data: detail,
    loading: loadingDetail,
    error: detailError,
  } = useApi(
    () => (selected ? api.siuProvider(selected, rate) : Promise.resolve(null)),
    [selected, rate]
  );

  const services = useMemo(() => {
    const rows = [...(detail?.services ?? [])];
    rows.sort((a, b) => {
      if (sort === "code") return a.code.localeCompare(b.code);
      if (sort === "variancePct")
        return (b.variancePct ?? -Infinity) - (a.variancePct ?? -Infinity);
      return (b[sort] as number) - (a[sort] as number);
    });
    return rows;
  }, [detail, sort]);

  const s = detail?.summary;
  const hotShare = s && s.codeCount ? s.codesAboveP75 / s.codeCount : 0;

  return (
    <div className="flex flex-col gap-5">
      <div className="card flex flex-wrap items-start gap-x-10 gap-y-5">
        <SegmentedToggle
          label="Investigate"
          options={ENTITIES}
          value={entity}
          onChange={(v) => {
            setEntity(v);
            setSelected(null);
          }}
        />
        <SegmentedToggle
          label="Investigation type"
          options={RATES}
          value={rate}
          onChange={setRate}
        />
      </div>

      {entity !== "providers" ? (
        <div className="card flex min-h-[320px] flex-col items-center justify-center text-center">
          <h3 className="card-title text-base">
            Individual {entity} — {RATES.find((r) => r.id === rate)!.label}
          </h3>
          <p className="card-sub mt-1 max-w-sm">
            Reserved for SIU results. Nothing here yet.
          </p>
        </div>
      ) : (
        <>
          <div className="card">
            <label htmlFor="siu-search" className="card-title mb-2 block">
              Provider
            </label>
            <div className="relative max-w-md">
              <Search
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                id="siu-search"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder="Start typing a provider ID (min 3 characters)…"
                className="w-full rounded-lg border border-black/[0.12] bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-rail-accent"
              />
            </div>

            {term.replace(/\W/g, "").length >= 3 && (
              <div className="mt-3 max-h-64 overflow-y-auto rounded-lg border border-black/[0.08]">
                {searching ? (
                  <div className="p-3 text-sm text-muted">Searching…</div>
                ) : (hits?.providers.length ?? 0) === 0 ? (
                  <div className="p-3 text-sm text-muted">
                    No providers match — note that DRG data covers far fewer
                    providers than procedures.
                  </div>
                ) : (
                  hits!.providers.map((p) => (
                    <button
                      key={p.provider}
                      onClick={() => setSelected(p.provider)}
                      className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-canvas ${
                        selected === p.provider ? "bg-canvas" : ""
                      }`}
                    >
                      <span className="font-mono">{p.provider}</span>
                      <span className="text-xs text-muted">
                        {p.claims.toLocaleString()} claims ·{" "}
                        {p.codes.toLocaleString()} codes · {money(p.totalCost)}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {!selected ? (
            <div className="card flex min-h-[280px] items-center justify-center text-center text-sm text-muted">
              Select a provider to see every code they billed against national
              benchmarks.
            </div>
          ) : loadingDetail ? (
            <div className="card flex min-h-[280px] animate-pulse items-center justify-center text-sm text-muted">
              Loading provider…
            </div>
          ) : detailError || !detail || !s ? (
            <div className="card flex min-h-[280px] items-center justify-center text-sm text-risk-high">
              No {rate === "drg" ? "DRG" : "procedure"} rows for this provider.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
                <StatTile
                  icon={Layers}
                  tint="text-brand-blue"
                  value={s.codeCount.toLocaleString()}
                  label="Codes Billed"
                  caption={`${s.totalClaims.toLocaleString()} claims`}
                />
                <StatTile
                  icon={Receipt}
                  tint="text-brand-teal"
                  value={money(s.totalCost)}
                  label="Total Cost"
                  caption={`${usd(s.avgCostPerClaim)} per claim`}
                />
                <StatTile
                  icon={TrendingUp}
                  tint="text-risk-med"
                  value={s.codesAboveNational.toLocaleString()}
                  label="Codes Above Nat’l Avg"
                  caption={`of ${s.codeCount.toLocaleString()} billed`}
                />
                <StatTile
                  icon={FileSearch}
                  tint="text-risk-high"
                  value={s.codesAboveP75.toLocaleString()}
                  label="Codes Above Nat’l P75"
                  caption={`${(hotShare * 100).toFixed(1)}% of codes billed`}
                />
              </div>

              <div className="card">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="card-title flex items-center gap-2 text-base">
                      Provider{" "}
                      <span className="font-mono">{detail.provider}</span>
                      <RiskPill tier={s.tier} />
                      <span className="text-sm font-semibold text-risk-high">
                        {s.peerRatio}× peer ratio
                      </span>
                    </h3>
                    <p className="card-sub">
                      All {services.length.toLocaleString()} rows from
                      cost_percentile_reference ·{" "}
                      {rate === "drg" ? "DRG" : "procedure"} rates
                    </p>
                  </div>
                  <SegmentedToggle
                    label="Sort by"
                    options={[
                      { id: "totalCost" as SortKey, label: "Total $" },
                      { id: "variancePct" as SortKey, label: "Variance" },
                      { id: "claims" as SortKey, label: "Claims" },
                      { id: "code" as SortKey, label: "Code" },
                    ]}
                    value={sort}
                    onChange={setSort}
                  />
                </div>

                <div className="max-h-[520px] overflow-auto rounded-lg border border-black/[0.08]">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-canvas text-left">
                      <tr>
                        <th className="th">Code</th>
                        {rate === "drg" && <th className="th">Description</th>}
                        <th className="th text-right">Claims</th>
                        <th className="th text-right">Avg Cost</th>
                        <th className="th text-right">Total Cost</th>
                        <th className="th text-right">Nat’l Avg</th>
                        <th className="th text-right">Nat’l Median</th>
                        <th className="th text-right">Nat’l P25–P75</th>
                        <th className="th text-right">Variance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {services.map((v: ProviderService) => (
                        <tr
                          key={v.code}
                          className="border-t border-black/[0.06] hover:bg-canvas"
                        >
                          <td className="px-4 py-2.5 font-mono">
                            <span className="inline-flex items-center gap-1.5">
                              {v.aboveP75 && (
                                <AlertTriangle
                                  size={13}
                                  className="shrink-0 text-risk-high"
                                  aria-label="Above national 75th percentile"
                                />
                              )}
                              {v.code}
                            </span>
                          </td>
                          {rate === "drg" && (
                            <td
                              className="max-w-[380px] truncate px-4 py-2.5 text-ink"
                              title={v.description ?? undefined}
                            >
                              {v.description ?? (
                                <span className="italic text-muted">
                                  No description (retired DRG)
                                </span>
                              )}
                            </td>
                          )}
                          <td className="px-4 py-2.5 text-right">
                            {v.claims.toLocaleString()}
                          </td>
                          <td className="px-4 py-2.5 text-right font-medium">
                            {usd(v.avgCost)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {usd(v.totalCost)}
                          </td>
                          <td className="px-4 py-2.5 text-right text-muted">
                            {usd(v.nationalAvgCost)}
                          </td>
                          <td className="px-4 py-2.5 text-right text-muted">
                            {usd(v.nationalMedianCost)}
                          </td>
                          <td className="px-4 py-2.5 text-right text-muted">
                            {usd(v.nationalP25)}–{usd(v.nationalP75)}
                          </td>
                          <td
                            className={`px-4 py-2.5 text-right font-semibold ${
                              v.variancePct == null
                                ? "text-muted"
                                : v.variancePct > 0
                                  ? "text-risk-high"
                                  : "text-risk-low"
                            }`}
                          >
                            {v.variancePct == null
                              ? "—"
                              : `${v.variancePct > 0 ? "+" : ""}${v.variancePct}%`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <p className="mt-3 text-xs text-muted">
                  <AlertTriangle
                    size={12}
                    className="mr-1 inline text-risk-high"
                  />
                  Flagged rows bill above the national 75th percentile for that
                  code — a screening signal, not a finding.{" "}
                  {compact(s.totalClaims)} claims reviewed.
                </p>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
