import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  FileSearch,
  FileText,
  Layers,
  PiggyBank,
  Receipt,
  Search,
  TrendingUp,
} from "lucide-react";
import InfoHint from "../components/InfoHint";
import LetterModal from "../components/LetterModal";
import ProviderGenie from "../components/ProviderGenie";
import RiskPill from "../components/RiskPill";
import SegmentedToggle from "../components/SegmentedToggle";
import StatTile from "../components/StatTile";
import { api } from "../lib/api";
import { compact, money, usd } from "../lib/format";
import { useApi } from "../lib/useApi";
import type { ProviderHit, ProviderService, RateKind } from "../lib/api";

// SIU workbench. Search a provider, then inspect them three ways: the codes
// they billed against national benchmarks, their individual claims, and their
// member panel with risk scores (which is the case-mix context you need before
// treating a cost variance as an outlier).
export type SiuTab = "codes" | "claims" | "members" | "genie";

const TABS: { id: SiuTab; label: string }[] = [
  { id: "codes", label: "Codes & Variance" },
  { id: "claims", label: "Claims" },
  { id: "members", label: "Members" },
  { id: "genie", label: "Ask Genie" },
];

const RATES: { id: RateKind; label: string }[] = [
  { id: "drg", label: "DRG Rate" },
  { id: "procedure", label: "Procedure Rate" },
];

type SortKey = "totalCost" | "variancePct" | "claims" | "code";

const HINTS = {
  peerRatio:
    "Claim-weighted average of this provider's cost per code, divided by the national average for the same codes. 1.0 = exactly at benchmark; 2.0 = twice the national rate.",
  variance:
    "(provider avg cost − national avg cost) ÷ national avg cost, per code. Positive means this provider bills above the national average for that code.",
  aboveP75:
    "Count of codes where this provider's average cost exceeds the national 75th percentile for that code. A screening signal, not a finding.",
  riskScore:
    "From member_risk_score: a member's total allowed amount ÷ the population median allowed amount. 1.0 = median member, 2.0 = twice the median. Higher panel risk can legitimately explain higher costs.",
  riskAdjusted:
    "Peer ratio ÷ average member risk score. If a provider bills 2x national with a 2x-sicker panel, this lands near 1.0 — suggesting case mix, not overbilling.",
  savings:
    "Excess vs. national average for this provider: Σ (provider avg cost − national avg cost) × claims, counting only codes billed ABOVE the national average. The theoretical opportunity if their costs came to benchmark — not a validated recovery amount, and case mix may explain part of it.",
};

