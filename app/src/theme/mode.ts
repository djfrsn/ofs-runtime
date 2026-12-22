/**
 * Light or dark: what the system says, or what the reader chose, which this browser remembers. The
 * choice is `data-mode` on the root; `src/styles/tokens/semantic.css` makes it `color-scheme`,
 * which picks one side of every colour's `light-dark()`.
 */
export const MODES = ["system", "light", "dark"] as const;

export type Mode = (typeof MODES)[number];

/**
 * Gives the browser's storage. A function, because a browser that blocks storage throws when
 * `window.localStorage` is read, before anything is asked of it.
 */
export type OpenStorage = () => Pick<Storage, "getItem" | "setItem">;

const KEY = "ofs-app-mode";

/** The mode this browser remembers; the system's when it remembers none or cannot say. */
export function rememberedMode(open: OpenStorage): Mode {
  try {
    const kept = open().getItem(KEY);
    return MODES.find((mode) => mode === kept) ?? "system";
  } catch {
    return "system";
  }
}

export function showMode(root: Element, mode: Mode): void {
  if (mode === "system") root.removeAttribute("data-mode");
  else root.setAttribute("data-mode", mode);
}

/** Shows `mode` and remembers it, or only shows it where the browser keeps nothing. */
export function chooseMode(root: Element, mode: Mode, open: OpenStorage): void {
  showMode(root, mode);
  try {
    open().setItem(KEY, mode);
  } catch {
    // The mode holds until the page is closed.
  }
}
