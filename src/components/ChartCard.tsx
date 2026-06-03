import type { ReactNode } from "react";

export default function ChartCard({
  title,
  subtitle,
  children,
  className = "",
  loading = false,
  error = null,
  height = 300,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  className?: string;
  loading?: boolean;
  error?: string | null;
  height?: number;
}) {
  return (
    <div className={`card flex flex-col ${className}`}>
      <div className="mb-4">
        <h3 className="text-base font-semibold text-navy-900">{title}</h3>
        {subtitle && <p className="text-sm text-slate">{subtitle}</p>}
      </div>
      <div className="flex-1">
        {loading ? (
          <div
            className="flex animate-pulse items-center justify-center rounded-lg bg-oat-light text-sm text-slate"
            style={{ height }}
          >
            Loading…
          </div>
        ) : error ? (
          <div
            className="flex items-center justify-center rounded-lg bg-lava/5 text-sm text-lava-700"
            style={{ height }}
          >
            {error}
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  );
}
