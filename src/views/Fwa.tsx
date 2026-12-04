import { useState } from "react";
import { LayoutDashboard, ShieldAlert } from "lucide-react";
import type { RateKind } from "../lib/api";
import FwaDashboard from "./FwaDashboard";
import FwaSiu from "./FwaSiu";

export type FwaPage = "dashboard" | "siu";

const TABS: { id: FwaPage; label: string; hint: string; icon: typeof ShieldAlert }[] = [
  {
    id: "dashboard",
    label: "FWA Dashboard",
    hint: "Plan-wide cost outliers vs. national benchmarks",
    icon: LayoutDashboard,
  },
  {
    id: "siu",
    label: "SIU Workbench",
    hint: "Drill into one provider's codes, claims and members",
    icon: ShieldAlert,
  },
];

// Fraud, Waste & Abuse tab: one top-level nav item in the main app that
// opens two sub-pages. "Investigate" on the dashboard drills into the SIU
// workbench with that provider preloaded.
export default function Fwa() {
  const [page, setPage] = useState<FwaPage>("dashboard");
  // Benchmark basis is shared across both sub-pages so a drill-down keeps context.
  const [rate, setRate] = useState<RateKind>("procedure");
  const [handoff, setHandoff] = useState<string | null>(null);

  const inspect = (provider: string) => {
    setHandoff(provider);
    setPage("siu");
  };

  return (
    <div className="flex flex-col gap-6">
      <div
        role="tablist"
        aria-label="Fraud, Waste & Abuse"
        className="flex flex-wrap gap-2 border-b border-oat-medium"
      >
        {TABS.map(({ id, label, hint, icon: Icon }) => {
          const active = page === id;
          return (
            <button
              key={id}
              role="tab"
              aria-selected={active}
              title={hint}
              onClick={() => setPage(id)}
              className={`-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${
                active
                  ? "border-lava text-navy-900"
                  : "border-transparent text-slate hover:text-navy-900"
              }`}
            >
              <Icon size={16} />
              {label}
            </button>
          );
        })}
      </div>

      {page === "dashboard" && (
        <FwaDashboard rate={rate} setRate={setRate} onInspect={inspect} />
      )}
      {page === "siu" && (
        <FwaSiu
          rate={rate}
          setRate={setRate}
          handoff={handoff}
          clearHandoff={() => setHandoff(null)}
        />
      )}
    </div>
  );
}
