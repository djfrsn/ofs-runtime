/** Opaque colours as `#rrggbb`: mixing two, and how far apart two look. */

function channels(colour: string): readonly [number, number, number] {
  if (!/^#[\da-f]{6}$/.test(colour))
    throw new Error(`${colour} is not a colour of the form #rrggbb`);
  const at = (from: number) =>
    Number.parseInt(colour.slice(from, from + 2), 16);
  return [at(1), at(3), at(5)];
}

/** `from` with `share` (0 to 1) of `to` in it. */
export function mix(from: string, to: string, share: number): string {
  const [a, b] = [channels(from), channels(to)];
  return `#${a
    .map((value, i) => Math.round(value + ((b[i] ?? 0) - value) * share))
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("")}`;
}

function linear(channel: number): number {
  const share = channel / 255;
  return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
}

/** The colour in Oklab (Björn Ottosson's), where equal distances look about equally far apart. */
function oklab(colour: string): readonly [number, number, number] {
  const [r = 0, g = 0, b = 0] = channels(colour).map(linear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** One channel of linear light as its sRGB byte, held within what a screen has. */
function byte(light: number): number {
  const share =
    light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, share)) * 255);
}

/**
 * The colour made lighter (or darker, for a `by` under 0) by a share of the way from black to
 * white, its hue and its strength kept as far as a screen can show them.
 */
export function shade(colour: string, by: number): string {
  const [l, a, b] = oklab(colour);
  const to = Math.min(1, Math.max(0, l + by));
  const long = (to + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mid = (to - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const short = (to - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return `#${[
    4.0767416621 * long - 3.3077115913 * mid + 0.2309699292 * short,
    -1.2684380046 * long + 2.6097574011 * mid - 0.3413193965 * short,
    -0.0041960863 * long - 0.7034186147 * mid + 1.707614701 * short,
  ]
    .map((light) => byte(light).toString(16).padStart(2, "0"))
    .join("")}`;
}

/** How far apart two colours look: 0 for the same, 1 from black to white. */
export function apart(one: string, other: string): number {
  const [a, b] = [oklab(one), oklab(other)];
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}
