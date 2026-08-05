import { useState } from "react";
import GeniePanel from "./components/GeniePanel";
import Shell from "./components/Shell";
import Dashboard from "./views/Dashboard";
import Siu from "./views/Siu";
import type { RateKind } from "./lib/api";

export type Page = "dashboard" | "siu";

const TITLES: Record<Page, { title: string; subtitle: string }> = {
  dashboard: {
    title: "FWA Dashboard",
    subtitle: "Fraud, Waste & Abuse detection overview",
  },
  siu: {
    title: "SIU Workbench",
    subtitle: "Special Investigations Unit · provider cost benchmarking",
  },
};

export default function App() {
  const [page, setPage] = useState<Page>("dashboard");
  const [genieOpen, setGenieOpen] = useState(false);
  // Benchmark basis is shared across both pages so a drill-down keeps context.
  const [rate, setRate] = useState<RateKind>("procedure");
  const [handoff, setHandoff] = useState<string | null>(null);

  // "Investigate" on the dashboard jumps to SIU with that provider preloaded.
  const inspect = (provider: string) => {
    setHandoff(provider);
    setPage("siu");
  };

  return (
    <>
      <Shell
        page={page}
        setPage={setPage}
        title={TITLES[page].title}
        subtitle={TITLES[page].subtitle}
        onGenie={() => setGenieOpen(true)}
      >
        {page === "dashboard" ? (
          <Dashboard rate={rate} setRate={setRate} onInspect={inspect} />
        ) : (
          <Siu
            rate={rate}
            setRate={setRate}
            handoff={handoff}
            clearHandoff={() => setHandoff(null)}
          />
        )}
      </Shell>

      {genieOpen && <GeniePanel onClose={() => setGenieOpen(false)} />}
    </>
  );
}
