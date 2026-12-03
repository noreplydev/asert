import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createAccess } from "./access.ts";
import { createEditHandler } from "./edit.ts";
import { createFigureHandler } from "./figure.ts";

type Handler = (req: IncomingMessage, res: ServerResponse) => unknown;

const port = Number(process.env.PORT ?? 12347);
const apiKey = process.env.ANTHROPIC_API_KEY;
const access = createAccess(process.env.ACCESS_CODE);

const guarded = (handler: Handler): Handler => (req, res) => access.guard(req, res, () => handler(req, res));

// Paths as the proxy forwards them: it strips the /api the browser calls.
const routes: Record<string, Handler> = {
  "/access": access.handler,
  "/edit": guarded(createEditHandler(apiKey)),
  "/figure": guarded(createFigureHandler(apiKey)),
};

createServer((req, res) => {
  const route = routes[new URL(req.url ?? "/", "http://localhost").pathname];
  if (!route) {
    res.statusCode = 404;
    res.end();
    return;
  }
  Promise.resolve(route(req, res)).catch((err) => {
    console.error(err);
    if (!res.headersSent) res.statusCode = 500;
    res.end();
  });
}).listen(port, () => console.log(`backend on http://localhost:${port}`));
