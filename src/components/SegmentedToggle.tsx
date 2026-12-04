// Reusable segmented control. Generic over the option id so callers keep their
// own union types (e.g. SiuEntity) instead of widening to string.
export default function SegmentedToggle<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { id: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div>
      <div className="mb-2 text-xs font-bold uppercase tracking-[0.08em] text-muted">
        {label}
      </div>
      <div
        role="radiogroup"
        aria-label={label}
        className="inline-flex rounded-full border border-black/[0.08] bg-canvas p-1"
      >
        {options.map(({ id, label: optLabel }) => {
          const active = value === id;
          return (
            <button
              key={id}
              role="radio"
              aria-checked={active}
              onClick={() => onChange(id)}
              className={`rounded-full px-4 py-1.5 text-sm font-semibold transition-colors ${
                active
                  ? "bg-white text-ink shadow-sm"
                  : "text-muted hover:text-ink"
              }`}
            >
              {optLabel}
            </button>
          );
        })}
      </div>
    </div>
  );
}
