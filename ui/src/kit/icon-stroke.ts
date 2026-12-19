/** How the kit's icons draw a line: in `currentColor`, rounded. A view drawing its own uses it too. */
export const STROKE = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

/** The stroke drawn over a filled symbol, in the colour of the surface under it. */
export const KNOCK = "stroke-surface";
