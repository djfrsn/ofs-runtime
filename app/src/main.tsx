// First: no module may make a schema before zod is told not to compile (see the module).
import "./no-eval.ts";
import "@fontsource-variable/inter/wght.css";
import "@fontsource-variable/jetbrains-mono/wght.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app.tsx";
import "./styles.css";

const root = document.getElementById("root");
if (root === null) {
  throw new Error("index.html has no element with the id root");
}

const openStream = () => new EventSource("/api/live");

createRoot(root).render(
  <StrictMode>
    <App openStream={openStream} />
  </StrictMode>,
);
