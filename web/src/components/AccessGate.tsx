import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { ArrowLeft, ArrowUp, ArrowUpRight } from "lucide-react";
import { AsciiField } from "./AsciiField";

type State = "checking" | "locked" | "open";

const REQUEST_ACCESS = "mailto:syn@creators.industries?subject=asert%20access";

// The ASCII field drifts as it does while the AI writes, but in its resting grey.
const GATE =
  "relative grid min-h-screen place-items-center bg-bg p-6 text-ink [&_.ascii.active]:text-ink [&_.ascii.active]:opacity-[0.07]";
const TITLE = "m-0 font-display text-[28px] leading-[1.1] font-semibold tracking-[-0.035em] text-balance";
const SUBTITLE = "mt-2.5 mb-11 text-[15px] text-muted";
// The autofill shadow is the only paint the browser lets us lay over its own light fill.
const INPUT =
  "min-w-0 flex-1 self-stretch border-0 bg-transparent py-[15px] pr-0 pl-5 font-sans text-[15px] leading-[22px] tracking-[-0.01em] text-[#f2f2f2] caret-white outline-none placeholder:text-[#8a8a8a] autofill:shadow-[inset_0_0_0_100px_#141414] autofill:transition-[background-color] autofill:duration-[9999s] autofill:[-webkit-text-fill-color:#f2f2f2]";
const CHIP =
  "inline-flex h-[26px] items-center gap-1.5 rounded-full bg-ink py-0 pl-1 text-[12.5px] whitespace-nowrap text-white shadow-[0_6px_18px_rgba(0,0,0,0.14)]";
const LINK =
  "cursor-pointer border-0 bg-transparent p-0 text-[13px] text-muted enabled:hover:text-ink disabled:cursor-default disabled:opacity-50";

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
  if (state === "checking") return <div className={GATE} />;

  return (
    <main className={GATE}>
      <AsciiField active />
      <header className="fixed inset-x-0 top-0 z-1 flex h-12 items-center justify-center bg-bg px-[max(20px,calc((100%_-_1200px)_/_2))] shadow-[inset_0_-1px_0_var(--line)]">
        {/* bottom-px keeps the hover fill off the bar's hairline. */}
        <a
          className="absolute top-0 bottom-px left-0 grid w-12 place-items-center border-r border-line text-muted transition-colors duration-[120ms] hover:bg-hover hover:text-ink"
          href="/"
          aria-label="Back to home"
        >
          <ArrowLeft size={16} strokeWidth={1.75} />
        </a>
        <a className="grid place-items-center p-1.5" href="/" aria-label="Home">
          <span className="h-[17px] w-[9px] bg-brand motion-safe:animate-cursor-blink" aria-hidden="true" />
        </a>
      </header>
      <form className="relative mt-[10vh] flex w-[min(420px,100%)] flex-col items-center text-center" onSubmit={submit} noValidate>
        {step === "email" ? (
          <>
            <h1 className={TITLE}>Welcome back.</h1>
            <p className={SUBTITLE}>Pick up where you left off.</p>
          </>
        ) : (
          <>
            <h1 className={TITLE}>Check your email.</h1>
            <p className={SUBTITLE}>We sent a 6-digit code to {email.trim()}.</p>
          </>
        )}
        <div className="relative w-full">
          {/* The editor's AI prompt surface, so the gate reads as the app; the focus rim insets to the send button's edge. */}
          <div
            className="flex w-full flex-col overflow-hidden rounded-[18px] border border-[#2a2a2a] bg-[#141414] p-0 shadow-[0_1px_2px_rgba(0,0,0,0.08),0_8px_24px_rgba(0,0,0,0.12)] transition-[border-color] duration-150 focus-within:outline-2 focus-within:-outline-offset-7 focus-within:outline-brand"
            aria-invalid={!!error}
          >
            <div className="flex items-center gap-2.5 pr-[11px]">
              {step === "email" ? (
                <input
                  key="email"
                  className={INPUT}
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
                  className={INPUT}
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
                className="grid size-[30px] shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-[#f2f2f2] p-0 text-[#141414] transition-colors duration-150 enabled:hover:bg-brand enabled:hover:text-white disabled:cursor-default disabled:bg-white/8 disabled:text-[#8a8a8a]"
                type="submit"
                disabled={(step === "email" ? !email.trim() : code.length !== 6) || sending}
                aria-label={sending ? "Checking…" : step === "email" ? "Send code" : "Sign in"}
              >
                <ArrowUp size={16} strokeWidth={2} />
              </button>
            </div>
          </div>
          {error && (
            // Floats in the gap above the field, so an error never shifts the layout.
            <p className={`${CHIP} absolute bottom-[calc(100%+8px)] left-1/2 z-2 m-0 -translate-x-1/2 pr-2.5 motion-safe:animate-rise-in`} role="alert">
              <span
                className="inline-grid size-[18px] place-items-center rounded-full bg-[#e5484d] text-[11.5px] leading-none font-bold"
                aria-hidden="true"
              >
                !
              </span>
              {error}
            </p>
          )}
        </div>
        {step === "email" ? (
          /* The editor's folded-change chip (.sg-chip): asking for access reads as one pending change. */
          <a
            className={`${CHIP} mt-[22px] pr-2 no-underline transition-colors duration-[120ms] hover:bg-[#262626] motion-safe:animate-chip-in`}
            href={REQUEST_ACCESS}
          >
            <span className="inline-grid h-[18px] min-w-[18px] place-items-center rounded-full bg-blue px-[5px] text-[11.5px] leading-none">
              1
            </span>
            <span>Request access</span>
            <ArrowUpRight size={13} strokeWidth={2} />
          </a>
        ) : (
          <div className="mt-[22px] flex gap-[18px]">
            <button type="button" className={LINK} onClick={sendCode} disabled={sending}>
              Send a new code
            </button>
            <button
              type="button"
              className={LINK}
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
