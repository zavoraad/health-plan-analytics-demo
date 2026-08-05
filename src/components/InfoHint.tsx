import { Info } from "lucide-react";

// Small "?" affordance that explains how a metric is calculated. Uses a CSS
// group-hover tooltip (also shown on keyboard focus) plus a title attribute, so
// the explanation is reachable without JS state or a tooltip library.
export default function InfoHint({
  label,
  text,
  align = "left",
}: {
  label: string; // what the tooltip describes, for screen readers
  text: string;
  align?: "left" | "right";
}) {
  return (
    <span className="group relative inline-flex align-middle">
      <button
        type="button"
        aria-label={`How ${label} is calculated`}
        title={text}
        className="inline-flex cursor-help text-muted/70 transition-colors hover:text-brand-blue focus:text-brand-blue focus:outline-none"
      >
        <Info size={14} strokeWidth={2.2} />
      </button>
      <span
        role="tooltip"
        className={`pointer-events-none absolute bottom-full z-50 mb-2 hidden w-72 rounded-lg bg-ink px-3 py-2 text-xs font-normal leading-relaxed text-white shadow-lg group-hover:block group-focus-within:block ${
          align === "right" ? "right-0" : "left-0"
        }`}
      >
        {text}
      </span>
    </span>
  );
}
