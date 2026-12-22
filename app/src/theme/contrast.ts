/** The contrast of two opaque colours, as WCAG 2 defines it (1 to 21). No browser is needed. */

/** One channel of an sRGB colour as linear light. */
function linear(channel: number): number {
  const share = channel / 255;
  return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
}

/** The relative luminance of `#rrggbb`. Throws for anything else, a colour with an alpha included. */
function luminance(colour: string): number {
  if (!/^#[\da-f]{6}$/i.test(colour))
    throw new Error(`${colour} is not an opaque colour of the form #rrggbb`);
  const channel = (at: number) =>
    linear(Number.parseInt(colour.slice(at, at + 2), 16));
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

export function contrast(one: string, other: string): number {
  const a = luminance(one);
  const b = luminance(other);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
