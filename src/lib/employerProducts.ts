// Self-insured product configurator: the math behind the Employer Group tab.
// Pure functions only. Data facts come from /api/employer; fees, loads and
// pharmacy inputs are illustrative pricing assumptions set in the UI.

import type { Employer } from "./api";

export type ProductId =
  | "aso"
  | "network"
  | "specific"
  | "aggregate"
  | "pbm"
  | "navigation"
  | "analytics";

export type Config = {
  aso: { fee: number };
  network: { on: boolean; fee: number; discount: number };
  specific: { on: boolean; deductible: number; load: number };
  aggregate: { on: boolean; corridor: number; fee: number };
  pbm: { on: boolean; rxPmpm: number; savingsPct: number; fee: number };
  navigation: { on: boolean; fee: number; capture: number };
  analytics: { on: boolean; fee: number };
};

// All amounts PMPM (per member per month). Each covered life is billed as an
// employee, so PMPM = PEPM for this employer.
export type ProductResult = {
  id: ProductId;
  on: boolean;
  fees: number; // admin / access / premium paid to the plan
  savings: number; // claims reduced or avoided
  reimbursed: number; // expected stop-loss recoveries
  net: number; // savings + reimbursed − fees
  recommended: boolean;
  rationale: string;
};

export const MONTHS = 12;

export function defaultConfig(d: Employer): Config {
  return {
    aso: { fee: 35 },
    network: { on: true, fee: 4, discount: 45 },
    specific: { on: true, deductible: d.stopLoss.recommendedDeductible, load: 35 },
    aggregate: { on: false, corridor: 125, fee: 0.75 },
    pbm: { on: true, rxPmpm: 90, savingsPct: 12, fee: 1.5 },
    navigation: { on: true, fee: 3, capture: 10 },
    analytics: { on: true, fee: 0.75 },
  };
}

// Standard normal upper tail, via the Abramowitz–Stegun erf approximation.
export function normalTail(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z / Math.SQRT2));
  const poly =
    t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - poly * Math.exp(-((z / Math.SQRT2) ** 2));
  const cdf = 0.5 * (1 + Math.sign(z) * erf);
  return 1 - cdf;
}

export function aggregateAttachProb(d: Employer, corridor: number): number {
  const cv = d.volatility.annualCv;
  return cv > 0 ? normalTail((corridor / 100 - 1) / cv) : 0;
}

export const usdBig = (v: number) => {
  const a = Math.abs(v);
  const body = a >= 1e9 ? `$${(a / 1e9).toFixed(2)}B` : `$${(a / 1e6).toFixed(1)}M`;
  return v < 0 ? `−${body}` : body;
};
const result = (
  id: ProductId,
  on: boolean,
  fees: number,
  savings: number,
  reimbursed: number,
  recommended: boolean,
  rationale: string
): ProductResult => ({
  id,
  on,
  fees,
  savings,
  reimbursed,
  net: savings + reimbursed - fees,
  recommended,
  rationale,
});

