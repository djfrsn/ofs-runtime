/** The boxes of the groups that a factory's file names, around what one scope's layout placed. */
import { type Box, METRICS, round } from "./geometry.ts";
import { type LabelGroup, membersOf } from "./label-groups.ts";
import { type Part, rightOf } from "./part.ts";
import { Sheet } from "./sheet.ts";
import { headWords } from "./words.ts";

/** The icon after the name on the head of a box, with the space before it. */
const ICON = 26;

/** A box whose stages are being placed. */
interface Opened {
  readonly group: LabelGroup;
  readonly y: number;
  readonly name: readonly string[];
  /** Its place among the nodes: before what it holds. */
  readonly at: number;
}

const leftOf = (parts: readonly Part[]) =>
  Math.min(...parts.map((part) => part.box.x)) - METRICS.pad;
const endOf = (parts: readonly Part[]) =>
  Math.max(...parts.map(rightOf)) + METRICS.pad;

export class BoxSheet extends Sheet {
  protected readonly boxes: Box[] = [];
  private opened: Opened | undefined;

  /**
   * Begins the box of `group` at `y`, around `parts` of the path, which stand under each other.
   * Gives where the first of them stands: under the head.
   */
  protected openBox(
    group: LabelGroup,
    y: number,
    parts: readonly Part[],
    narrow: boolean,
  ): number {
    const x = leftOf(parts);
    const rail = parts[0]?.rail ?? 0;
    const inset = this.inset(rail - x, narrow);
    // In a wide window the name ends before the path's line, in a narrow one it begins after it.
    const end = narrow ? endOf(parts) - METRICS.pad : rail - 8;
    const name = headWords(group.label, end - x - inset - ICON);
    this.opened = { group, y, name, at: this.nodes.length };
    return y + METRICS.head + (name.length - 1) * METRICS.line;
  }

  private inset(rail: number, narrow: boolean): number {
    return narrow ? rail + 10 : METRICS.pad;
  }

  /** Ends the box that is open, if there is one, under all that was placed. */
  protected closeBox(narrow: boolean): void {
    if (this.opened === undefined) return;
    const { group, y, name, at } = this.opened;
    this.opened = undefined;
    const members = membersOf(group);
    const parts = members.flatMap((one) => this.stands.get(one)?.part ?? []);
    const x = leftOf(parts);
    const box = {
      x: round(x),
      y: round(y),
      w: round(endOf(parts) - x),
      h: round(this.bottom + METRICS.foot - y),
    };
    this.nodes.splice(at, 0, {
      ...box,
      id: group.id,
      kind: "group",
      scope: this.read.name,
      name,
      members,
      small: false,
      open: true,
      inset: this.inset((parts[0]?.rail ?? 0) - x, narrow),
      marksUnder: false,
    });
    this.boxes.push(box);
    this.bottom = box.y + box.h;
  }

  /** Whether the box that is open ends with this stage of the path. */
  protected endsBox(stage: string | undefined): boolean {
    return this.opened !== undefined && this.opened.group.path.at(-1) === stage;
  }
}
