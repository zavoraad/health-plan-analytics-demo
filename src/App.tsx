import { useState } from "react";
import Header from "./components/Header";
import GeniePanel from "./components/GeniePanel";
import KpiCard from "./components/KpiCard";
import Sidebar from "./components/Sidebar";
import { api } from "./lib/api";
import { useApi } from "./lib/useApi";
import Costs from "./views/Costs";
import EmployerGroup from "./views/EmployerGroup";
import Fwa from "./views/Fwa";
import Overview from "./views/Overview";
import Quality from "./views/Quality";
import Underwriting from "./views/Underwriting";
import Utilization from "./views/Utilization";

export type View =
  | "overview"
  | "utilization"
  | "costs"
  | "quality"
  | "underwriting"
  | "employer"
  | "fwa";
// The /mobile shell shows the analytics views only; the FWA workbench is desktop-only.
export type MobileView = Exclude<View, "fwa">;

const TITLES: Record<View, string> = {
  overview: "Plan Overview",
  utilization: "Utilization",
  costs: "Costs",
  quality: "Quality",
  underwriting: "Underwriting",
  employer: "Employer Group · Self-Insured Proposal",
  fwa: "Fraud, Waste & Abuse",
};

export default function App() {
  const [view, setView] = useState<View>("overview");
  const [genieOpen, setGenieOpen] = useState(false);
  const { data: kpis, loading } = useApi(api.kpis);
  // The FWA tab has its own provider-benchmark KPIs, so the plan-level strip
  // is hidden there.
  const showKpis = view !== "fwa";

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar
        view={view}
        setView={setView}
        genieOpen={genieOpen}
        setGenieOpen={setGenieOpen}
      />

      <div className="flex flex-1 flex-col overflow-hidden">
        <Header title={TITLES[view]} />

        <main className="flex-1 overflow-y-auto p-8">
          {/* KPI strip shows on the analytics views for at-a-glance context */}
          {showKpis && (
          <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
            {loading
              ? Array.from({ length: 5 }).map((_, i) => (
                  <div
                    key={i}
                    className="card h-[104px] animate-pulse bg-oat-light"
                  />
                ))
              : (kpis ?? []).map((kpi) => <KpiCard key={kpi.id} kpi={kpi} />)}
          </div>
          )}

          {view === "overview" && <Overview />}
          {view === "utilization" && <Utilization />}
          {view === "costs" && <Costs />}
          {view === "quality" && <Quality />}
          {view === "underwriting" && <Underwriting />}
          {view === "employer" && <EmployerGroup />}
          {view === "fwa" && <Fwa />}
        </main>
      </div>

      {genieOpen && <GeniePanel onClose={() => setGenieOpen(false)} />}
    </div>
  );
}
