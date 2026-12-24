// Reads the facts the properties of spec.ts use from the page. It imports nothing: Bombadil runs it
// inside the page.
export interface Probe {
  blank: boolean;
  path: string;
  activeNav: string | null;
  title: string;
  navCount: number;
  errors: string[];
  loading: boolean;
  live: boolean;
  sideways: number;
}

export function probe(document: Document, window: Window): Probe {
  const path = window.location.pathname;
  // The workbench shows every state on purpose: a loading one stays, an error is a sample.
  const samples = path.startsWith("/workbench");
  const text = (selector: string) =>
    [...document.querySelectorAll(selector)].map((e) =>
      (e.textContent ?? "").trim(),
    );
  const root = document.documentElement;
  return {
    blank: text(samples ? "body" : "main").join("") === "",
    path,
    activeNav:
      document
        .querySelector('a.kit-nav-row[data-rail="false"][aria-current="page"]')
        ?.getAttribute("href") ?? null,
    title: document.title,
    navCount: text(".shell-waiting").reduce(
      (sum, count) => sum + (parseInt(count, 10) || 0),
      0,
    ),
    errors: samples ? [] : text('main [role="alert"] .kit-notice-what'),
    loading: !samples && text("main .kit-loading-word").length > 0,
    // The top bar says so while the page does not follow the server, and only then.
    live: text(".shell-live").join("") === "",
    sideways: root.scrollWidth - root.clientWidth,
  };
}
