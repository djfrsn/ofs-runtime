/**
 * Building the DOM safely. Every text from the event log is untrusted: it goes in through
 * `textContent` (strings passed as children become text nodes), never as markup. Attributes are
 * set one by one; `href` takes only in-page links (`#...`), so no URL from the log becomes a
 * link, and no inline style or event attribute is ever set (the page runs under a CSP that
 * forbids them; styles go through classes).
 */

export type Child = Node | string | number | null | undefined | false | Child[];

export interface Attrs {
  class?: string;
  id?: string;
  /** In-page links only (`#/...`). Anything else is refused. */
  href?: string;
  role?: string;
  title?: string;
  tabindex?: number;
  type?: string;
  for?: string;
  hidden?: boolean;
  [key: `aria-${string}`]: string | boolean | number | undefined;
  [key: `data-${string}`]: string | undefined;
}

const ALLOWED =
  /^(class|id|href|role|title|tabindex|type|for|hidden|aria-[a-z]+|data-[a-z-]+)$/;

export function append(parent: Node, ...children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) append(parent, ...child);
    else if (typeof child === "string" || typeof child === "number")
      parent.appendChild(document.createTextNode(String(child)));
    else parent.appendChild(child);
  }
}

export function setAttrs(el: Element, attrs: Attrs): void {
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    if (!ALLOWED.test(key)) throw new Error(`attribute ${key} is not allowed`);
    if (key === "href" && (typeof value !== "string" || !value.startsWith("#")))
      throw new Error("only in-page links are allowed");
    el.setAttribute(key, value === true ? "" : String(value));
  }
}

/** `h('div', { class: 'x' }, 'text', child)`: an element with attributes and children. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  setAttrs(el, attrs);
  append(el, ...children);
  return el;
}

/** Removes every child of `el` and appends `children`. */
export function replace(el: Element, ...children: Child[]): void {
  el.replaceChildren();
  append(el, ...children);
}

/**
 * A frame over a document of this server (the evidence sheet). `sandbox` is set to the empty
 * string, so the framed document gets an opaque origin and runs no script, submits no form and
 * opens no window; the server sends it under its own Content-Security-Policy as well. Only a
 * same-origin path is accepted, so no URL from the log can become a frame.
 */
export function sandboxedFrame(path: string, title: string): HTMLIFrameElement {
  if (!path.startsWith("/") || path.startsWith("//"))
    throw new Error("a frame takes a path of this server only");
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "");
  frame.setAttribute("title", title);
  frame.setAttribute("loading", "lazy");
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.setAttribute("class", "sheet-frame");
  frame.setAttribute("src", path);
  return frame;
}

/** A visually hidden text for screen readers. */
export function srOnly(text: string): HTMLSpanElement {
  return h("span", { class: "sr-only" }, text);
}

/** Runs `fn` on idle time (or the next frame), for incremental rendering. */
export function later(fn: () => void): void {
  const ric = (
    window as Window & {
      requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
    }
  ).requestIdleCallback;
  if (ric) ric(fn, { timeout: 100 });
  else requestAnimationFrame(() => fn());
}

/**
 * Runs `update` (which rebuilds part of the page) and gives focus back to the element with the
 * same `data-key` as the one focused before, so a live refresh does not move the keyboard focus.
 */
export function keepFocus(update: () => void): void {
  const active = document.activeElement as HTMLElement | null;
  const key = active?.dataset.key;
  update();
  if (key === undefined) return;
  const again = document.querySelector<HTMLElement>(
    `[data-key="${CSS.escape(key)}"]`,
  );
  if (again && again !== document.activeElement)
    again.focus({ preventScroll: true });
}