export function evaluate(d: Employer, c: Config): Record<ProductId, ProductResult> {
  const claims = d.pmpm;
  const tier =
    d.stopLoss.tiers.find((t) => t.deductible === c.specific.deductible) ??
    d.stopLoss.tiers[0];
  // Allowed $ already reflect network rates; without the network, claims
  // would price at billed / out-of-network levels: allowed ÷ (1 − discount).
  const networkValue = claims * (c.network.discount / (100 - c.network.discount));
  const steerSavings = claims * (d.steerage.pct / 100) * (c.navigation.capture / 100);
  const rxSavings = c.pbm.rxPmpm * (c.pbm.savingsPct / 100);
  const aggProb = aggregateAttachProb(d, c.aggregate.corridor);
  const specificPremium = tier.excessPmpm * (1 + c.specific.load / 100);

  return {
    aso: result(
      "aso", true, c.aso.fee, 0, 0, true,
      `Required for every self-funded arrangement. At $${c.aso.fee} PMPM that's ${usdBig(c.aso.fee * d.lives * MONTHS)} a year to administer ${usdBig(d.annualClaims)} of claims (${((c.aso.fee / d.pmpm) * 100).toFixed(1)}% of claims).`
    ),
    network: result(
      "network", c.network.on, c.network.fee, networkValue, 0, networkValue > c.network.fee,
      `Your claims already price at our contracted rates. At a ${c.network.discount}% average discount, paying billed charges instead would cost about ${usdBig(networkValue * d.lives * MONTHS)} more per year.`
    ),
    specific: result(
      "specific", c.specific.on, specificPremium, 0, tier.excessPmpm, true,
      `${tier.claimants.toLocaleString()} members exceeded $${(tier.deductible / 1000).toFixed(0)}K in 2009 (largest claimant: $${(d.stopLoss.maxClaim / 1000).toFixed(0)}K). Expected recoveries are ${tier.excessPct}% of claims. We recommend $${(d.stopLoss.recommendedDeductible / 1000).toFixed(0)}K, the lowest deductible where you keep at least 99% of claims risk.`
    ),
    aggregate: result(
      "aggregate", c.aggregate.on, c.aggregate.fee, 0, 0, aggProb >= 0.01,
      `Monthly claims stayed within ${Math.min(...d.volatility.monthly.map((m) => m.pctOfAvg))}–${Math.max(...d.volatility.monthly.map((m) => m.pctOfAvg))}% of average. At ${d.lives.toLocaleString()} lives, the estimated chance of exceeding a ${c.aggregate.corridor}% corridor is ${aggProb < 0.0001 ? "< 0.01%" : `${(aggProb * 100).toFixed(2)}%`}, so aggregate cover isn't worth its premium. Level-funding is aimed at groups under ~500 lives.`
    ),
    pbm: result(
      "pbm", c.pbm.on, c.pbm.fee, rxSavings, 0, rxSavings > c.pbm.fee,
      `Pharmacy isn't in this claims data, so Rx spend is an input. ${c.pbm.savingsPct}% savings from formulary management and rebate pass-through on $${c.pbm.rxPmpm} PMPM of Rx comes to $${rxSavings.toFixed(2)} PMPM. Integrated medical + Rx data also feeds care management.`
    ),
    navigation: result(
      "navigation", c.navigation.on, c.navigation.fee, steerSavings, 0, steerSavings > c.navigation.fee,
      `${d.steerage.pct}% of provider spend is excess cost at high-cost providers (above the national 75th percentile). Steering ${c.navigation.capture}% of it to median-cost providers saves $${steerSavings.toFixed(2)} PMPM. Includes virtual primary/urgent care and behavioral health access.`
    ),
    analytics: result(
      "analytics", c.analytics.on, c.analytics.fee, 0, 0, true,
      "Claims reporting, cost-driver tracking and transparency tools (the Utilization, Costs, Quality and Underwriting views in this app), for ongoing plan-design decisions."
    ),
  };
}

export type Summary = {
  claims: number;
  networkUplift: number;
  rx: number;
  savings: number;
  fees: number;
  stopLossPremium: number;
  reimbursed: number;
  total: number;
  netValue: number; // all selected optional services, incl. network value
  networkValue: number; // avoided billed charges (already in claims)
  serviceValue: number; // netValue excluding the network
};

// Total plan cost PMPM for a configuration.
export function summarize(
  d: Employer,
  c: Config,
  r: Record<ProductId, ProductResult>
): Summary {
  const on = Object.values(r).filter((p) => p.on);
  const networkUplift = c.network.on ? 0 : r.network.savings;
  const savings = on
    .filter((p) => p.id === "pbm" || p.id === "navigation")
    .reduce((s, p) => s + p.savings, 0);
  const stopLossPremium = on
    .filter((p) => p.id === "specific" || p.id === "aggregate")
    .reduce((s, p) => s + p.fees, 0);
  const fees = on
    .filter((p) => p.id !== "specific" && p.id !== "aggregate")
    .reduce((s, p) => s + p.fees, 0);
  const reimbursed = on.reduce((s, p) => s + p.reimbursed, 0);
  const total =
    d.pmpm + networkUplift + c.pbm.rxPmpm - savings + fees + stopLossPremium - reimbursed;
  const netValue = on.filter((p) => p.id !== "aso").reduce((s, p) => s + p.net, 0);
  const networkValue = c.network.on ? r.network.net : 0;
  return {
    claims: d.pmpm,
    networkUplift,
    rx: c.pbm.rxPmpm,
    savings,
    fees,
    stopLossPremium,
    reimbursed,
    total,
    netValue,
    networkValue,
    serviceValue: netValue - networkValue,
  };
}

export function applyRecommendations(c: Config, r: Record<ProductId, ProductResult>, d: Employer): Config {
  return {
    ...c,
    network: { ...c.network, on: r.network.recommended },
    specific: { ...c.specific, on: true, deductible: d.stopLoss.recommendedDeductible },
    aggregate: { ...c.aggregate, on: r.aggregate.recommended },
    pbm: { ...c.pbm, on: r.pbm.recommended },
    navigation: { ...c.navigation, on: r.navigation.recommended },
    analytics: { ...c.analytics, on: true },
  };
}
