import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import "./AccessGate.css";

type State = "checking" | "locked" | "open";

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
      setError(body.error ?? "Código incorrecto.");
      setCode("");
    } catch {
      setError("No se pudo comprobar el código. Revisa la conexión.");
    } finally {
      setSending(false);
    }
  };

  if (state === "open") return <>{children}</>;
  if (state === "checking") return <div className="gate" />;

  return (
    <main className="gate">
      <form className="gate-card" onSubmit={submit}>
        <span className="gate-logo" aria-hidden="true" />
        <h1>Introduce el código de acceso</h1>
        <p>El editor todavía es privado.</p>
        <input
          type="password"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Código"
          aria-label="Código de acceso"
          aria-invalid={!!error}
          autoComplete="off"
          autoFocus
        />
        {error && (
          <p className="gate-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={!code.trim() || sending}>
          {sending ? "Comprobando…" : "Entrar"}
        </button>
        <a href="/">Volver a la página principal</a>
      </form>
    </main>
  );
}
