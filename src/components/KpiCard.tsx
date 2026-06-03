import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import type { Kpi } from "../lib/api";

export default function KpiCard({ kpi }: { kpi: Kpi }) {
  const rising = kpi.delta >= 0;
  // "good" if the movement direction matches the metric's desired direction
  const isGood =
    (kpi.goodDirection === "up" && rising) ||
    (kpi.goodDirection === "down" && !rising);

  const Arrow = rising ? ArrowUpRight : ArrowDownRight;

  return (
    <div className="card flex flex-col gap-2">
      <span className="card-title">{kpi.label}</span>
      <span className="text-3xl font-bold tracking-tight text-navy-900">
        {kpi.value}
      </span>
      <div className="flex items-center gap-1.5 text-sm">
        <span
          className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-semibold ${
            isGood ? "bg-green/10 text-green" : "bg-lava/10 text-lava-700"
          }`}
        >
          <Arrow size={14} strokeWidth={2.5} />
          {Math.abs(kpi.delta).toFixed(1)}%
        </span>
        <span className="text-slate">{kpi.deltaLabel}</span>
      </div>
    </div>
  );
}
