/**
 * The parts of one line of a factory's file that are drawn in a colour of their own: a key of
 * YAML, a quoted string, a comment, and a heading of Markdown. It reads one line at a time and
 * knows no more of either language: what it does not know is plain text.
 */

type CodeToken = "key" | "string" | "comment" | "heading";

export interface CodePiece {
  readonly text: string;
  readonly token?: CodeToken;
}

/** How the lines of a file are read: as YAML, or as Markdown under a head of YAML. */
export type CodeKind = "yaml" | "markdown" | "text";

export const kindOfFile = (name: string): CodeKind => {
  if (/\.ya?ml$/.test(name)) return "yaml";
  return name.endsWith(".md") ? "markdown" : "text";
};

const KEY = /^(\s*(?:- )?)([\w.@/-]+)(:)(?=\s|$)/;
const QUOTED = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g;

/** A stretch of a line of YAML after its key: its quoted strings, and a comment at its end. */
function valuePieces(text: string): CodePiece[] {
  const pieces: CodePiece[] = [];
  const push = (part: string, token?: CodeToken) => {
    if (part === "") return;
    pieces.push(token === undefined ? { text: part } : { text: part, token });
  };
  /** Where a comment begins between two places: at a `#` that begins the line or follows a space. */
  const commentIn = (from: number, to: number) => {
    for (let at = from; at < to; at += 1)
      if (text[at] === "#" && (at === 0 || /\s/.test(text[at - 1] ?? "")))
        return at;
    return -1;
  };
  let end = 0;
  for (const found of text.matchAll(QUOTED)) {
    const hash = commentIn(end, found.index);
    if (hash >= 0) {
      push(text.slice(end, hash));
      push(text.slice(hash), "comment");
      return pieces;
    }
    push(text.slice(end, found.index));
    push(found[0], "string");
    end = found.index + found[0].length;
  }
  const hash = commentIn(end, text.length);
  push(text.slice(end, hash < 0 ? text.length : hash));
  if (hash >= 0) push(text.slice(hash), "comment");
  return pieces;
}

function yamlPieces(line: string): CodePiece[] {
  if (line.trim() === "---") return [{ text: line, token: "comment" }];
  const key = KEY.exec(line);
  if (key === null) return valuePieces(line);
  const [all, lead = "", name = "", colon = ""] = key;
  return [
    ...(lead === "" ? [] : [{ text: lead }]),
    { text: name, token: "key" as const },
    ...valuePieces(colon + line.slice(all.length)),
  ];
}

/** Each line of `text` as its pieces. A Markdown file's head, between its two fences, is YAML. */
export function codeLines(text: string, kind: CodeKind): CodePiece[][] {
  const lines = text.replace(/\n$/, "").split("\n");
  if (kind === "text") return lines.map((line) => [{ text: line }]);
  let head = kind === "yaml" || lines[0]?.trim() === "---";
  return lines.map((line, index) => {
    if (!head)
      return [
        /^#{1,6} /.test(line)
          ? { text: line, token: "heading" }
          : { text: line },
      ];
    if (kind === "markdown" && index > 0 && line.trim() === "---") head = false;
    return yamlPieces(line);
  });
}
