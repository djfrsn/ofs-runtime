/**
 * Building SVG elements the same way `dom.ts` builds HTML: `createElementNS` and `textContent`,
 * never markup. Attribute names are checked against a small list, so no `style` and no `on…`
 * attribute can be set (the page runs under a Content-Security-Policy that forbids both), and
 * `href` is not in the list at all: nothing in a drawing can point anywhere.
 */

export const SVG_NS = "http://www.w3.org/2000/svg";

export type SvgAttrs = Record<string, string | number | undefined>;

const ALLOWED =
  /^(class|id|d|x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|width|height|points|viewBox|fill|stroke|stroke-width|stroke-dasharray|stroke-linecap|stroke-linejoin|text-anchor|dominant-baseline|transform|marker-end|marker-start|markerWidth|markerHeight|refX|refY|orient|markerUnits|overflow|preserveAspectRatio|focusable|tabindex|role|aria-[a-z]+|data-[a-z-]+)$/;

export function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: SvgAttrs = {},
  ...children: Array<Node | string | null | undefined>
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined) continue;
    if (!ALLOWED.test(key))
      throw new Error(`svg attribute ${key} is not allowed`);
    el.setAttribute(key, String(value));
  }
  for (const child of children) {
    if (child === null || child === undefined) continue;
    el.appendChild(
      typeof child === "string" ? document.createTextNode(child) : child,
    );
  }
  return el;
}

/** A line of text at (x, y). The text is a text node: a log text can never become markup. */
export function svgText(
  x: number,
  y: number,
  text: string,
  cls: string,
  anchor: "start" | "middle" | "end" = "start",
): SVGTextElement {
  return svg("text", { x, y, class: cls, "text-anchor": anchor }, text);
}

/** `M x y L x y …` for a polyline. */
export function path(points: ReadonlyArray<{ x: number; y: number }>): string {
  return points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
}
