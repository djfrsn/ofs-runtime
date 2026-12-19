import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In development only, `/api` goes to an `ofs ui` already running on this machine (its port in
// OFS_UI_API_PORT, 7419 by default), so the page shows real data while it is being built.
const apiPort = process.env["OFS_UI_API_PORT"] ?? "7419";

// The page is served by the control room's own server from one origin, under a strict
// Content-Security-Policy: every file it needs is built here and nothing is loaded from elsewhere.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: "127.0.0.1",
    proxy: {
      "/api": { target: `http://127.0.0.1:${apiPort}`, changeOrigin: true },
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // No asset becomes a `data:` URI: the policy allows images from this origin only.
    assetsInlineLimit: 0,
  },
});
