import type { Mail } from "../mailer.ts";

const SANS = "Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const MONO = "'Geist Mono', ui-monospace, 'SF Mono', Menlo, Consolas, monospace";

// The code sits in the login field's own dark surface; the block cursor signs off, as the logo does.
export function loginCodeEmail(to: string, code: string, ttlMinutes: number): Mail {
  return {
    to,
    subject: `${code} is your asert code`,
    text: `Your asert login code:\n\n${code}\n\nIt expires in ${ttlMinutes} minutes. If you didn't ask for it, ignore this email.\n\n█`,
    html: `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:32px 24px;font-family:${SANS};font-size:15px;line-height:22px;color:#1a1a1a;">
<p style="margin:0 0 16px;">Your asert login code:</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="background:#141414;border-radius:14px;padding:14px 14px 14px 22px;font-family:${MONO};font-size:28px;line-height:34px;font-weight:600;letter-spacing:8px;color:#f2f2f2;">${code}</td>
</tr></table>
<p style="margin:16px 0 0;color:#6b6b6b;">It expires in ${ttlMinutes} minutes. If you didn't ask for it, ignore this email.</p>
<p style="margin:28px 0 0;font-family:${MONO};font-size:18px;line-height:18px;color:#0056ff;">█</p>
</body>
</html>`,
  };
}
