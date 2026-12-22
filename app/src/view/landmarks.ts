/** The names of a view's landmarks for a screen reader: a view may give two parts the same title. */
import { componentsOf } from "../../../src/app/view.ts";
import type { PartOf, ViewComponent, ViewData } from "./types.ts";

/** A component that is drawn as a landmark. */
export type Landmark = PartOf<"section" | "timeline">;

export const titleOf = (part: Landmark): string =>
  part.type === "section" ? part.title : part.label;

/** Two names that differ only by this are heard as one. */
const heard = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/** A name of its own for each: its title, and for one that is taken its title with a number. */
export function landmarkNames({
  title,
  body,
}: ViewData): ReadonlyMap<ViewComponent, string> {
  const names = new Map<ViewComponent, string>();
  // The view is a landmark itself.
  const taken = new Set([heard(title)]);
  for (const [, part] of componentsOf(body)) {
    if (part.type !== "section" && part.type !== "timeline") continue;
    let name = titleOf(part);
    for (let count = 2; taken.has(heard(name)); count += 1)
      name = `${titleOf(part)} (${count})`;
    taken.add(heard(name));
    names.set(part, name);
  }
  return names;
}
