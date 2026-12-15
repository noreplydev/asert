import type { Mail } from "../mailer.ts";

const SANS = "Manrope, -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
// Loaded where the client allows it (Apple Mail); Gmail and Outlook drop the link and fall back to the stack above.
const FONTS = "https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700&display=swap";

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export interface AccessOpen {
  to: string;
  /** Greeted by name when known. */
  name?: string;
  /** The editor, e.g. https://asert.app/app. */
  url: string;
}

const SUBJECT = "Ya te hemos dado acceso a asert";
// What a phone's notification shows after the subject; without it the client would repeat the headline there.
const PREHEADER = "Entra con tu email, sin contraseña. Un editor donde la IA te entiende en una línea.";
const SIGNATURE = "El equipo de asert";
const NOTICE = "Si has recibido este email por error, puedes ignorarlo.";

const POINTS: [lead: string, rest: string][] = [
  ["Lo pides en una línea.", "«Hazlo más corto», «añade una tabla comparativa». Como se lo pedirías a otra persona."],
  ["El cambio, al momento.", "Lo ves marcado sobre tu texto y decides si se queda."],
  ["Diagramas desde tu texto.", "Seleccionas el texto y pides lo que necesites explicar visualmente."],
  ["Sin contraseña.", "Entras con tu email y un código."],
];

const P = "margin:0 0 22px;";

export function accessOpenEmail({ to, name, url }: AccessOpen): Mail {
  const hello = name ? `Hola ${name}:` : "Hola:";
  const href = escape(url);

  return {
    to,
    subject: SUBJECT,
    text: [
      hello,
      `Ya te hemos dado acceso a asert, el editor de documentos con IA. Entra con ${to}.`,
      POINTS.map(([lead, rest]) => `- ${lead} ${rest}`).join("\n"),
      `Entrar en asert: ${url}`,
      SIGNATURE,
      NOTICE,
    ].join("\n\n"),
    html: `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link href="${FONTS}" rel="stylesheet">
<style>
@media (max-width:480px){
.ao-wrap{padding:0!important}
.ao-blue{padding:28px 16px 20px!important}
.ao-inset{padding-left:8px!important;padding-right:8px!important}
.ao-sheet{padding:28px 20px!important}
}
</style>
</head>
<body style="margin:0;padding:0;background:#fbfbfa;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${PREHEADER}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fbfbfa;"><tr><td class="ao-wrap" align="center" style="padding:32px 16px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;"><tr>
<td class="ao-blue" bgcolor="#0056ff" style="background:#0056ff;padding:40px 32px 32px;font-family:${SANS};">

<div class="ao-inset" style="padding:0 16px 36px;">
<div style="width:14px;height:25px;background:#ffffff;font-size:0;line-height:0;">&nbsp;</div>
<h1 style="margin:36px 0 0;font-family:${SANS};font-size:40px;line-height:46px;font-weight:600;letter-spacing:-1.2px;color:#ffffff;">Ya te hemos dado<br>
<span style="background:rgba(255,255,255,0.22);padding:0 6px 2px 0;">acceso a asert.</span><span style="display:inline-block;width:3px;height:40px;margin-left:4px;background:#ffffff;vertical-align:text-bottom;font-size:0;line-height:0;">&nbsp;</span></h1>
</div>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td class="ao-sheet" bgcolor="#ffffff" style="background:#ffffff;padding:36px 32px;font-family:${SANS};font-size:17px;line-height:27px;letter-spacing:-0.085px;color:#1a1a1a;">
<p style="${P}">${escape(hello)}</p>
<p style="${P}">Ya te hemos dado acceso a <strong style="font-weight:700;">asert</strong>, el editor de documentos con IA. Entra con ${escape(to)}.</p>
<ul style="margin:0 0 30px;padding:0 0 0 24px;">
${POINTS.map(([lead, rest]) => `<li style="margin:0 0 8px;"><strong style="font-weight:700;">${lead}</strong> ${rest}</li>`).join("\n")}
</ul>

<a href="${href}" style="display:inline-block;padding:6px 22px 6px 6px;border-radius:999px;background:#0a0a0a;box-shadow:0 16px 46px rgba(0,0,0,0.22);text-decoration:none;font-family:${SANS};font-size:15px;line-height:32px;font-weight:500;letter-spacing:-0.15px;color:#ffffff;"><span style="display:inline-block;width:32px;height:32px;margin-right:12px;border-radius:999px;background:#0d5bff;color:#ffffff;text-align:center;vertical-align:top;font-size:17px;line-height:31px;">&rarr;</span>Entrar en asert</a>

<p style="margin:36px 0 12px;">${SIGNATURE}</p>
<div style="width:11px;height:22px;background:#0056ff;font-size:0;line-height:0;">&nbsp;</div>
</td></tr></table>

<p class="ao-inset" style="margin:0;padding:36px 16px 0;font-family:${SANS};font-size:13px;line-height:20px;color:#ffffff;opacity:0.7;">${NOTICE}</p>

</td></tr></table>
</td></tr></table>
</body>
</html>`,
  };
}
