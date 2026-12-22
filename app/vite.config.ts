import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In development only, `/api` goes to an `ofs ui --next` already running on this machine (its
// port in OFS_UI_API_PORT, 7419 by default), so the page shows real data while it is built.
const apiPort = process.env["OFS_UI_API_PORT"] ?? "7419";

// The page is served by its own server (`src/app/server`) from one origin, under a strict
// Content-Security-Policy: every file it needs is built here and nothing is loaded from elsewhere.
export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    proxy: {
      "/api": { target: `http://127.0.0.1:${apiPort}`, changeOrigin: true },
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // No asset becomes a `data:` URI: the policy allows images and fonts from this origin only.
    assetsInlineLimit: 0,
    // No inline script: the policy allows scripts from this origin only.
    modulePreload: { polyfill: false },
    // Names the server accepts: lower case, digits and dashes, one extension
    // (`/assets/app-<hash>.js`). The hash is base 36, so it has no upper case, `_` or `-` of its own.
    rolldownOptions: {
      output: {
        hashCharacters: "base36",
        entryFileNames: "assets/app-[hash].js",
        chunkFileNames: "assets/chunk-[hash].js",
        assetFileNames: "assets/file-[hash][extname]",
      },
    },
  },
});
