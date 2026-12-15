import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { ArrowUp } from "lucide-react";
import { AsciiField } from "./AsciiField";
import { GateDemo } from "./GateDemo";
import { SiteBar } from "./SiteBar";

type State = "checking" | "locked" | "open";

// The ASCII field drifts as it does while the AI writes, but in its resting grey.
const GATE =
  "relative min-h-screen bg-bg text-ink [&_.ascii.active]:text-ink [&_.ascii.active]:opacity-[0.07]";
const TITLE = "m-0 font-display text-[34px] leading-[1.08] sm:text-[44px] font-semibold tracking-[-0.035em] text-balance";
const SUBTITLE = "mt-4 mb-11 max-w-[42ch] text-[16px] leading-[1.5] text-muted text-pretty";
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
      {/* .ld supplies the bar's type and links; min-h-0 and the clear background keep it from covering the gate. */}
      <div className="ld fixed inset-x-0 top-0 z-10 min-h-0 bg-transparent">
        <SiteBar page="app" back />
      </div>
      <div className="relative grid min-h-screen min-[960px]:grid-cols-2">
        {/* Its left edge is the bar's: the landing's 1200px column, or the gutter once that no longer fits. */}
        <div className="grid items-center px-6 pt-24 pb-14 min-[960px]:pt-36 min-[960px]:pb-24 min-[960px]:pl-[max(24px,calc(50vw-600px))]">
          <form className="flex w-full flex-col items-start min-[960px]:max-w-[460px]" onSubmit={submit} noValidate>
            {step === "email" ? (
              <>
                <h1 className={TITLE}>Edit documents at the speed you think.</h1>
                <p className={SUBTITLE}>
                  Ask for a rewrite, a table or a diagram, the way you'd ask a person. The AI makes the change right on the page.
                </p>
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
                className="flex w-full flex-col overflow-hidden rounded-[18px] border border-[#2a2a2a] bg-[#141414] p-0 shadow-[0_1px_2px_rgba(0,0,0,0.08),0_8px_24px_rgba(0,0,0,0.12)] focus-within:outline-2 focus-within:-outline-offset-7 focus-within:outline-brand"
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
            {step === "email" && (
              // The editor's folded-change chip (.sg-chip), as the error above it is.
              <div className="mt-[22px]">
                <p className={`${CHIP} m-0 pr-2.5 motion-safe:animate-chip-in`}>
                  <span
                    className="inline-grid size-[18px] place-items-center rounded-full bg-blue text-[11.5px] leading-none font-bold"
                    aria-hidden="true"
                  >
                    !
                  </span>
                  No card & no password
                </p>
              </div>
            )}
            {step === "code" && (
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
        </div>
        <div className="relative border-line max-[959px]:h-[760px] max-[959px]:border-t min-[960px]:border-l">
          {/* Out of flow on a wide screen, below the fixed bar: the sheet is taller than the window and would stretch it. Isolated: the editor's toolbar stacks above the bar and its menus. */}
          <div className="absolute inset-0 isolate min-[960px]:top-12">
            <GateDemo />
          </div>
        </div>
      </div>
    </main>
  );
}
