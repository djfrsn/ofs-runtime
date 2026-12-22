// First: no module may make a schema before zod is told not to compile (see the module).
import "./no-eval.ts";
import "@fontsource-variable/inter/wght.css";
import "@fontsource-variable/jetbrains-mono/wght.css";
import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/base.css";
import { rememberedMode, showMode } from "./theme/mode.ts";
import { showTheme } from "./theme/theme.ts";

const root = document.getElementById("root");
if (root === null) {
  throw new Error("index.html has no element with the id root");
}

const openStorage = () => window.localStorage;
const openStream = () => new EventSource("/api/live");

/** The page at this address. Each is loaded alone, with its own stylesheet. */
async function pageAt(path: string): Promise<ReactNode> {
  if (path === "/workbench") {
    const { Workbench } = await import("./workbench/workbench.tsx");
    const section = new URLSearchParams(window.location.search).get("section");
    return <Workbench openStorage={openStorage} section={section} />;
  }
  const { App } = await import("./app.tsx");
  return <App openStream={openStream} />;
}

// Before the first paint of the page, so it never shows in other colours first.
showMode(document.documentElement, rememberedMode(openStorage));
const [page] = await Promise.all([
  pageAt(window.location.pathname),
  showTheme(document.documentElement, (path) => fetch(path)),
]);

createRoot(root).render(<StrictMode>{page}</StrictMode>);
