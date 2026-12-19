/**
 * A diff of the factory's files, shown as text. A diff is untrusted: it is cut into lines and each
 * line is written as text in a preformatted block. An added line keeps its `+` and a removed one
 * its `-`, so the two are told apart by the sign as well as by colour, and the legend says so.
 */
import { cx } from "../../kit/cx.ts";

export type DiffLineKind = "add" | "remove" | "file" | "hunk" | "context";

export interface DiffLine {
  /** The line's place in the diff, as its key: two lines may hold the same text. */
  readonly at: number;
  readonly kind: DiffLineKind;
  readonly text: string;
}

/** A line inside a hunk: its first character says what it is. */
function hunkLineKind(text: string): DiffLineKind {
  if (text.startsWith("+")) return "add";
  if (text.startsWith("-")) return "remove";
  if (text.startsWith("\\")) return "file";
  return "context";
}

/**
 * The lines of a unified diff, each with what it is. Outside a hunk a line is a file header
 * (`diff`, `index`, `---`, `+++`), so a removed line that starts with `--` is still a removed
 * line. Text with no hunk header is read as one hunk. A final newline adds no empty line.
 */
export function diffLines(diff: string): DiffLine[] {
  const lines = diff.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
  let inHunk = !lines.some((text) => text.startsWith("@@"));
  return lines.map((text, at) => {
    if (text.startsWith("@@")) {
      inHunk = true;
      return { at, kind: "hunk", text };
    }
    if (text.startsWith("diff ")) inHunk = false;
    return { at, kind: inHunk ? hunkLineKind(text) : "file", text };
  });
}

const LINE_CLASS = {
  add: "bg-(--improve-diff-add-bg) text-(--improve-diff-add-ink)",
  remove: "bg-(--improve-diff-remove-bg) text-(--improve-diff-remove-ink)",
  file: "font-semibold text-(--improve-diff-meta-ink)",
  hunk: "text-(--improve-diff-meta-ink)",
  context: "",
} satisfies { readonly [K in DiffLineKind]: string };

export function DiffText(props: {
  readonly diff: string;
  readonly label: string;
}) {
  const lines = diffLines(props.diff);
  const added = lines.filter((line) => line.kind === "add").length;
  const removed = lines.filter((line) => line.kind === "remove").length;
  return (
    <>
      <p data-slot="diff-legend" className="m-0 text-sm text-muted">
        <span className="font-mono">+</span> {added} added,{" "}
        <span className="font-mono">-</span> {removed} removed: each line keeps
        its sign.
      </p>
      <pre
        tabIndex={0}
        role="group"
        aria-label={props.label}
        data-slot="diff"
        className="focus-ring m-0 mt-xs max-h-120 overflow-auto rounded-command frame border-line bg-command py-xs font-mono text-sm leading-normal"
      >
        {lines.map((line) => (
          <span
            key={line.at}
            data-slot="diff-line"
            data-kind={line.kind}
            className={cx(
              "block px-md whitespace-pre-wrap break-all",
              LINE_CLASS[line.kind],
            )}
          >
            {line.text === "" ? " " : line.text}
          </span>
        ))}
      </pre>
    </>
  );
}
