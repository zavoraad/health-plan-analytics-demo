// API client + types. All data comes from the FastAPI backend, which runs
// cached aggregate queries against the claims catalog.
//
// Analytics views: meta, kpis, overview, utilization, costs, quality.
// FWA tab: dashboard + siu* (cost_percentile_reference benchmarking).

export type Kpi = {
  id: string;
  label: string;
  value: string;
  delta: number;
  deltaLabel: string;
  goodDirection: "up" | "down";
};

export type Meta = {
  plan: string;
  segment: string;
  asOf: string;
  members: number;
};

export type Slice = { name: string; value: number; color: string };

export type Overview = {
  pmpmTrend: { month: string; total: number }[];
  costMix: Slice[];
  inpatientTrend: { month: string; per1000: number }[];
  readmitTrend: { month: string; rate: number }[];
};

export type Utilization = {
  trend: {
    month: string;
    inpatient: number;
    outpatient: number;
    professional: number;
  }[];
  byCategory: { category: string; claims: number }[];
};

export type Costs = {
  trend: {
    month: string;
    inpatient: number;
    outpatient: number;
    professional: number;
  }[];
  mix: Slice[];
  drivers: { condition: string; pmpm: number; share: number }[];
};

export type Quality = {
  denialReasons: { measure: string; n: number }[];
  denialTrend: { month: string; denialRate: number }[];
  alosTrend: { month: string; alos: number }[];
};

export type Underwriting = {
  members: number;
  experiencePmpm: number;
  ageCurve: { band: string; male?: number; female?: number }[];
  ageTable: { band: string; members: number; pmpm: number; factor: number }[];
  sexFactors: { male?: number; female?: number };
  esrd: { members: number; share: number; pmpm: number; nonPmpm: number; factor: number };
  pareto: {
    curve: { pct: number; members: number; spend: number }[];
    marks: { top: number; spend: number }[];
    zeroClaimShare: number;
  };
  risk: {
    tiers: { tier: string; memberShare: number; costShare: number; avgScore: number; members: number }[];
    avgScore: number;
  };
  cohorts: { id: string; members: number; prevalence: number; pmpm: number; costShare: number }[];
};

export type Employer = {
  lives: number;
  annualClaims: number;
  pmpm: number;
  claimantsOver50k: number;
  claimantsOver100k: number;
  stopLoss: {
    annualClaims: number;
    maxClaim: number;
    recommendedDeductible: number;
    tiers: { deductible: number; claimants: number; excess: number; excessPct: number; excessPmpm: number }[];
  };
  volatility: {
    monthly: { month: string; claims: number; pctOfAvg: number }[];
    monthlyCv: number;
    annualCv: number;
  };
  steerage: { pct: number; byType: { type: string; pct: number }[] };
};

// --- FWA tab ------------------------------------------------------------

export type RateKind = "drg" | "procedure";

export type Dashboard = {
  rate: string;
  kpis: {
    providers: number;
    codeRows: number;
    claims: number;
    cost: number;
    aboveP75: number;
    aboveP75Pct: number;
    excessCost: number;
  };
  tiers: {
    tier: string;
    providers: number;
    cost: number;
    color: string;
    share: number;
  }[];
  topCodes: {
    code: string;
    providers: number;
    claims: number;
    excess: number;
    // DRG only — procedure codes have no description table in this catalog.
    description: string | null;
  }[];
  outliers: {
    provider: string;
    codes: number;
    claims: number;
    cost: number;
    hot: number;
    hotShare: number;
    avgCost: number;
    nationalAvgCost: number;
    peerRatio: number;
    variancePct: number | null;
    tier: string;
  }[];
};

export type ProviderHit = {
  provider: string;
  claims: number;
  totalCost: number;
  codes: number;
};

export type ProviderService = {
  code: string;
  description: string | null;
  excess: number;
  claims: number;
  avgCost: number;
  totalCost: number;
  nationalAvgCost: number;
  nationalMedianCost: number;
  nationalP25: number;
  nationalP75: number;
  nationalClaimCount: number;
  variancePct: number | null;
  aboveP75: boolean;
};

