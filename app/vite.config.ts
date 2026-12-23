import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// In development only, `/api` and `/theme.css` go to an `ofs ui --next` already running on this
// machine (its port in OFS_UI_API_PORT, 7419 by default), so the page shows real data while it is
// built.
const apiPort = process.env["OFS_UI_API_PORT"] ?? "7419";
const running = { target: `http://127.0.0.1:${apiPort}`, changeOrigin: true };

/**
 * Links the person's own theme (`ofs ui --next --theme`; an empty stylesheet without one). Added
 * after Vite has read index.html, because the file is the server's and not one to build.
 */
function themeLink(): Plugin {
  return {
    name: "ofs-theme-link",
    transformIndexHtml: {
      order: "post",
      handler: () => [
        {
          tag: "link",
          attrs: { rel: "stylesheet", href: "/theme.css" },
          injectTo: "head",
        },
      ],
    },
  };
}

// The page is served by its own server (`src/app/server`) from one origin, under a strict
// Content-Security-Policy: every file it needs is built here and nothing is loaded from elsewhere.
export default defineConfig({
  plugins: [react(), themeLink()],
  // The schema of a view (`src/app/view.ts`) is outside this package and would take the root's zod.
  resolve: { dedupe: ["zod"] },
  server: {
    host: "127.0.0.1",
    // This package, and the files it shares with the server side: the list of colour tokens, the
    // schema of a view with what it imports, and what the page and the server say about acting.
    fs: {
      allow: [
        ".",
        "../src/app/server/colour-tokens.ts",
        "../src/app/view.ts",
        "../src/app/view-components.ts",
        "../src/app/view-parts.ts",
        "../src/app/place.ts",
        "../src/app/act.ts",
        "../src/load/json.ts",
      ],
    },
    proxy: { "/api": running, "/theme.css": running },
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
