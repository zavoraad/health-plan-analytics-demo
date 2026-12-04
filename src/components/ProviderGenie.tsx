import { useEffect, useRef, useState } from "react";
import { Lightbulb, Send, Sparkles, TriangleAlert } from "lucide-react";
import { api, type GenieTable } from "../lib/api";
import { money } from "../lib/format";
import { useApi } from "../lib/useApi";

type Msg = { role: "user" | "genie"; text: string; table?: GenieTable | null };

// Suggested follow-ups that stay narrow — broad multi-part questions make Genie
// emit one sprawling query that can come back empty.
const FOLLOWUPS = [
  "How many claim lines were denied, and what were the denial reasons?",
  "What is the monthly trend of allowed amount for this provider?",
  "Which members account for the most allowed amount?",
  "What are the most frequent procedure codes billed?",
  "How does this provider's inpatient vs outpatient mix break down?",
];

// Provider-scoped assistant: a deterministic analysis of the figures already on
// screen, plus Genie chat for interrogating the underlying claims.
export default function ProviderGenie({
  provider,
  rate,
}: {
  provider: string;
  rate: string;
}) {
  const { data, loading, error } = useApi(
    () => api.siuAnalysis(provider, rate),
    [provider, rate]
  );

  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const convId = useRef<string | undefined>(undefined);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Reset the conversation when the subject changes.
  useEffect(() => {
    setMessages([]);
    convId.current = undefined;
  }, [provider]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 1e9, behavior: "smooth" });
  }, [messages, busy]);

  async function send(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    setInput("");
    setMessages((m) => [...m, { role: "user", text: q }]);
    setBusy(true);
    try {
      const res = await api.siuProviderGenie(provider, q, convId.current);
      convId.current = res.conversation_id;
      setMessages((m) => [
        ...m,
        { role: "genie", text: res.text, table: res.table },
      ]);
    } catch (e) {
      setMessages((m) => [...m, { role: "genie", text: `⚠️ ${String(e)}` }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overflow-hidden rounded-card border border-white/[0.08] bg-rail-from">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-rail-accent/15 text-rail-accent">
            <Sparkles size={17} />
          </span>
          <div>
            <div className="font-bold text-white">
              Provider Analysis & Assistant
            </div>
            <div className="text-xs text-white/45">
              Claims, members and cost review for{" "}
              <span className="font-mono">{provider}</span>
            </div>
          </div>
        </div>
        {data && (
          <span className="pill bg-risk-med/15 text-risk-med">
            {money(data.savingsOpportunity)} opportunity
          </span>
        )}
      </div>

      {loading ? (
        <div className="m-5 h-40 animate-pulse rounded-lg bg-white/[0.04]" />
      ) : error || !data ? (
        <div className="px-5 py-6 text-sm text-risk-high">
          Could not build the analysis: {error ?? "no data"}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 p-5 lg:grid-cols-2">
          {/* Deterministic analysis */}
          <div className="flex flex-col gap-4">
            <Section title="Summary">
              {data.summary.map((p, i) => (
                <p key={i} className="text-sm leading-relaxed text-white/85">
                  {p}
                </p>
              ))}
            </Section>

            <Section
              title="Key Findings"
              icon={<TriangleAlert size={14} className="text-risk-med" />}
            >
              <ul className="flex flex-col gap-2">
                {data.findings.map((f, i) => (
                  <li
                    key={i}
                    className="flex gap-2 text-sm leading-relaxed text-white/85"
                  >
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-risk-med" />
                    {f}
                  </li>
                ))}
              </ul>
            </Section>

            <Section
              title="Recommended Next Steps"
              icon={<Lightbulb size={14} className="text-rail-accent" />}
            >
              <ol className="flex flex-col gap-2">
                {data.recommendations.map((rec, i) => (
                  <li
                    key={i}
                    className="flex gap-2.5 text-sm leading-relaxed text-white/85"
                  >
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/10 text-[11px] font-bold text-white/70">
                      {i + 1}
                    </span>
                    {rec}
                  </li>
                ))}
              </ol>
            </Section>

            <p className="text-[11px] leading-relaxed text-white/35">
              Summary and recommendations are derived from the benchmark figures
              shown above, not generated by a language model. Screening
              signals — not findings of improper billing.
            </p>
          </div>

          {/* Genie chat */}
          <div className="flex min-h-[420px] flex-col rounded-xl border border-white/[0.08] bg-white/[0.02]">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
              <span className="text-sm font-semibold text-white">
                Ask Genie about this provider
              </span>
              <span
                className={`pill ${
                  busy
                    ? "bg-risk-med/15 text-risk-med"
                    : "bg-risk-low/15 text-[#4CAF50]"
                }`}
              >
                {busy ? "Thinking" : "Ready"}
              </span>
            </div>

            <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4">
              {messages.length === 0 ? (
                <>
                  <p className="mb-3 text-sm text-white/60">
                    Genie queries the claims tables live, scoped to this
                    provider. Try one of these:
                  </p>
                  <div className="flex flex-col gap-2">
                    {FOLLOWUPS.map((q) => (
                      <button
                        key={q}
                        onClick={() => send(q)}
                        disabled={busy}
                        className="rounded-2xl border border-white/[0.06] bg-white/[0.05] px-3.5 py-2.5 text-left text-[13px] leading-snug text-white/85 transition-colors hover:border-rail-accent/40 hover:bg-white/[0.09] disabled:opacity-50"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <div className="flex flex-col gap-3">
                  {messages.map((m, i) => (
                    <div
                      key={i}
                      className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                        m.role === "user"
                          ? "ml-auto bg-brand-blue text-white"
                          : "bg-white/[0.06] text-white/90"
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{m.text}</p>
                      {m.table && m.table.rows.length > 0 && (
                        <div className="mt-2.5 overflow-x-auto rounded-lg border border-white/10">
                          <table className="w-full text-xs">
                            <thead className="bg-white/[0.04] text-left">
                              <tr>
                                {m.table.columns.map((c) => (
                                  <th
                                    key={c}
                                    className="whitespace-nowrap px-2.5 py-1.5 font-semibold text-white/60"
                                  >
                                    {c}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {m.table.rows.slice(0, 15).map((row, ri) => (
                                <tr
                                  key={ri}
                                  className="border-t border-white/[0.06]"
                                >
                                  {row.map((cell, ci) => (
                                    <td
                                      key={ci}
                                      className="whitespace-nowrap px-2.5 py-1 font-mono text-white/85"
                                    >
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
                    <div className="max-w-[92%] rounded-2xl bg-white/[0.06] px-3.5 py-2.5 text-[13px] text-white/60">
                      <span className="animate-pulse">Genie is thinking…</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                send(input);
              }}
              className="flex items-center gap-2 border-t border-white/[0.08] px-4 py-3"
            >
              <input
                id="provider-genie-input"
                name="question"
                aria-label={`Ask Genie about provider ${provider}`}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask about this provider's claims…"
                className="flex-1 rounded-xl border border-white/[0.08] bg-white/[0.04] px-3.5 py-2.5 text-[13px] text-white outline-none placeholder:text-white/35 focus:border-rail-accent/50"
              />
              <button
                type="submit"
                disabled={busy || !input.trim()}
                aria-label="Send"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-blue text-white hover:opacity-90 disabled:opacity-30"
              >
                <Send size={15} />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function Section({
  title,
  icon,
  children,
}: {
  title: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div>
      <h4 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.08em] text-white/50">
        {icon}
        {title}
      </h4>
      <div className="flex flex-col gap-2">{children}</div>
    </div>
  );
}
