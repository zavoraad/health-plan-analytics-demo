// Underwriting reconfiguration models: care management ROI by disease cohort
// and commercial plan-design pricing. Pure functions. Cohort sizes and cost
// come from /api/underwriting; program and plan factors are illustrative
// assumptions the user edits in the UI.

export type Cohort = {
  id: string;
  members: number;
  prevalence: number;
  pmpm: number;
  costShare: number;
};

// --- Care management ---------------------------------------------------------
export type Program = {
  id: string; // cohort id
  on: boolean;
  engagement: number; // % of cohort enrolled & engaged
  cost: number; // $ per engaged member per month (PEMPM)
  reduction: number; // % reduction in engaged members' medical cost
};

export const PROGRAM_INFO: Record<string, { cohort: string; program: string }> = {
  cancer: { cohort: "Cancer", program: "Oncology case management" },
  ckd: { cohort: "Chronic kidney disease", program: "Kidney care / dialysis avoidance" },
  chf: { cohort: "Heart failure", program: "HF remote monitoring + transitions" },
  copd: { cohort: "COPD", program: "Pulmonary disease management" },
  diabetes: { cohort: "Diabetes", program: "Diabetes self-management + CGM" },
  cad: { cohort: "Coronary artery disease", program: "Cardiac risk management" },
  behavioral: { cohort: "Behavioral health", program: "Collaborative care (BH integration)" },
  asthma: { cohort: "Asthma", program: "Asthma action plans" },
  hypertension: { cohort: "Hypertension", program: "BP control / remote monitoring" },
  none: { cohort: "No chronic condition", program: "Wellness & prevention" },
};

// Illustrative defaults: engagement %, PEMPM cost, cost reduction %.
// Illustrative defaults: engagement %, PEMPM cost, cost reduction %.
// Break-even needs cost <= cohort PMPM × reduction, so ROI varies by cohort
// acuity: high-cost cohorts (CKD, cancer, HF) clear it easily, and
// hypertension and wellness don't on a 1-year medical-cost view.
const PROGRAM_DEFAULTS: Record<string, [number, number, number]> = {
  cancer: [20, 60, 10],
  ckd: [30, 150, 10],
  chf: [35, 85, 12],
  copd: [30, 50, 9],
  diabetes: [35, 40, 8],
  cad: [25, 35, 6],
  behavioral: [30, 45, 9],
  asthma: [30, 25, 8],
  hypertension: [25, 20, 4],
  none: [10, 5, 1],
};

export function defaultPrograms(cohorts: Cohort[]): Program[] {
  return cohorts.map((c) => {
    const [engagement, cost, reduction] = PROGRAM_DEFAULTS[c.id] ?? [20, 50, 5];
    return { id: c.id, on: c.id !== "none", engagement, cost, reduction };
  });
}

export type ProgramResult = {
  id: string;
  engaged: number;
  investment: number; // annual $
  savings: number; // annual $
  net: number;
  roi: number; // savings ÷ investment
};

export function evaluateProgram(c: Cohort, p: Program): ProgramResult {
  const engaged = c.members * (p.engagement / 100);
  const investment = engaged * p.cost * 12;
  const savings = engaged * c.pmpm * (p.reduction / 100) * 12;
  return {
    id: c.id,
    engaged,
    investment,
    savings,
    net: savings - investment,
    roi: investment ? savings / investment : 0,
  };
}

export type CareSummary = {
  results: Record<string, ProgramResult>;
  investment: number;
  savings: number;
  net: number;
  roi: number;
  netPmpm: number; // book-level net savings PMPM (positive = saves money)
};

export function evaluateCare(cohorts: Cohort[], programs: Program[], lives: number): CareSummary {
  const results: Record<string, ProgramResult> = {};
  let investment = 0;
  let savings = 0;
  for (const c of cohorts) {
    const p = programs.find((x) => x.id === c.id);
    if (!p) continue;
    const r = evaluateProgram(c, p);
    results[c.id] = r;
    if (p.on) {
      investment += r.investment;
      savings += r.savings;
    }
  }
  const net = savings - investment;
  return {
    results,
    investment,
    savings,
    net,
    roi: investment ? savings / investment : 0,
    netPmpm: lives ? net / lives / 12 : 0,
  };
}

// --- Plan designs -------------------------------------------------------------
export type PlanDesign = {
  id: string;
  name: string;
  features: string;
  utilization: number; // managed-care utilization factor vs PPO
  unitCost: number; // network unit-cost factor vs PPO
  av: number; // actuarial value: share of allowed paid by the plan (%)
};

export const DEFAULT_PLANS: PlanDesign[] = [
  { id: "hmo", name: "HMO", features: "Narrow network · PCP gatekeeper & referrals · no out-of-network", utilization: 0.9, unitCost: 0.93, av: 85 },
  { id: "epo", name: "EPO", features: "Exclusive network · no referrals · no out-of-network", utilization: 0.95, unitCost: 0.95, av: 82 },
  { id: "pos", name: "POS", features: "PCP & referrals · out-of-network at higher cost share", utilization: 0.94, unitCost: 0.97, av: 82 },
  { id: "ppo", name: "PPO", features: "Broad network · no referrals · out-of-network covered", utilization: 1.0, unitCost: 1.0, av: 80 },
  { id: "hdhp", name: "HDHP / HSA", features: "PPO network · high deductible · HSA-eligible", utilization: 0.93, unitCost: 1.0, av: 65 },
];

export type PlanPrice = {
  id: string;
  allowed: number; // expected allowed PMPM for this design
  premium: number; // plan premium PMPM
  memberCost: number; // member cost share PMPM
};

// basePmpm: projected allowed PMPM at PPO-equivalent design (after care mgmt).
export function pricePlan(basePmpm: number, plan: PlanDesign, lossRatio: number): PlanPrice {
  const allowed = basePmpm * plan.utilization * plan.unitCost;
  const planPaid = allowed * (plan.av / 100);
  return {
    id: plan.id,
    allowed,
    premium: planPaid / (lossRatio / 100),
    memberCost: allowed - planPaid,
  };
}
