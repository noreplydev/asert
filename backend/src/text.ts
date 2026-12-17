/**
 * A document's canonical HTML (one top-level block per line) as Markdown-flavoured plain text, for an LLM to
 * read. Drawings keep only what they were asked to show: their SVG and HTML are markup, not the document's text.
 */

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, code: string) => {
    if (code[0] !== "#") return ENTITIES[code.toLowerCase()] ?? all;
    const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return Number.isFinite(n) && n <= 0x10ffff ? String.fromCodePoint(n) : all;
  });
}

/** Inline markup to Markdown, then down to text. */
function inline(html: string): string {
  const out = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<a\b[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, text: string) => `[${text}](${href})`)
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, "**$2**")
    .replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, "*$2*")
    .replace(/<(s|del|strike)\b[^>]*>([\s\S]*?)<\/\1>/gi, "~~$2~~")
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, "`$1`")
    .replace(/<[^>]+>/g, "");
  return decode(out).replace(/[ \t]+\n/g, "\n").trim();
}

const attr = (html: string, name: string) => {
  const m = new RegExp(`\\b${name}="([^"]*)"`).exec(html);
  return m ? decode(m[1]) : null;
};

function list(html: string, depth = 0): string {
  const ordered = /^<ol\b/i.test(html);
  const items: string[] = [];
  // Items of this list only: nested lists are cut out of each item and rendered one level in.
  let rest = html.replace(/^<(ul|ol)\b[^>]*>/i, "").replace(/<\/(ul|ol)>$/i, "");
  let n = 1;
  while (rest.length) {
    const start = rest.search(/<li\b/i);
    if (start < 0) break;
    // Its end is the </li> that closes it, counting the nested items' own.
    const tag = /<\/?li\b[^>]*>/gi;
    tag.lastIndex = start;
    let level = 0;
    let end = rest.length;
    for (let m: RegExpExecArray | null; (m = tag.exec(rest)); ) {
      level += m[0][1] === "/" ? -1 : 1;
      if (level === 0) {
        end = m.index + m[0].length;
        break;
      }
    }
    const item = rest.slice(start, end);
    rest = rest.slice(end);
    const checked = attr(item, "data-checked");
    const nested = item.match(/<(ul|ol)\b[\s\S]*<\/\1>/i)?.[0] ?? "";
    const own = inline(item.replace(nested, "").replace(/<label\b[\s\S]*?<\/label>/i, ""));
    const marker = checked !== null ? `- [${checked === "true" ? "x" : " "}]` : ordered ? `${n++}.` : "-";
    items.push(`${"  ".repeat(depth)}${marker} ${own.replace(/\n/g, " ")}`);
    if (nested) items.push(list(nested, depth + 1));
  }
  return items.join("\n");
}

function table(html: string): string {
  const rows = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) =>
    [...r[1].matchAll(/<t([hd])\b[^>]*>([\s\S]*?)<\/t\1>/gi)].map((c) => inline(c[2]).replace(/\n/g, " ").replace(/\|/g, "\\|")),
  );
  if (!rows.length) return "";
  const cols = Math.max(...rows.map((r) => r.length));
  const line = (r: string[]) => `| ${Array.from({ length: cols }, (_, i) => r[i] ?? "").join(" | ")} |`;
  return [line(rows[0]), `|${" --- |".repeat(cols)}`, ...rows.slice(1).map(line)].join("\n");
}

function block(html: string): string | null {
  const tag = /^<([\w-]+)/.exec(html)?.[1]?.toLowerCase();
  if (!tag) return inline(html) || null;
  if (/^h[1-6]$/.test(tag)) {
    const text = inline(html);
    return text ? `${"#".repeat(Number(tag[1]))} ${text}` : null;
  }
  if (tag === "ul" || tag === "ol") return list(html);
  if (tag === "table") return table(html);
  if (tag === "pre") return `\`\`\`\n${decode(html.replace(/<[^>]+>/g, "")).replace(/\n$/, "")}\n\`\`\``;
  if (tag === "blockquote") {
    const text = inline(html.replace(/<\/p>\s*<p\b[^>]*>/gi, "\n\n"));
    return text ? text.split("\n").map((l) => `> ${l}`.trimEnd()).join("\n") : null;
  }
  if (tag === "hr") return "---";
  if (tag === "figure") {
    const prompt = attr(html, "data-prompt");
    return prompt ? `[Figure: ${prompt}]` : "[Figure]";
  }
  return inline(html) || null;
}

export function documentText(title: string, content: string): string {
  const blocks = content.trimStart().startsWith("<")
    ? content.split("\n").map((l) => block(l.trim())).filter((b): b is string => !!b)
    : content.split("\n").map((l) => l.trim()).filter(Boolean);
  return `${[title.trim() ? `# ${title.trim()}` : "", ...blocks].filter(Boolean).join("\n\n")}\n`;
}
