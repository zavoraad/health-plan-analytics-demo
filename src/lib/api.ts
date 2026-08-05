// API client + types. Everything comes from the FastAPI backend, which runs
// cached aggregate queries against cost_percentile_reference.

export type Meta = { plan: string; segment: string };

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
    peerRatio: number;
    tier: string;
  };
  services: ProviderService[];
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
