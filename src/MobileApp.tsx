import { useState } from "react";
import { Sparkles } from "lucide-react";
import GeniePanel from "./components/GeniePanel";
import KpiCard from "./components/KpiCard";
import MobileNav from "./components/MobileNav";
import { api } from "./lib/api";
import { useApi } from "./lib/useApi";
import Costs from "./views/Costs";
import EmployerGroup from "./views/EmployerGroup";
import Overview from "./views/Overview";
import Quality from "./views/Quality";
import Underwriting from "./views/Underwriting";
import Utilization from "./views/Utilization";
import type { MobileView as View } from "./App";

const TITLES: Record<View, string> = {
  overview: "Plan Overview",
  utilization: "Utilization",
  costs: "Costs",
  quality: "Quality",
  underwriting: "Underwriting",
  employer: "Employer Group",
};

// Phone-optimized shell served at /mobile. Reuses the same data views as the
// desktop app, but swaps the fixed sidebar for a bottom tab bar, a compact top
// bar, and a full-screen Genie sheet. The views already collapse to a single
// column at narrow widths, so they render as-is.
export default function MobileApp() {
  const [view, setView] = useState<View>("overview");
  const [genieOpen, setGenieOpen] = useState(false);
  const { data: meta } = useApi(api.meta);
  const { data: kpis, loading } = useApi(api.kpis);

  return (
    <div className="min-h-screen bg-oat-light">
      {/* Compact top bar */}
      <header className="sticky top-0 z-30 border-b border-oat-medium bg-navy-900 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] text-white">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-lava text-sm font-bold">
              M
            </div>
            <div className="leading-tight">
              <div className="text-sm font-semibold">
                {meta?.plan ?? "Meridian Health Plan"}
              </div>
              <div className="text-[11px] text-white/50">
                {meta
                  ? `${meta.members.toLocaleString()} members · ${meta.asOf}`
                  : "Loading…"}
              </div>
            </div>
          </div>
          <button
            onClick={() => setGenieOpen(true)}
            aria-label="Ask Genie"
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 text-white active:bg-lava"
          >
            <Sparkles size={18} />
          </button>
        </div>
        <h1 className="mt-3 text-lg font-bold">{TITLES[view]}</h1>
      </header>

      <main className="px-4 pb-24 pt-4">
        {/* KPI strip — two-up on phones */}
        <div className="mb-5 grid grid-cols-2 gap-3">
          {loading
            ? Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="card h-[104px] animate-pulse bg-oat-light"
                />
              ))
            : (kpis ?? []).map((kpi) => <KpiCard key={kpi.id} kpi={kpi} />)}
        </div>

        {view === "overview" && <Overview />}
        {view === "utilization" && <Utilization />}
        {view === "costs" && <Costs />}
        {view === "quality" && <Quality />}
        {view === "underwriting" && <Underwriting />}
        {view === "employer" && <EmployerGroup />}
      </main>

      <MobileNav view={view} setView={setView} />

      {genieOpen && (
        <GeniePanel variant="mobile" onClose={() => setGenieOpen(false)} />
      )}
    </div>
  );
}
