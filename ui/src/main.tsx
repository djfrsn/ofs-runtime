import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app.tsx";
import { browserFetcher } from "./data/api.ts";
import { browserFeedSource, LiveFeed } from "./data/feed.ts";
import { applyTheme, browserThemeStore, initialTheme } from "./theme/themes.ts";
import "./styles.css";

const root = document.getElementById("root");
if (root === null) {
  throw new Error("index.html has no element with the id root");
}

// The theme goes on the root element before the first paint, so the page never flashes another.
const themeStore = browserThemeStore(window.localStorage);
const theme = initialTheme(window.location.search, themeStore);
applyTheme(document.documentElement, theme);

const feed = new LiveFeed(browserFeedSource, new Date());
feed.start();

createRoot(root).render(
  <StrictMode>
    <App
      services={{ fetcher: browserFetcher, feed }}
      initialTheme={theme}
      themeStore={themeStore}
    />
  </StrictMode>,
);
