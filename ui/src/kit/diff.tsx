/**
 * A unified diff, shown as text. A diff is untrusted: it is cut into lines and each line is
 * written as text in a preformatted block. An added line keeps its `+` and a removed one its `-`,
 * so the two are told apart by the sign as well as by colour, and the legend says so. The block
 * is a named group the keyboard reaches and scrolls.
 *
 * Slots: `diff-legend`, `diff`, `diff-line` (`data-kind="add|remove|file|hunk|context"`); colours
 * from the `--ofs-diff-*` tokens.
 */
import { cx } from "./cx.ts";

type DiffLineKind = "add" | "remove" | "file" | "hunk" | "context";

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
  add: "bg-(--ofs-diff-add-bg) text-(--ofs-diff-add-ink)",
  remove: "bg-(--ofs-diff-remove-bg) text-(--ofs-diff-remove-ink)",
  file: "font-semibold text-(--ofs-diff-meta-ink)",
  hunk: "text-(--ofs-diff-meta-ink)",
  context: "text-(--ofs-diff-context-ink)",
} satisfies { readonly [K in DiffLineKind]: string };

export function DiffText(props: {
  readonly diff: string;
  /** The block's accessible name: which diff this is. */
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
        className="focus-ring m-0 mt-xs max-h-(--ofs-text-block-height-tall) overflow-auto rounded-command frame border-line bg-command py-xs font-mono text-sm leading-normal"
      >
        {lines.map((line) => (
          <span
            key={line.at}
            data-slot="diff-line"
            data-kind={line.kind}
            className={cx(
              "block px-md whitespace-pre-wrap wrap-anywhere",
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
