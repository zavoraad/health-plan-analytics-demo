// Compact money for KPI tiles / axes ($3.2B, $108M, $8.7K).
export function money(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e9) return `$${(n / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
}

// Exact money for table cells, where precision matters more than width.
export function usd(n: number): string {
  return n >= 1000
    ? `$${Math.round(n).toLocaleString()}`
    : `$${n.toFixed(2).replace(/\.00$/, "")}`;
}

export function compact(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return n.toLocaleString();
}
