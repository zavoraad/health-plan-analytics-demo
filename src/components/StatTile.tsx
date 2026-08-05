import type { LucideIcon } from "lucide-react";

// KPI tile: tinted icon chip, 34px/800 figure, label + caption underneath.
export default function StatTile({
  icon: Icon,
  tint,
  value,
  label,
  caption,
  loading = false,
}: {
  icon: LucideIcon;
  tint: string; // tailwind text color class for the icon
  value: string;
  label: string;
  caption?: string;
  loading?: boolean;
}) {
  return (
    <div className="card">
      <div className={`mb-3 inline-flex rounded-xl bg-canvas p-2.5 ${tint}`}>
        <Icon size={20} strokeWidth={2.2} />
      </div>
      {loading ? (
        <div className="h-[41px] w-24 animate-pulse rounded bg-canvas" />
      ) : (
        <div className="text-[34px] font-extrabold leading-none text-ink">
          {value}
        </div>
      )}
      <div className="mt-2 text-sm font-semibold text-ink">{label}</div>
      {caption && <div className="text-xs text-muted">{caption}</div>}
    </div>
  );
}
