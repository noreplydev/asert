import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Fixed because proxy/ (:12345) targets it; strict fails loudly instead of hopping ports.
  server: { port: 12346, strictPort: true },
  preview: { port: 12346, strictPort: true },
});
