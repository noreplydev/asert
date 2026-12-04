import { useEffect, useRef, useState } from "react";
import { Check, ChevronUp, ImagePlus, Pencil, X } from "lucide-react";

export type DemoScript = {
  /** The window's file name. */
  file: string;
  meta: string;
  /** What gets dragged in: paper photos, each a title and a few scribbled lines. */
  sources: { title: string; lines: string[] }[];
  /** Chip suffix for each dropped source, e.g. ".jpg". */
  ext: string;
  title: string;
  paragraphs: string[];
};

type Stage = "idle" | "drag" | "over" | "read" | "write" | "review" | "accepted";

// Each stage's length in ms; the loop restarts after "accepted".
const TIMING: Record<Stage, number> = { idle: 900, drag: 1300, over: 500, read: 1600, write: 3800, review: 1500, accepted: 2800 };
const NEXT: Record<Stage, Stage> = { idle: "drag", drag: "over", over: "read", read: "write", write: "review", review: "accepted", accepted: "idle" };

/** Someone drags photos of their notes into an empty essay, and the draft writes itself as a suggestion. */
export function NotesDropDemo({ script }: { script: DemoScript }) {
  const { file, meta, sources, ext, title, paragraphs } = script;
  const ref = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage>("idle");
  const [running, setRunning] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return void setStage("accepted");
    const seen = new IntersectionObserver(([e]) => setRunning(e.isIntersecting), { threshold: 0.4 });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  useEffect(() => {
    if (!running) return;
    const t = window.setTimeout(() => setStage((s) => NEXT[s]), TIMING[stage]);
    return () => clearTimeout(t);
  }, [stage, running]);

  const dropped = !["idle", "drag", "over"].includes(stage);
  const written = ["write", "review", "accepted"].includes(stage);

  return (
    <div ref={ref} className={`nd nd-${stage}`} aria-hidden="true">
      <div className="nd-window">
        <div className="nd-chrome">
          <span />
          <span />
          <span />
          <p>{file}</p>
        </div>

        <div className="nd-page">
          <p className="nd-meta">{meta}</p>

          {dropped ? (
            <div className="nd-thumbs">
              {sources.map((p) => (
                <span key={p.title} className="nd-thumb">
                  <i />
                  {p.title}
                  {ext}
                </span>
              ))}
            </div>
          ) : (
            <p className="nd-empty">Start writing, or drop your notes here…</p>
          )}

          {stage === "read" && (
            <div className="nd-skeleton">
              <span />
              <span />
              <span />
              <span />
            </div>
          )}

          {written && (
            <div className={stage === "accepted" ? "nd-text accepted" : "nd-text"}>
              <h4>{title}</h4>
              {paragraphs.map((p, n) => (
                <p key={n}>
                  {p.split(" ").map((w, k) => (
                    <span key={k} style={{ ["--w" as string]: n * 20 + k }}>
                      {w}{" "}
                    </span>
                  ))}
                </p>
              ))}
            </div>
          )}

          {stage === "review" && (
            <div className="nd-bar">
              <span>
                <ChevronUp size={12} strokeWidth={2} /> Hide
              </span>
              <span>
                <X size={12} strokeWidth={2} /> Reject
              </span>
              <span>
                <Pencil size={12} strokeWidth={2} /> Edit
              </span>
              <span className="nd-accept">
                <Check size={12} strokeWidth={2.5} /> Accept
              </span>
            </div>
          )}
        </div>

        <div className="nd-overlay">
          <ImagePlus size={28} strokeWidth={1.5} />
          Drop to add {sources.length} files
        </div>
      </div>

      {sources.map((p, i) => (
        <div key={p.title} className="nd-photo" style={{ ["--i" as string]: i }}>
          <b>{p.title}</b>
          {p.lines.map((l) => (
            <span key={l}>{l}</span>
          ))}
        </div>
      ))}
      <span className="nd-cursor" />
    </div>
  );
}
