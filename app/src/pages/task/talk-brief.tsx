/**
 * The short result at the end of a row: how many lines, what was found, what changed, why it
 * failed. It is made of what came back, which is read when the row comes in sight and is not large.
 */
import type { ReactNode } from "react";
import { plural, sizeText } from "./event-parts.ts";
import { lineDiff } from "./line-diff.ts";
import { changesOf, tableOf } from "./result-data.ts";
import { fileLines, foundIn, whyFailed } from "./result-text.ts";
import { type ContentRead, useContents } from "./talk-reads.ts";
import { textsOf } from "./talk-result.tsx";
import { type CallRow, type RunRow, runKindOf } from "./talk-rows.ts";

/** What is larger is read only when its row is opened. */
const READ_AHEAD = 64 * 1024;

const NO_MATCHES = "No matches";

export const Counts = (props: {
  readonly added: number;
  readonly removed: number;
}) => (
  <>
    <span data-kind="added">
      +{props.added}
      <span className="kit-spoken"> lines put in</span>
    </span>
    {props.removed > 0 && (
      <span data-kind="removed">
        −{props.removed}
        <span className="kit-spoken"> lines taken away</span>
      </span>
    )}
  </>
);

/** How many lines these texts of changes put in and took away; undefined where one does not say. */
function countsOf(texts: readonly string[]) {
  let added = 0;
  let removed = 0;
  for (const text of texts) {
    const changes = changesOf(text);
    if (changes === undefined) return undefined;
    for (const { oldText, newText } of changes) {
      const diff = lineDiff(oldText, newText);
      added += diff.added;
      removed += diff.removed;
    }
  }
  return { added, removed };
}

function foundText(text: string): string | undefined {
  const found = foundIn(text);
  if (found === undefined) return undefined;
  const { lines, files } = found;
  if (files === 0) return NO_MATCHES;
  if (lines === 0) return plural(files, "file");
  return files > 1 ? `${lines} in ${files} files` : `${lines}`;
}

/** The short result of a call, of what came back from it; undefined for a kind that has none. */
function briefOf(row: CallRow, text: string): ReactNode {
  switch (row.entry.result?.kind) {
    case "change": {
      const counts = countsOf([text]);
      return counts && <Counts {...counts} />;
    }
    case "file":
      return plural(fileLines(text).lines.length, "line");
    case "matches":
      return foundText(text);
    case "list": {
      const rows = tableOf(text)?.rows.length;
      return rows === undefined ? undefined : plural(rows, "result");
    }
    default:
      return undefined;
  }
}

const BRIEF = new Set(["change", "file", "matches", "list"]);

export const textOf = (reads: readonly ContentRead[]): string | undefined => {
  const [read] = reads;
  return read !== undefined && "text" in read ? read.text : undefined;
};

/** Why a call failed, from the end of what came back, read once its row is in sight. */
export function useWhy(row: CallRow, seen: boolean): string | undefined {
  const parts = row.stand === "failed" ? textsOf(row).slice(0, 1) : [];
  const end = textOf(useContents(row.of, parts, seen, true));
  return end === undefined ? undefined : whyFailed(end);
}

/** What came of a call in a few words, read once its row is in sight; or how large it is. */
export function useBrief(row: CallRow, seen: boolean): ReactNode {
  const { stand, entry, of } = row;
  const kind = entry.result?.kind;
  const counted = stand === "done" && kind !== undefined && BRIEF.has(kind);
  const [part] = counted ? textsOf(row) : [];
  const large = part !== undefined && part.size > READ_AHEAD;
  const whole = textOf(
    useContents(of, part === undefined || large ? [] : [part], seen),
  );
  if (kind === "nothing" && runKindOf(row) === "search") return NO_MATCHES;
  if (large) return part.notKept === undefined && sizeText(part.size);
  return whole === undefined ? undefined : briefOf(row, whole);
}

/** The changes of a run of them, together, once it is in sight and where they are not large. */
export function useRunCounts(
  { kind, calls }: Pick<RunRow, "kind" | "calls">,
  seen: boolean,
) {
  const [first] = calls;
  const parts = kind === "change" ? calls.flatMap(textsOf) : [];
  const size = parts.reduce((sum, part) => sum + part.size, 0);
  const reads = useContents(
    first?.of ?? { task: "", event: undefined },
    size <= READ_AHEAD ? parts : [],
    seen,
  );
  const texts = reads.flatMap((read) =>
    read !== undefined && "text" in read ? [read.text] : [],
  );
  return texts.length === 0 || texts.length < parts.length
    ? undefined
    : countsOf(texts);
}