export default function FwaSiu({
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
  const [term, setTerm] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<SiuTab>("codes");
  const [sort, setSort] = useState<SortKey>("totalCost");
  const [letterOpen, setLetterOpen] = useState(false);

  useEffect(() => {
    if (handoff) {
      setSelected(handoff);
      setTerm(handoff);
      setTab("codes");
      clearHandoff();
    }
  }, [handoff, clearHandoff]);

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

  // Claims and members are provider-scoped, not basis-scoped, so they don't
  // refetch when the DRG/procedure toggle changes.
  const { data: claims, loading: loadingClaims } = useApi(
    () =>
      selected && tab === "claims"
        ? api.siuClaims(selected)
        : Promise.resolve(null),
    [selected, tab]
  );

  const { data: members, loading: loadingMembers } = useApi(
    () =>
      selected && (tab === "members" || tab === "codes")
        ? api.siuMemberList(selected)
        : Promise.resolve(null),
    [selected, tab]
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
  const avgRisk = members?.summary.avgRisk ?? null;
  const riskAdjusted =
    s && avgRisk && avgRisk > 0 ? +(s.peerRatio / avgRisk).toFixed(2) : null;

  return (
    <div className="flex flex-col gap-5">
      <div className="card flex flex-wrap items-end justify-between gap-5">
        <div className="min-w-[320px] flex-1">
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
        </div>
        <SegmentedToggle
          label="Benchmark basis"
          options={RATES}
          value={rate}
          onChange={setRate}
        />
      </div>

      {term.replace(/\W/g, "").length >= 3 && (
        <div className="card py-3">
          <div className="max-h-64 overflow-y-auto rounded-lg border border-black/[0.08]">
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
        </div>
      )}

      {!selected ? (
        <div className="card flex min-h-[280px] items-center justify-center text-center text-sm text-muted">
          Select a provider to see their billed codes, claims, and member panel.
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
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            <StatTile
              icon={Layers}
              tint="text-brand-blue"
              value={s.codeCount.toLocaleString()}
              label="Codes Billed"
              caption={`${s.totalClaims.toLocaleString()} claims`}
              hint="Distinct codes this provider billed on the selected basis, from cost_percentile_reference."
            />
            <StatTile
              icon={Receipt}
              tint="text-brand-teal"
              value={money(s.totalCost)}
              label="Total Cost"
              caption={`${usd(s.avgCostPerClaim)} per claim`}
              hint="Sum of provider_total_cost across all the provider's codes. Per-claim is that total ÷ total claims."
            />
            <StatTile
              icon={PiggyBank}
              tint="text-risk-med"
              value={money(s.excessCost)}
              label="Savings Opportunity"
              caption={`${s.excessSharePct}% of total cost · ${s.codesAboveNational} codes`}
              hint={HINTS.savings}
            />
            <StatTile
              icon={TrendingUp}
              tint="text-risk-med"
              value={`${s.peerRatio}×`}
              label="Peer Ratio"
              caption={
                riskAdjusted !== null
                  ? `${riskAdjusted}× risk-adjusted`
                  : "vs. national average"
              }
              hint={HINTS.peerRatio}
            />
            <StatTile
              icon={FileSearch}
              tint="text-risk-high"
              value={s.codesAboveP75.toLocaleString()}
              label="Codes Above Nat’l P75"
              caption={`${((s.codesAboveP75 / s.codeCount) * 100).toFixed(1)}% of codes billed`}
              hint={HINTS.aboveP75}
            />
          </div>

          {/* Risk-adjustment context — the case-mix caveat on the peer ratio. */}
          {members && avgRisk !== null && (
            <div className="card flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="card-title flex items-center gap-1.5 text-base">
                  Risk Adjustment
                  <InfoHint label="risk adjustment" text={HINTS.riskAdjusted} />
                </h3>
                <p className="card-sub">
                  {members.summary.members.toLocaleString()} members ·{" "}
                  {members.summary.highRisk.toLocaleString()} at 2×+ risk
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-8">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wide text-muted">
                    Raw peer ratio
                  </div>
                  <div className="text-2xl font-extrabold text-ink">
                    {s.peerRatio}×
                  </div>
                </div>
                <div>
                  <div className="text-xs font-bold uppercase tracking-wide text-muted">
                    Avg member risk
                  </div>
                  <div className="text-2xl font-extrabold text-ink">
                    {avgRisk}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-bold uppercase tracking-wide text-muted">
                    Risk-adjusted
                  </div>
                  <div
                    className={`text-2xl font-extrabold ${
                      riskAdjusted !== null && riskAdjusted >= 1.55
                        ? "text-risk-high"
                        : riskAdjusted !== null && riskAdjusted >= 1.23
                          ? "text-risk-med"
                          : "text-risk-low"
                    }`}
                  >
                    {riskAdjusted ?? "—"}×
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="card">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="card-title flex items-center gap-2 text-base">
                  Provider <span className="font-mono">{detail.provider}</span>
                  <RiskPill tier={s.tier} />
                  <span className="text-sm font-semibold text-risk-high">
                    {s.peerRatio}× peer ratio
                  </span>
                </h3>
                <p className="card-sub">
                  {rate === "drg" ? "DRG" : "Procedure"} basis ·{" "}
                  cost_percentile_reference
                </p>
              </div>
              <button
                onClick={() => setLetterOpen(true)}
                className="inline-flex items-center gap-2 rounded-full bg-brand-blue px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
              >
                <FileText size={15} />
                Generate Letter
              </button>
            </div>

            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <SegmentedToggle
                label="View"
                options={TABS}
                value={tab}
                onChange={setTab}
              />
              {tab === "codes" && (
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
              )}
            </div>

            {tab === "codes" && (
              <>
                <p className="mb-2 text-sm text-muted">
                  All {services.length.toLocaleString()} codes billed
                </p>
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
                        <th className="th text-right">
                          <span className="inline-flex items-center gap-1">
                            Variance
                            <InfoHint label="variance" text={HINTS.variance} />
                          </span>
                        </th>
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
                              className="max-w-[340px] truncate px-4 py-2.5 text-ink"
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
                  code — a screening signal, not a finding.
                </p>
              </>
            )}

            {tab === "claims" && (
              <>
                {loadingClaims ? (
                  <div className="h-64 animate-pulse rounded-lg bg-canvas" />
                ) : !claims ? (
                  <div className="py-10 text-center text-sm text-muted">
                    No claims found for this provider.
                  </div>
                ) : (
                  <>
                    <p className="mb-2 text-sm text-muted">
                      {claims.truncated
                        ? `Showing the ${claims.shown.toLocaleString()} highest-cost of ${claims.total.toLocaleString()} claims`
                        : `All ${claims.total.toLocaleString()} claims`}{" "}
                      · {money(claims.totalAllowed)} allowed in total
                    </p>
                    <div className="max-h-[520px] overflow-auto rounded-lg border border-black/[0.08]">
                      <table className="w-full text-sm">
                        <thead className="sticky top-0 bg-canvas text-left">
                          <tr>
                            <th className="th">Claim ID</th>
                            <th className="th">Member</th>
                            <th className="th">Setting</th>
                            <th className="th">Service Date</th>
                            <th className="th">DRG</th>
                            <th className="th text-right">Lines</th>
                            <th className="th text-right">Denied</th>
                            <th className="th text-right">Allowed</th>
                          </tr>
                        </thead>
                        <tbody>
                          {claims.claims.map((c) => (
                            <tr
                              key={c.claimId}
                              className="border-t border-black/[0.06] hover:bg-canvas"
                            >
                              <td className="px-4 py-2.5 font-mono text-xs">
                                {c.claimId}
                              </td>
                              <td className="px-4 py-2.5 font-mono text-xs">
                                {c.memberId}
                              </td>
                              <td className="px-4 py-2.5">{c.source}</td>
                              <td className="px-4 py-2.5 text-muted">
                                {c.serviceDate ?? "—"}
                              </td>
                              <td className="px-4 py-2.5 font-mono">
                                {c.drgCode ?? "—"}
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                {c.lines}
                              </td>
                              <td
                                className={`px-4 py-2.5 text-right ${
                                  c.deniedLines > 0
                                    ? "font-semibold text-risk-high"
                                    : "text-muted"
                                }`}
                              >
                                {c.deniedLines || "—"}
                              </td>
                              <td className="px-4 py-2.5 text-right font-medium">
                                {usd(c.allowed)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </>
            )}

            {/* Negative margins let the dark assistant panel bleed to the
                edges of the surrounding white card. */}
            {tab === "genie" && (
              <div className="-mx-5 -mb-5">
                <ProviderGenie provider={detail.provider} rate={rate} />
              </div>
            )}

            {tab === "members" && (
              <>
                {loadingMembers ? (
                  <div className="h-64 animate-pulse rounded-lg bg-canvas" />
                ) : !members ? (
                  <div className="py-10 text-center text-sm text-muted">
                    No members found for this provider.
                  </div>
                ) : (
                  <>
                    <p className="mb-2 flex flex-wrap items-center gap-x-2 text-sm text-muted">
                      {members.truncated
                        ? `Showing the ${members.shown.toLocaleString()} highest-risk of ${members.total.toLocaleString()} members`
                        : `All ${members.total.toLocaleString()} members`}
                      {members.summary.avgRisk !== null && (
                        <span>
                          · avg risk {members.summary.avgRisk} · median{" "}
                          {members.summary.medianRisk}
                        </span>
                      )}
                    </p>
                    <div className="max-h-[520px] overflow-auto rounded-lg border border-black/[0.08]">
                      <table className="w-full text-sm">
                        <thead className="sticky top-0 bg-canvas text-left">
                          <tr>
                            <th className="th">Member</th>
                            <th className="th text-right">
                              <span className="inline-flex items-center gap-1">
                                Risk Score
                                <InfoHint
                                  label="risk score"
                                  text={HINTS.riskScore}
                                />
                              </span>
                            </th>
                            <th className="th">Age</th>
                            <th className="th">Sex</th>
                            <th className="th">Race</th>
                            <th className="th">State</th>
                            <th className="th">ESRD</th>
                            <th className="th text-right">
                              Claims w/ Provider
                            </th>
                            <th className="th text-right">Allowed w/ Provider</th>
                            <th className="th text-right">Total Allowed</th>
                          </tr>
                        </thead>
                        <tbody>
                          {members.members.map((m) => (
                            <tr
                              key={m.memberId}
                              className="border-t border-black/[0.06] hover:bg-canvas"
                            >
                              <td className="px-4 py-2.5 font-mono text-xs">
                                {m.memberId}
                              </td>
                              <td
                                className={`px-4 py-2.5 text-right font-bold ${
                                  (m.riskScore ?? 0) >= 2
                                    ? "text-risk-high"
                                    : (m.riskScore ?? 0) >= 1
                                      ? "text-risk-med"
                                      : "text-risk-low"
                                }`}
                              >
                                {m.riskScore ?? "—"}
                              </td>
                              <td className="px-4 py-2.5">{m.age ?? "—"}</td>
                              <td className="px-4 py-2.5">{m.sex ?? "—"}</td>
                              <td className="px-4 py-2.5">{m.race ?? "—"}</td>
                              <td className="px-4 py-2.5">{m.state ?? "—"}</td>
                              <td className="px-4 py-2.5">
                                {m.esrd ? (
                                  <span className="pill bg-risk-high/10 text-risk-high">
                                    ESRD
                                  </span>
                                ) : (
                                  <span className="text-muted">—</span>
                                )}
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                {m.claims.toLocaleString()}
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                {usd(m.allowed)}
                              </td>
                              <td className="px-4 py-2.5 text-right text-muted">
                                {m.totalAllowed !== null
                                  ? money(m.totalAllowed)
                                  : "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="mt-3 text-xs text-muted">
                      Demographics from <span className="font-mono">member</span>
                      ; risk scores from{" "}
                      <span className="font-mono">member_risk_score</span>.
                      Members without a demographic record show blanks rather
                      than being dropped. {compact(members.summary.scored)} of{" "}
                      {compact(members.summary.members)} members have a risk
                      score.
                    </p>
                  </>
                )}
              </>
            )}
          </div>
        </>
      )}

      {letterOpen && selected && (
        <LetterModal
          provider={selected}
          rate={rate}
          onClose={() => setLetterOpen(false)}
        />
      )}
    </div>
  );
}
