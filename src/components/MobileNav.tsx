import {
  Activity,
  Building2,
  DollarSign,
  HeartPulse,
  LayoutDashboard,
  ShieldCheck,
} from "lucide-react";
import type { MobileView as View } from "../App";

const NAV: { id: View; label: string; icon: typeof Activity }[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "utilization", label: "Use", icon: Activity },
  { id: "costs", label: "Costs", icon: DollarSign },
  { id: "quality", label: "Quality", icon: HeartPulse },
  { id: "underwriting", label: "Rating", icon: ShieldCheck },
  { id: "employer", label: "Employer", icon: Building2 },
];

// Fixed bottom tab bar — the mobile equivalent of the desktop Sidebar.
export default function MobileNav({
  view,
  setView,
}: {
  view: View;
  setView: (v: View) => void;
}) {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-6 border-t border-oat-medium bg-white pb-[env(safe-area-inset-bottom)]">
      {NAV.map(({ id, label, icon: Icon }) => {
        const active = view === id;
        return (
          <button
            key={id}
            onClick={() => setView(id)}
            className={`flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium transition-colors ${
              active ? "text-lava" : "text-slate"
            }`}
          >
            <Icon size={20} strokeWidth={active ? 2.5 : 2} />
            {label}
          </button>
        );
      })}
    </nav>
  );
}
