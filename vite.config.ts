import path from "node:path";
import { fileURLToPath } from "node:url";
import { type Connect, defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { createAccess } from "./server/access.ts";
import { createEditHandler } from "./server/edit.ts";
import { createFigureHandler } from "./server/figure.ts";

function aiEdit(apiKey: string | undefined, accessCode: string | undefined): Plugin {
  const edit = createEditHandler(apiKey);
  const figure = createFigureHandler(apiKey);
  const access = createAccess(accessCode);
  const mount = (use: Connect.Server["use"]) => {
    use("/api/access", access.handler);
    use("/api/edit", access.guard);
    use("/api/edit", edit);
    use("/api/figure", access.guard);
    use("/api/figure", figure);
  };
  return {
    name: "notes-ai-edit",
    configureServer(server) {
      mount(server.middlewares.use.bind(server.middlewares));
    },
    configurePreviewServer(server) {
      mount(server.middlewares.use.bind(server.middlewares));
    },
  };
}

export default defineConfig(({ mode }) => {
  // Empty prefix: read ANTHROPIC_API_KEY server-side without exposing it as VITE_*.
  const env = loadEnv(mode, path.dirname(fileURLToPath(import.meta.url)), "");
  return {
    plugins: [react(), aiEdit(env.ANTHROPIC_API_KEY, env.ACCESS_CODE)],
    // Fixed so links and the access cookie stay on one origin; strict fails loudly instead of hopping ports.
    server: { port: 12345, strictPort: true },
    preview: { port: 12345, strictPort: true },
  };
});
