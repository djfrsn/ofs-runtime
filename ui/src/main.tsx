// First: no module may make a schema before zod is told not to compile (see the module).
import "./data/no-eval.ts";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app.tsx";
import { browserFetcher } from "./data/api.ts";
import { browserFeedSource, LiveFeed } from "./data/feed.ts";
import { loadThemes } from "./data/themes.ts";
import {
  applyTheme,
  browserThemeStore,
  chooseTheme,
  initialTheme,
} from "./theme/themes.ts";
import "./styles.css";

const root = document.getElementById("root");
if (root === null) {
  throw new Error("index.html has no element with the id root");
}

// A built-in theme goes on the root element before the first paint, so the page never flashes
// another; the person's own theme (`ofs ui --theme`) is known once the server has said so.
const themeStore = browserThemeStore(window.localStorage);
applyTheme(
  document.documentElement,
  initialTheme(window.location.search, themeStore),
);

const feed = new LiveFeed(browserFeedSource, new Date());
feed.start();

const themes = await loadThemes(browserFetcher);
const theme = chooseTheme(window.location.search, themeStore, themes);
applyTheme(document.documentElement, theme);

createRoot(root).render(
  <StrictMode>
    <App
      services={{ fetcher: browserFetcher, feed }}
      initialTheme={theme}
      themeStore={themeStore}
      themes={themes}
    />
  </StrictMode>,
);
