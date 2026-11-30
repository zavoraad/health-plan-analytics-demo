// API client + types. All data comes from the FastAPI backend, which runs
// cached aggregate queries against the claims catalog.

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
