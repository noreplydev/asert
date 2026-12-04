import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { ArrowLeft, ArrowUp, ArrowUpRight } from "lucide-react";
import { AsciiField } from "./AsciiField";
import "./AccessGate.css";

type State = "checking" | "locked" | "open";

const REQUEST_ACCESS = "mailto:syn@creators.industries?subject=asert%20access";

/** Keeps the editor behind login; the server checks the same session cookie on every AI request. */
export function AccessGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>("checking");
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json() as Promise<{ user: unknown }>)
      .then((r) => setState(r.user ? "open" : "locked"))
      .catch(() => setState("locked"));
  }, []);

  const post = async (path: string, body: object) => {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return null;
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    return json.error ?? "Something went wrong. Try again.";
  };

  const run = async (action: () => Promise<void>) => {
    setSending(true);
    setError("");
    try {
      await action();
    } catch {
      setError("Couldn't reach the server. Check your connection.");
    } finally {
      setSending(false);
    }
  };

  const sendCode = () =>
    run(async () => {
      const failed = await post("/api/auth/code", { email: email.trim() });
      if (failed) return setError(failed);
      setCode("");
      setStep("code");
    });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (sending) return;
    if (step === "email") {
      if (!email.trim()) return;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError("That doesn't look like an email.");
      return sendCode();
    }
    if (code.length !== 6) return;
    run(async () => {
      const failed = await post("/api/auth/login", { email: email.trim(), code });
      if (!failed) return setState("open");
      setError(failed);
      setCode("");
    });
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
      <form className="gate-card" onSubmit={submit} noValidate>
        {step === "email" ? (
          <>
            <h1>Welcome back.</h1>
            <p>Pick up where you left off.</p>
          </>
        ) : (
          <>
            <h1>Check your email.</h1>
            <p>We sent a 6-digit code to {email.trim()}.</p>
          </>
        )}
        <div className="gate-anchor">
          <div className="gate-field" aria-invalid={!!error}>
            <div className="gate-row">
              {step === "email" ? (
                <input
                  key="email"
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setError("");
                  }}
                  placeholder="Email"
                  aria-label="Email"
                  aria-invalid={!!error}
                  autoComplete="email"
                />
              ) : (
                <input
                  key="code"
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                    setError("");
                  }}
                  placeholder="Code"
                  aria-label="Login code"
                  aria-invalid={!!error}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                />
              )}
              <button
                type="submit"
                disabled={(step === "email" ? !email.trim() : code.length !== 6) || sending}
                aria-label={sending ? "Checking…" : step === "email" ? "Send code" : "Sign in"}
              >
                <ArrowUp size={16} strokeWidth={2} />
              </button>
            </div>
          </div>
          {error && (
            <p className="gate-error" role="alert">
              <span className="gate-error-mark" aria-hidden="true">
                !
              </span>
              {error}
            </p>
          )}
        </div>
        {step === "email" ? (
          /* The editor's folded-change chip: asking for access reads as one pending change. */
          <a className="gate-chip" href={REQUEST_ACCESS}>
            <span className="gate-chip-count">1</span>
            <span>Request access</span>
            <ArrowUpRight size={13} strokeWidth={2} />
          </a>
        ) : (
          <div className="gate-links">
            <button type="button" onClick={sendCode} disabled={sending}>
              Send a new code
            </button>
            <button
              type="button"
              onClick={() => {
                setStep("email");
                setError("");
              }}
            >
              Use another email
            </button>
          </div>
        )}
      </form>
    </main>
  );
}
