import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { createEditHandler } from "./server/edit.ts";
import { createFigureHandler } from "./server/figure.ts";

function aiEdit(apiKey: string | undefined): Plugin {
  const edit = createEditHandler(apiKey);
  const figure = createFigureHandler(apiKey);
  return {
    name: "notes-ai-edit",
    configureServer(server) {
      server.middlewares.use("/api/edit", edit);
      server.middlewares.use("/api/figure", figure);
    },
    configurePreviewServer(server) {
      server.middlewares.use("/api/edit", edit);
      server.middlewares.use("/api/figure", figure);
    },
  };
}

export default defineConfig(({ mode }) => {
  // Empty prefix: read ANTHROPIC_API_KEY server-side without exposing it as VITE_*.
  const env = loadEnv(mode, path.dirname(fileURLToPath(import.meta.url)), "");
  return {
    plugins: [react(), aiEdit(env.ANTHROPIC_API_KEY)],
  };
});
