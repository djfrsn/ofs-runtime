// Reads the facts the properties of spec.ts use from the page. It imports nothing: Bombadil runs it
// inside the page.
export interface Probe {
  blank: boolean;
  path: string;
  activeNav: string | null;
  title: string;
  theme: string | null;
  navCount: number;
  errors: string[];
  loading: boolean;
  live: boolean;
  sideways: number;
}

export function probe(document: Document, window: Window): Probe {
  const main = document.querySelector("main");
  const text = (main?.textContent ?? "").trim();
  const path = window.location.hash.replace(/^#/, "").split("?")[0] || "/";
  const root = document.documentElement;
  const nav = document.querySelector(
    '[data-slot="nav-link"][aria-current="page"]',
  );
  const count = document.querySelector('[data-slot="nav-count"]')?.textContent;
  return {
    blank: text === "",
    path,
    activeNav: nav?.getAttribute("href") ?? null,
    title: document.title,
    theme: root.getAttribute("data-theme"),
    navCount: count ? parseInt(count, 10) : 0,
    errors:
      path === "/kit"
        ? []
        : [...document.querySelectorAll('main [data-slot="error-title"]')].map(
            (e) => e.textContent ?? "",
          ),
    loading:
      /^Loading/.test(text) ||
      [...document.querySelectorAll("main p, main h1, main h2")].some((e) =>
        /^Loading/.test((e.textContent ?? "").trim()),
      ),
    live:
      document
        .querySelector('[data-slot="feed-badge"]')
        ?.getAttribute("data-live") === "true",
    sideways: root.scrollWidth - root.clientWidth,
  };
}
