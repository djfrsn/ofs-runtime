/** Where an arrow of the control room points, read from what is drawn and how far it is turned. */
import type { Locator } from "playwright";

const WAYS = ["right", "down", "left", "up"] as const;

/**
 * The way an arrow of one line points: from between the ends of its line to the middle of it, and
 * from there by its turn. An arrow in the middle of a turn gives its angle, which is no way.
 */
export async function pointsOf(arrow: Locator): Promise<string> {
  const angle = await arrow.evaluate((icon): number => {
    const line = icon.querySelector("path");
    const length = line.getTotalLength();
    const [from, tip, to] = [0, length / 2, length].map((at) =>
      line.getPointAtLength(at),
    );
    const { rotate, transform } =
      icon.ownerDocument.defaultView.getComputedStyle(icon);
    if (transform !== "none")
      throw new Error(`turned by a transform: ${transform}`);
    const drawn = Math.atan2(
      tip.y - (from.y + to.y) / 2,
      tip.x - (from.x + to.x) / 2,
    );
    const turned = rotate === "none" ? 0 : Number.parseFloat(rotate);
    return Math.round((drawn * 180) / Math.PI + turned + 360) % 360;
  });
  return WAYS[angle / 90] ?? `${angle} degrees`;
}