export type ProviderDetail = {
  provider: string;
  rate: string;
  summary: {
    codeCount: number;
    totalClaims: number;
    totalCost: number;
    avgCostPerClaim: number;
    codesAboveNational: number;
    codesAboveP75: number;
    excessCost: number;
    excessSharePct: number;
    peerRatio: number;
    tier: string;
  };
  services: ProviderService[];
};

export type ProviderClaims = {
  provider: string;
  total: number;
  shown: number;
  truncated: boolean;
  totalAllowed: number;
  claims: {
    claimId: string;
    memberId: string;
    source: string;
    serviceDate: string | null;
    lines: number;
    allowed: number;
    deniedLines: number;
    drgCode: string | null;
  }[];
};

export type ProviderMemberList = {
  provider: string;
  total: number;
  shown: number;
  truncated: boolean;
  summary: {
    members: number;
    scored: number;
    avgRisk: number | null;
    medianRisk: number | null;
    highRisk: number;
    lowRisk: number;
  };
  members: {
    memberId: string;
    claims: number;
    allowed: number;
    sex: string | null;
    race: string | null;
    state: string | null;
    age: number | null;
    deceased: boolean;
    esrd: boolean;
    riskScore: number | null;
    totalAllowed: number | null;
  }[];
};

export type ProviderAnalysis = {
  provider: string;
  rate: string;
  summary: string[];
  findings: string[];
  recommendations: string[];
  savingsOpportunity: number;
};

export type ProviderLetter = {
  provider: string;
  rate: string;
  generatedOn: string;
  letter: string;
};

export type GenieTable = { columns: string[]; rows: (string | number | null)[][] };
export type GenieResponse = {
  conversation_id: string;
  message_id: string;
  text: string;
  table: GenieTable | null;
};

async function getJSON<T>(path: string): Promise<T> {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path} → ${res.status}`);
  return res.json();
}

export const api = {
  meta: () => getJSON<Meta>("/api/meta"),
  kpis: () => getJSON<Kpi[]>("/api/kpis"),
  overview: () => getJSON<Overview>("/api/overview"),
  utilization: () => getJSON<Utilization>("/api/utilization"),
  costs: () => getJSON<Costs>("/api/costs"),
  quality: () => getJSON<Quality>("/api/quality"),
  underwriting: () => getJSON<Underwriting>("/api/underwriting"),
  employer: () => getJSON<Employer>("/api/employer"),

  // --- FWA tab ---
  dashboard: (rate: RateKind) =>
    getJSON<Dashboard>(`/api/dashboard?rate=${rate}`),
  siuProviders: (q: string, rate: string) =>
    getJSON<{ providers: ProviderHit[] }>(
      `/api/siu/providers?q=${encodeURIComponent(q)}&rate=${rate}`
    ),
  siuProvider: (provider: string, rate: string) =>
    getJSON<ProviderDetail>(
      `/api/siu/provider/${encodeURIComponent(provider)}?rate=${rate}`
    ),
  siuClaims: (provider: string) =>
    getJSON<ProviderClaims>(
      `/api/siu/provider/${encodeURIComponent(provider)}/claims`
    ),
  siuMemberList: (provider: string) =>
    getJSON<ProviderMemberList>(
      `/api/siu/provider/${encodeURIComponent(provider)}/member-list`
    ),
  siuAnalysis: (provider: string, rate: string) =>
    getJSON<ProviderAnalysis>(
      `/api/siu/provider/${encodeURIComponent(provider)}/analysis?rate=${rate}`
    ),
  siuProviderGenie: async (
    provider: string,
    message: string,
    conversationId?: string
  ): Promise<GenieResponse> => {
    const res = await fetch(
      `/api/siu/provider/${encodeURIComponent(provider)}/genie`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, conversation_id: conversationId }),
      }
    );
    if (!res.ok) throw new Error(`Genie error ${res.status}`);
    return res.json();
  },
  siuLetter: (provider: string, rate: string) =>
    getJSON<ProviderLetter>(
      `/api/siu/provider/${encodeURIComponent(provider)}/letter?rate=${rate}`
    ),

  genieAsk: async (
    message: string,
    conversationId?: string
  ): Promise<GenieResponse> => {
    const res = await fetch("/api/genie/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, conversation_id: conversationId }),
    });
    if (!res.ok) throw new Error(`Genie error ${res.status}`);
    return res.json();
  },
};
