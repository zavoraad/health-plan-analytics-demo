import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Info } from "lucide-react";

const WIDTH = 288; // w-72
const GAP = 8;

// Explains how a metric is calculated, on hover or keyboard focus.
//
// The tooltip renders in a portal with fixed positioning rather than absolutely
// inside its parent: several of these sit in sticky table headers inside
// `overflow-auto` scroll containers, which clip absolutely-positioned children
// regardless of z-index. Position is measured from the trigger and flipped below
// it when there isn't room above.
export default function InfoHint({
  label,
  text,
}: {
  label: string; // what the tooltip describes, for screen readers
  text: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{
    top: number;
    left: number;
    below: boolean;
  } | null>(null);

  useLayoutEffect(() => {
    if (!open || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    // Clamp horizontally so the tooltip never runs off either edge.
    const left = Math.min(
      Math.max(GAP, r.left + r.width / 2 - WIDTH / 2),
      window.innerWidth - WIDTH - GAP
    );
    // Flip below when the space above is too tight (sticky headers, top rows).
    const below = r.top < 160;
    setPos({
      top: below ? r.bottom + GAP : r.top - GAP,
      left,
      below,
    });
  }, [open]);

  const show = () => setOpen(true);
  const hide = () => setOpen(false);

  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-label={`How ${label} is calculated`}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        className="inline-flex cursor-help align-middle text-muted/70 transition-colors hover:text-brand-blue focus:text-brand-blue focus:outline-none"
      >
        <Info size={14} strokeWidth={2.2} />
      </button>

      {open &&
        pos &&
        createPortal(
          <span
            role="tooltip"
            style={{
              position: "fixed",
              top: pos.top,
              left: pos.left,
              width: WIDTH,
              transform: pos.below ? undefined : "translateY(-100%)",
            }}
            className="pointer-events-none z-[100] block rounded-lg bg-ink px-3 py-2 text-xs font-normal normal-case leading-relaxed tracking-normal text-white shadow-xl"
          >
            {text}
          </span>,
          document.body
        )}
    </>
  );
}
