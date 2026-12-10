import type { RequestHandler } from "express";

/**
 * One Google font face as TrueType, for the PDF exporter: Google serves TTF only to clients that don't
 * announce WOFF2, which a browser can't stop doing, and the PDF can't embed WOFF2. With `text`, Google cuts it down
 * to those characters, which pdf-lib's own subsetting can't be trusted to do.
 */
export const fontFile: RequestHandler = async (req, res) => {
  const family = String(req.query.family ?? "");
  const weight = Number(req.query.weight);
  const italic = req.query.italic === "1" ? 1 : 0;
  const text = String(req.query.text ?? "");
  if (!/^[\w ]{1,64}$/.test(family) || !(weight >= 100 && weight <= 900 && weight % 100 === 0) || text.length > 4000) return void res.sendStatus(400);

  try {
    const css = await fetch(`https://fonts.googleapis.com/css2?family=${family.replace(/ /g, "+")}:ital,wght@${italic},${weight}${text ? `&text=${encodeURIComponent(text)}` : ""}`);
    const url = css.ok && (await css.text()).match(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\) format\('truetype'\)/)?.[1];
    if (!url) return void res.sendStatus(404);
    const font = await fetch(url);
    if (!font.ok) return void res.sendStatus(502);
    res.type("font/ttf").set("Cache-Control", "public, max-age=604800").send(Buffer.from(await font.arrayBuffer()));
  } catch {
    res.sendStatus(502);
  }
};
