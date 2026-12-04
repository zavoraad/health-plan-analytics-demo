import {
  Activity,
  Building2,
  DollarSign,
  HeartPulse,
  LayoutDashboard,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { View } from "../App";

const NAV: { id: View; label: string; icon: typeof Activity }[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "utilization", label: "Utilization", icon: Activity },
  { id: "costs", label: "Costs", icon: DollarSign },
  { id: "quality", label: "Quality", icon: HeartPulse },
  { id: "underwriting", label: "Underwriting", icon: ShieldCheck },
  { id: "employer", label: "Employer Group", icon: Building2 },
  { id: "fwa", label: "Fraud, Waste & Abuse", icon: ShieldAlert },
];

export default function Sidebar({
  view,
  setView,
  genieOpen,
  setGenieOpen,
}: {
  view: View;
  setView: (v: View) => void;
  genieOpen: boolean;
  setGenieOpen: (o: boolean) => void;
}) {
  return (
    <aside className="flex w-60 flex-col bg-navy-900 px-4 py-6 text-white">
      <div className="mb-8 flex items-center gap-2 px-2">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-lava font-bold">
          M
        </div>
        <div className="leading-tight">
          <div className="text-sm font-semibold">Meridian</div>
          <div className="text-xs text-white/50">Health Analytics</div>
        </div>
      </div>

      <nav className="flex flex-col gap-1">
        {NAV.map(({ id, label, icon: Icon }) => {
          const active = view === id;
          return (
            <button
              key={id}
              onClick={() => setView(id)}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                active
                  ? "bg-white/10 text-white"
                  : "text-white/60 hover:bg-white/5 hover:text-white"
              }`}
            >
              <Icon size={18} />
              {label}
            </button>
          );
        })}
      </nav>

      <div className="mt-auto">
        <button
          onClick={() => setGenieOpen(!genieOpen)}
          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
            genieOpen
              ? "bg-lava text-white"
              : "bg-white/5 text-white/80 hover:bg-white/10"
          }`}
        >
          <Sparkles size={18} />
          Ask Genie
        </button>
        <p className="mt-3 px-1 text-[11px] leading-snug text-white/40">
          Live data · hls_healthcare.aaron_zavora_claims_demo · CMS DE-SynPUF
          claims (2009).
        </p>
      </div>
    </aside>
  );
}
