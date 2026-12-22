/**
 * A size token as a number of pixels, for a library that is given numbers and not styles. A theme
 * sets colours only, so a size read once stays true.
 */
export function tokenPx(name: string): number {
  const value = getComputedStyle(document.documentElement).getPropertyValue(
    `--ofs-${name}`,
  );
  return Number.parseFloat(value) || 0;
}
