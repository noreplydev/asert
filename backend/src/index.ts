import express from "express";
import { createAccess } from "./access.ts";
import { createEditHandler } from "./edit.ts";
import { createFigureHandler } from "./figure.ts";

const port = Number(process.env.PORT ?? 12347);
const apiKey = process.env.ANTHROPIC_API_KEY;
const access = createAccess(process.env.ACCESS_CODE);

const app = express();
app.disable("x-powered-by");

// No express.json(): the handlers read the body themselves, and its 100kb default would reject the PDFs.
// Paths as the proxy forwards them: it strips the /api the browser calls.
app.all("/access", access.handler);
app.post("/edit", access.guard, createEditHandler(apiKey));
app.post("/figure", access.guard, createFigureHandler(apiKey));

app.listen(port, () => console.log(`backend on http://localhost:${port}`));
