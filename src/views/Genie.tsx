import { useEffect, useRef, useState } from "react";
import { ExternalLink, Send, Sparkles } from "lucide-react";
import { api, type GenieTable } from "../lib/api";

type Msg = {
  role: "user" | "genie";
  text: string;
  table?: GenieTable | null;
  at: string;
};

const CATALOG = "hls_healthcare.aaron_zavora_claims_demo";
const SPACE_ID = "01f117dad52a14098f4f6b2153480c07";
const SPACE_URL = `https://e2-demo-field-eng.cloud.databricks.com/genie/rooms/${SPACE_ID}?o=1444828305810485`;

// Questions this Genie space can actually answer from the claims tables.
const SUGGESTED = [
  "How many claims are there by claim source?",
  "What is the total allowed amount by claim source?",
  "Show me the top 10 diagnosis codes by allowed amount.",
  "What is the claim denial rate, and the most common denial reasons?",
  "Which providers have the highest average cost per claim?",
  "How many members are in each state?",
  "What is the average length of stay for inpatient claims?",
  "Show the monthly trend of allowed amount for 2009.",
];

const now = () =>
  new Date().toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });

// Full-page Genie chat, matching the FWA Shield reference: dark navy panels on
// the light app canvas, a suggested-question rail, and a chat column.
export default function Genie() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const convId = useRef<string | undefined>(undefined);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 1e9, behavior: "smooth" });
  }, [messages, busy]);

  async function send(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    setInput("");
    setMessages((m) => [...m, { role: "user", text: q, at: now() }]);
    setBusy(true);
    try {
      const res = await api.genieAsk(q, convId.current);
      convId.current = res.conversation_id;
      setMessages((m) => [
        ...m,
        { role: "genie", text: res.text, table: res.table, at: now() },
      ]);
    } catch (e) {
      setMessages((m) => [
        ...m,
        { role: "genie", text: `⚠️ ${String(e)}`, at: now() },
      ]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-white/[0.08] bg-rail-from px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-rail-accent/15 text-rail-accent">
            <Sparkles size={22} />
          </span>
          <div>
            <h3 className="text-lg font-bold text-white">
              FWA Genie — Ask in natural language
            </h3>
            <span className="mt-1 inline-flex items-center rounded-md bg-white/[0.06] px-2 py-0.5 font-mono text-xs text-rail-accent">
              {CATALOG}
            </span>
          </div>
        </div>
        <a
          href={SPACE_URL}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-2 rounded-full bg-brand-blue px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
        >
          Open in Databricks
          <ExternalLink size={15} />
        </a>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[340px_1fr]">
        {/* Suggested questions */}
        <div className="rounded-card border border-white/[0.08] bg-rail-from p-5">
          <h3 className="flex items-center gap-2 text-base font-bold text-white">
            <Sparkles size={16} className="text-rail-accent" />
            Try a question
          </h3>
          <p className="mb-4 mt-1 text-sm text-white/45">Click to ask Genie</p>
          <div className="flex flex-col gap-2.5">
            {SUGGESTED.map((p) => (
              <button
                key={p}
                onClick={() => send(p)}
                disabled={busy}
                className="rounded-3xl border border-white/[0.06] bg-white/[0.05] px-4 py-3 text-left text-sm leading-snug text-white/85 transition-colors hover:border-rail-accent/40 hover:bg-white/[0.09] disabled:opacity-50"
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        {/* Chat */}
        <div className="flex min-h-[560px] flex-col overflow-hidden rounded-card border border-white/[0.08] bg-rail-from">
          <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-rail-accent/15 text-rail-accent">
                <Sparkles size={17} />
              </span>
              <div>
                <div className="font-bold text-white">FWA Genie Assistant</div>
                <div className="text-xs text-white/45">
                  Powered by Databricks Genie · queries run on the SQL warehouse
                </div>
              </div>
            </div>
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

          <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-5">
            <div className="flex flex-col gap-4">
              {/* Greeting is static context, not a Genie round-trip. */}
              <Bubble role="genie">
                <p>
                  Hi! I'm your FWA Intelligence Assistant, powered by Databricks
                  Genie.
                </p>
                <p className="mt-3">
                  Ask me anything about claims, providers, members, or cost
                  variance — I'll translate it into SQL against{" "}
                  <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[12px] text-rail-accent">
                    {CATALOG}
                  </code>{" "}
                  and bring back the answer.
                </p>
              </Bubble>

              {messages.map((m, i) => (
                <div key={i}>
                  <Bubble role={m.role}>
                    <p className="whitespace-pre-wrap">{m.text}</p>
                    {m.table && m.table.rows.length > 0 && (
                      <div className="mt-3 overflow-x-auto rounded-lg border border-white/10">
                        <table className="w-full text-xs">
                          <thead className="bg-white/[0.04] text-left">
                            <tr>
                              {m.table.columns.map((c) => (
                                <th
                                  key={c}
                                  className="whitespace-nowrap px-3 py-2 font-semibold text-white/60"
                                >
                                  {c}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {m.table.rows.slice(0, 25).map((row, ri) => (
                              <tr key={ri} className="border-t border-white/[0.06]">
                                {row.map((cell, ci) => (
                                  <td
                                    key={ci}
                                    className="whitespace-nowrap px-3 py-1.5 font-mono text-white/85"
                                  >
                                    {cell === null ? "—" : String(cell)}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {m.table.rows.length > 25 && (
                          <div className="px-3 py-2 text-[11px] text-white/40">
                            Showing 25 of {m.table.rows.length.toLocaleString()}{" "}
                            rows
                          </div>
                        )}
                      </div>
                    )}
                  </Bubble>
                  <div
                    className={`mt-1 text-[11px] text-white/35 ${
                      m.role === "user" ? "text-right" : ""
                    }`}
                  >
                    {m.at}
                  </div>
                </div>
              ))}

              {busy && (
                <Bubble role="genie">
                  <span className="animate-pulse text-white/60">
                    Genie is thinking…
                  </span>
                </Bubble>
              )}
            </div>
          </div>

          <div className="border-t border-white/[0.08] px-5 py-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                send(input);
              }}
              className="flex items-end gap-3"
            >
              <textarea
                id="genie-input"
                name="question"
                aria-label="Ask Genie a question"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send(input);
                  }
                }}
                rows={1}
                placeholder="Ask about claims, providers, cost variance… (Enter to send)"
                className="max-h-32 flex-1 resize-none rounded-2xl border border-white/[0.08] bg-white/[0.04] px-4 py-3 text-sm text-white outline-none placeholder:text-white/35 focus:border-rail-accent/50"
              />
              <button
                type="submit"
                disabled={busy || !input.trim()}
                aria-label="Send"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-blue text-white transition-opacity hover:opacity-90 disabled:opacity-30"
              >
                <Send size={17} />
              </button>
            </form>
            <p className="mt-2 text-[11px] text-white/35">
              Shift+Enter for a new line · Results run on the Databricks SQL
              warehouse via the Genie space
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function Bubble({
  role,
  children,
}: {
  role: "user" | "genie";
  children: React.ReactNode;
}) {
  return (
    <div
      className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
        role === "user"
          ? "ml-auto bg-brand-blue text-white"
          : "bg-white/[0.06] text-white/90"
      }`}
    >
      {children}
    </div>
  );
}
