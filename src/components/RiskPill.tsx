const STYLES: Record<string, string> = {
  High: "bg-risk-high/10 text-risk-high",
  Medium: "bg-risk-med/10 text-risk-med",
  Low: "bg-risk-low/10 text-risk-low",
};

export default function RiskPill({ tier }: { tier: string }) {
  return <span className={`pill ${STYLES[tier] ?? STYLES.Low}`}>{tier}</span>;
}
