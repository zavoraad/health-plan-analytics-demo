import type { ReactNode } from "react";
import { LayoutDashboard, Shield, ShieldAlert, Sparkles } from "lucide-react";
import type { Page } from "../App";

const NAV: { id: Page; label: string; icon: typeof Shield }[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "siu", label: "SIU Workbench", icon: ShieldAlert },
];

// App chrome: dark gradient rail + light content area, matching the FWA Shield
// reference layout (260px rail, pill-shaped active nav item).
export default function Shell({
  page,
  setPage,
  title,
  subtitle,
  onGenie,
  children,
}: {
  page: Page;
  setPage: (p: Page) => void;
  title: string;
  subtitle: string;
  onGenie: () => void;
  children: ReactNode;
}) {
  return (
    <div className="flex h-screen overflow-hidden">
      <aside className="flex w-[260px] shrink-0 flex-col bg-gradient-to-b from-rail-from to-rail-to text-white">
        <div className="flex items-center gap-3 px-5 py-6">
          <Shield size={30} className="text-rail-accent" strokeWidth={2.2} />
          <div className="leading-tight">
            <div className="text-[17px] font-bold">FWA Shield</div>
            <div className="text-xs text-white/55">Meridian Health Plan</div>
          </div>
        </div>

        <nav className="mt-2 flex flex-col gap-1 px-3">
          {NAV.map(({ id, label, icon: Icon }) => {
            const active = page === id;
            return (
              <button
                key={id}
                onClick={() => setPage(id)}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 rounded-full px-4 py-3 text-[15px] transition-colors ${
                  active
                    ? "bg-rail-accent/[0.15] font-semibold text-white"
                    : "text-white/70 hover:bg-white/5 hover:text-white"
                }`}
              >
                <Icon size={20} />
                {label}
              </button>
            );
          })}
          <button
            onClick={onGenie}
            className="flex items-center gap-3 rounded-full px-4 py-3 text-[15px] text-white/70 transition-colors hover:bg-white/5 hover:text-white"
          >
            <Sparkles size={20} />
            Ask Genie
          </button>
        </nav>

        <div className="mt-auto px-5 py-5 text-[11px] leading-relaxed text-white/35">
          FWA Detection System v1.0
          <br />
          Powered by Databricks
        </div>
      </aside>

      <div className="flex flex-1 flex-col overflow-hidden">
        <header className="shrink-0 border-b border-black/[0.08] bg-white px-8 py-4">
          <h1 className="text-[26px] font-bold leading-tight text-ink">{title}</h1>
          <p className="text-sm text-muted">{subtitle}</p>
        </header>
        <main className="flex-1 overflow-y-auto p-6">{children}</main>
      </div>
    </div>
  );
}
