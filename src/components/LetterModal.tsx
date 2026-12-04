import { useState } from "react";
import { Check, Copy, Download, X } from "lucide-react";
import { api } from "../lib/api";
import { useApi } from "../lib/useApi";

// Draft peer-variance notification letter. Read-only preview with copy/download
// — nothing is sent from here, and the draft is assembled server-side from
// figures already on screen.
export default function LetterModal({
  provider,
  rate,
  onClose,
}: {
  provider: string;
  rate: string;
  onClose: () => void;
}) {
  const { data, loading, error } = useApi(
    () => api.siuLetter(provider, rate),
    [provider, rate]
  );
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (!data) return;
    await navigator.clipboard.writeText(data.letter);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const download = () => {
    if (!data) return;
    const blob = new Blob([data.letter], { type: "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `variance-letter-${provider}-${data.generatedOn}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-6"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Provider variance letter"
        className="flex max-h-[86vh] w-full max-w-3xl flex-col rounded-card bg-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-black/[0.08] px-6 py-4">
          <div>
            <h3 className="text-lg font-bold text-ink">
              Peer Variance Notification
            </h3>
            <p className="text-sm text-muted">
              Draft for provider <span className="font-mono">{provider}</span> ·{" "}
              {rate === "drg" ? "DRG" : "procedure"} basis · review before sending
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1 text-muted hover:bg-canvas hover:text-ink"
          >
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {loading ? (
            <div className="h-64 animate-pulse rounded-lg bg-canvas" />
          ) : error || !data ? (
            <div className="text-sm text-risk-high">
              Could not generate the letter: {error ?? "no data"}
            </div>
          ) : (
            <pre className="whitespace-pre-wrap font-mono text-[12.5px] leading-relaxed text-ink">
              {data.letter}
            </pre>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-black/[0.08] px-6 py-4">
          <p className="text-xs text-muted">
            Generated from benchmark data · not a finding of improper billing
          </p>
          <div className="flex gap-2">
            <button
              onClick={copy}
              disabled={!data}
              className="inline-flex items-center gap-2 rounded-full border border-black/10 px-4 py-2 text-sm font-semibold text-ink hover:bg-canvas disabled:opacity-40"
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
              {copied ? "Copied" : "Copy"}
            </button>
            <button
              onClick={download}
              disabled={!data}
              className="inline-flex items-center gap-2 rounded-full bg-brand-blue px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-40"
            >
              <Download size={15} />
              Download
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
