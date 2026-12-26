/**
 * What a call changed in a file, line by line, from the text before and after it: which lines were
 * taken away, which were put in, and a few around them.
 */
import type { ChangeHunk } from "../../kit/change.tsx";

type Line = ChangeHunk["lines"][number];

/** How many lines around a change are shown with it. */
const AROUND = 3;
/** Beyond this many pairs of lines the changed part is given as all of the old and all of the new. */
const MOST_PAIRS = 1_000_000;

const linesOf = (text: string): readonly string[] =>
  text === "" ? [] : text.replace(/\r?\n$/, "").split(/\r?\n/);

/** How many lines the longest common part of the rests of both has, from each pair of places on. */
function commonFrom(before: readonly string[], after: readonly string[]) {
  const wide = after.length + 1;
  const table = new Uint32Array((before.length + 1) * wide);
  const at = (one: number, two: number) => table[one * wide + two] ?? 0;
  for (let one = before.length - 1; one >= 0; one -= 1)
    for (let two = after.length - 1; two >= 0; two -= 1)
      table[one * wide + two] =
        before[one] === after[two]
          ? at(one + 1, two + 1) + 1
          : Math.max(at(one + 1, two), at(one, two + 1));
  return at;
}

type Kinds = Line["kind"][];

function kindsBetween(
  before: readonly string[],
  after: readonly string[],
): Kinds {
  if (before.length * after.length > MOST_PAIRS)
    return [
      ...before.map(() => "removed" as const),
      ...after.map(() => "added" as const),
    ];
  const common = commonFrom(before, after);
  const kinds: Kinds = [];
  let one = 0;
  let two = 0;
  while (one < before.length || two < after.length) {
    if (
      one < before.length &&
      two < after.length &&
      before[one] === after[two]
    ) {
      kinds.push("same");
      one += 1;
      two += 1;
    } else if (
      two >= after.length ||
      (one < before.length && common(one + 1, two) >= common(one, two + 1))
    ) {
      kinds.push("removed");
      one += 1;
    } else {
      kinds.push("added");
      two += 1;
    }
  }
  return kinds;
}

/** Every line of both, in their order. `start` is the number of the first. */
function allLines(before: string, after: string, start: number): Line[] {
  const old = linesOf(before);
  const now = linesOf(after);
  const least = Math.min(old.length, now.length);
  let head = 0;
  while (head < least && old[head] === now[head]) head += 1;
  let tail = 0;
  while (tail < least - head && old.at(-1 - tail) === now.at(-1 - tail))
    tail += 1;
  const kinds: Kinds = [
    ...old.slice(0, head).map(() => "same" as const),
    ...kindsBetween(
      old.slice(head, old.length - tail),
      now.slice(head, now.length - tail),
    ),
    ...old.slice(old.length - tail).map(() => "same" as const),
  ];
  let one = 0;
  let two = 0;
  return kinds.map((kind): Line => {
    const text = (kind === "removed" ? old[one] : now[two]) ?? "";
    const line = {
      kind,
      text,
      before: kind === "added" ? undefined : start + one,
      after: kind === "removed" ? undefined : start + two,
    };
    if (kind !== "added") one += 1;
    if (kind !== "removed") two += 1;
    return line;
  });
}

export interface LineDiff {
  readonly added: number;
  readonly removed: number;
  readonly hunks: readonly ChangeHunk[];
}

/** The change of one text to another; `before` null for a file that was not there. */
export function lineDiff(
  before: string | null,
  after: string,
  start = 1,
): LineDiff {
  const lines = allLines(before ?? "", after, start);
  const near = new Set<number>();
  for (const [at, { kind }] of lines.entries())
    if (kind !== "same")
      for (let by = -AROUND; by <= AROUND; by += 1) near.add(at + by);
  const hunks: { header: string; id: string; lines: Line[] }[] = [];
  for (const [at, line] of lines.entries()) {
    if (!near.has(at)) continue;
    const last = hunks.at(-1);
    if (last === undefined || !near.has(at - 1))
      hunks.push({ header: "", id: `from ${at}`, lines: [line] });
    else last.lines.push(line);
  }
  const counted = (kind: Line["kind"]) =>
    lines.filter((line) => line.kind === kind).length;
  return { added: counted("added"), removed: counted("removed"), hunks };
}
