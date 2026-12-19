/**
 * The attributes a view may pass through to a kit component's outer element: `aria-*` (to name
 * or describe it) and `data-*` (hooks for its own tests and for a theme). The kit's own
 * `data-slot` and `data-tone` are written after these, so a view cannot replace them.
 */
import type { AriaAttributes } from "react";

export type DataAttributes = {
  readonly [name: `data-${string}`]: string | number | boolean | undefined;
};

export type PassThrough = AriaAttributes & DataAttributes;
