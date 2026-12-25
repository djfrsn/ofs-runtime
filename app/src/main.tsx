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

/**
 * The page at this address. Each is loaded alone, with its own stylesheet. What is under
 * `/workbench` is for the people and tests that build the control room; every other address is its.
 */
async function pageAt(path: string): Promise<ReactNode> {
  const asked = new URLSearchParams(window.location.search);
  if (path === "/workbench") {
    const { Workbench } = await import("./workbench/workbench.tsx");
    return (
      <Workbench openStorage={openStorage} section={asked.get("section")} />
    );
  }
  if (path === "/workbench/shell") {
    const { SeededShell } = await import("./shell/seeded.tsx");
    return <SeededShell state={asked.get("state") ?? "live"} />;
  }
  if (path === "/workbench/setup") {
    const { SeededSetup } = await import("./setup/seeded.tsx");
    return <SeededSetup state={asked.get("state") ?? ""} />;
  }
  if (path === "/workbench/proof") {
    const { App } = await import("./app.tsx");
    return <App openStream={openStream} />;
  }
  const { browserAddresses } = await import("./shell/services.ts");
  const { browserSend } = await import("./data/acts.ts");
  const { browserNotices } = await import("./shell/notices.ts");
  // The first-run pages are outside the frame: no factory's id is `setup`.
  const { Shell } =
    path === "/setup" || path.startsWith("/setup/")
      ? await import("./setup/shell.ts")
      : await import("./shell/shell.tsx");
  return (
    <Shell
      services={{
        ask: (address) => fetch(address, { cache: "no-store" }),
        send: browserSend,
        openStream,
        openStorage,
        openSession: () => window.sessionStorage,
        addresses: browserAddresses(window),
        notices: browserNotices(window),
        now: () => new Date(),
        pluginPages: [],
      }}
    />
  );
}

// `public/first-paint.js` has done both before the first frame, from what the browser remembers;
// here they are done again by the code that owns them, and the theme with what the server has.
showMode(document.documentElement, rememberedMode(openStorage));
const [page] = await Promise.all([
  pageAt(window.location.pathname),
  showTheme(document.documentElement, (path) => fetch(path), openStorage),
]);

createRoot(root).render(<StrictMode>{page}</StrictMode>);
