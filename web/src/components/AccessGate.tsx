import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { ArrowLeft, ArrowUp, ArrowUpRight } from "lucide-react";
import { AsciiField } from "./AsciiField";
import "./AccessGate.css";

type State = "checking" | "locked" | "open";

const REQUEST_ACCESS = "mailto:hola@creators.industries?subject=asert%20access";

/** Keeps the editor behind the access code; the server checks the same cookie on every AI request. */
export function AccessGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>("checking");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    fetch("/api/access")
      .then((r) => r.json() as Promise<{ open: boolean }>)
      .then((r) => setState(r.open ? "open" : "locked"))
      .catch(() => setState("locked"));
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim() || sending) return;
    setSending(true);
    setError("");
    try {
      const res = await fetch("/api/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const body = (await res.json()) as { open: boolean; error?: string };
      if (body.open) return setState("open");
      setError(body.error ?? "Wrong code.");
      setCode("");
    } catch {
      setError("Couldn't check the code. Check your connection.");
    } finally {
      setSending(false);
    }
  };

  if (state === "open") return <>{children}</>;
  if (state === "checking") return <div className="gate" />;

  return (
    <main className="gate">
      <AsciiField active />
      <header className="gate-bar">
        <a className="gate-back" href="/" aria-label="Back to home">
          <ArrowLeft size={16} strokeWidth={1.75} />
        </a>
        <a className="gate-brand" href="/" aria-label="Home">
          <span className="gate-logo" aria-hidden="true" />
        </a>
      </header>
      <form className="gate-card" onSubmit={submit}>
        <h1>The editor is still private.</h1>
        <p>Enter your code to get in.</p>
        <div className="gate-field" aria-invalid={!!error}>
          <input
            type="password"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Code"
            aria-label="Access code"
            aria-invalid={!!error}
            autoComplete="off"
          />
          <button type="submit" disabled={!code.trim() || sending} aria-label={sending ? "Checking…" : "Enter"}>
            <ArrowUp size={16} strokeWidth={2} />
          </button>
        </div>
        {error && (
          <p className="gate-error" role="alert">
            {error}
          </p>
        )}
        {/* The editor's folded-change chip: asking for access reads as one pending change. */}
        <a className="gate-chip" href={REQUEST_ACCESS}>
          <span className="gate-chip-count">1</span>
          <span>Request access</span>
          <ArrowUpRight size={13} strokeWidth={2} />
        </a>
      </form>
    </main>
  );
}
