import { useRef, useState } from "react";
import { Send, Sparkles, X } from "lucide-react";
import { api, type GenieTable } from "../lib/api";

type Msg = {
  role: "user" | "genie";
  text: string;
  table?: GenieTable | null;
};

const SUGGESTED = [
  "What are the total claims by claim source?",
  "Show the top 5 diagnosis codes by allowed amount",
  "What is the inpatient denial rate?",
  "How many members are in each state?",
];

export default function GeniePanel({
  onClose,
  variant = "desktop",
}: {
  onClose: () => void;
  variant?: "desktop" | "mobile";
}) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const convId = useRef<string | undefined>(undefined);
  const scrollRef = useRef<HTMLDivElement>(null);

  async function send(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    setInput("");
    setMessages((m) => [...m, { role: "user", text: q }]);
    setBusy(true);
    try {
      const res = await api.genieAsk(q, convId.current);
      convId.current = res.conversation_id;
      setMessages((m) => [
        ...m,
        { role: "genie", text: res.text, table: res.table },
      ]);
    } catch (e) {
      setMessages((m) => [
        ...m,
        { role: "genie", text: `⚠️ ${String(e)}` },
      ]);
    } finally {
      setBusy(false);
      requestAnimationFrame(() =>
        scrollRef.current?.scrollTo({ top: 1e9, behavior: "smooth" })
      );
    }
  }

  return (
    <aside
      className={
        variant === "mobile"
          ? "fixed inset-0 z-50 flex w-full flex-col bg-white"
          : "flex w-96 flex-col border-l border-oat-medium bg-white"
      }
    >
      <div className="flex items-center justify-between border-b border-oat-medium px-4 py-4">
        <div className="flex items-center gap-2">
          <Sparkles size={18} className="text-lava" />
          <span className="font-semibold text-navy-900">Ask Genie</span>
        </div>
        <button
          onClick={onClose}
          className="rounded-md p-1 text-slate hover:bg-oat-light"
        >
          <X size={18} />
        </button>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4">
        {messages.length === 0 && (
          <>
            <div className="rounded-lg bg-oat-light p-3 text-sm text-navy-800">
              👋 Ask a question about the claims data in plain language. Powered
              by your connected Genie Space.
            </div>
            <p className="mt-5 mb-2 text-xs font-semibold uppercase tracking-wide text-slate">
              Try asking
            </p>
            <div className="flex flex-col gap-2">
              {SUGGESTED.map((p) => (
                <button
                  key={p}
                  onClick={() => send(p)}
                  className="rounded-lg border border-oat-medium px-3 py-2 text-left text-sm text-navy-800 transition-colors hover:border-lava hover:bg-lava/5"
                >
                  {p}
                </button>
              ))}
            </div>
          </>
        )}

        <div className="flex flex-col gap-3">
          {messages.map((m, i) => (
            <div
              key={i}
              className={`max-w-[90%] rounded-lg px-3 py-2 text-sm ${
                m.role === "user"
                  ? "self-end bg-navy-900 text-white"
                  : "self-start bg-oat-light text-navy-800"
              }`}
            >
              <p className="whitespace-pre-wrap">{m.text}</p>
              {m.table && m.table.rows.length > 0 && (
                <div className="mt-2 overflow-x-auto">
                  <table className="text-xs">
                    <thead>
                      <tr className="text-left text-slate">
                        {m.table.columns.map((c) => (
                          <th key={c} className="pr-3 pb-1 font-medium">
                            {c}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {m.table.rows.slice(0, 10).map((row, ri) => (
                        <tr key={ri} className="border-t border-oat-medium">
                          {row.map((cell, ci) => (
                            <td key={ci} className="pr-3 py-0.5 font-mono">
                              {cell === null ? "—" : String(cell)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
          {busy && (
            <div className="self-start rounded-lg bg-oat-light px-3 py-2 text-sm text-slate">
              <span className="animate-pulse">Genie is thinking…</span>
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-oat-medium p-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
          className="flex items-center gap-2 rounded-lg border border-oat-medium px-3 py-2 focus-within:border-lava"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about the claims data…"
            className="flex-1 bg-transparent text-sm outline-none placeholder:text-slate/60"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="text-lava disabled:text-slate/40"
          >
            <Send size={16} />
          </button>
        </form>
      </div>
    </aside>
  );
}
