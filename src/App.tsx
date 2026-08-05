import { useState } from "react";
import Shell from "./components/Shell";
import Dashboard from "./views/Dashboard";
import Genie from "./views/Genie";
import Siu from "./views/Siu";
import type { RateKind } from "./lib/api";

export type Page = "dashboard" | "siu" | "genie";

const TITLES: Record<Page, { title: string; subtitle: string }> = {
  dashboard: {
    title: "FWA Dashboard",
    subtitle: "Fraud, Waste & Abuse detection overview",
  },
  siu: {
    title: "SIU Workbench",
    subtitle: "Special Investigations Unit · provider cost benchmarking",
  },
  genie: {
    title: "Ask Genie",
    subtitle: "Ask questions about claims and fraud in natural language",
  },
};

export default function App() {
  const [page, setPage] = useState<Page>("dashboard");
  // Benchmark basis is shared across both pages so a drill-down keeps context.
  const [rate, setRate] = useState<RateKind>("procedure");
  const [handoff, setHandoff] = useState<string | null>(null);

  // "Investigate" on the dashboard jumps to SIU with that provider preloaded.
  const inspect = (provider: string) => {
    setHandoff(provider);
    setPage("siu");
  };

  return (
    <Shell
      page={page}
      setPage={setPage}
      title={TITLES[page].title}
      subtitle={TITLES[page].subtitle}
    >
      {page === "dashboard" && (
        <Dashboard rate={rate} setRate={setRate} onInspect={inspect} />
      )}
      {page === "siu" && (
        <Siu
          rate={rate}
          setRate={setRate}
          handoff={handoff}
          clearHandoff={() => setHandoff(null)}
        />
      )}
      {page === "genie" && <Genie />}
    </Shell>
  );
}
