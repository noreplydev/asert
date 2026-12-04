import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Fixed because proxy/ (:12345) targets it; strict fails loudly instead of hopping ports.
  server: { port: 12346, strictPort: true },
  preview: { port: 12346, strictPort: true },
});
