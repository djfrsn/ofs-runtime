/**
 * A request in pieces: each paragraph, heading, block of code and item of a list by itself, so that
 * what changed is shown where it stands and what did not change stays the same piece on the page.
 */

export interface Piece {
  /** For an item of a list: with its number in a numbered one, and without the mark before it. */
  readonly item?: { readonly number: number | undefined };
  readonly text: string;
}

const ITEM = /^( {0,3})(?:[-*+]|(\d{1,9})[.)])( +|$)/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^ {0,3}#{1,6}(?: |$)/;

/** A line without the room before it, as much as the item's mark takes. */
const dedent = (line: string, by: number) => {
  const has = /^ */.exec(line)?.[0].length ?? 0;
  return line.slice(Math.min(by, has));
};

interface Open {
  item: { number: number | undefined; width: number } | undefined;
  lines: string[];
  /** The mark that ends the code it is in. */
  fence: string | undefined;
}

/** Reads a text line by line; each reader says whether the line was its own. */
class Cutter {
  readonly pieces: Piece[] = [];
  private open: Open | undefined;

  end(): void {
    if (this.open === undefined) return;
    const { item, lines } = this.open;
    const text = lines.join("\n").trimEnd();
    if (item !== undefined)
      this.pieces.push({ item: { number: item.number }, text });
    else if (text !== "") this.pieces.push({ text });
    this.open = undefined;
  }

  /** The line as it stands in what is open. */
  private own = (line: string) => dedent(line, this.open?.item?.width ?? 0);

  /** As far in as the words of the item, it is of the item, also when it is a list of its own. */
  private within(line: string): boolean {
    const item = this.open?.item;
    return item !== undefined && !/^\S/.test(dedent(line, item.width - 1));
  }

  inCode(line: string): boolean {
    const { open } = this;
    if (open?.fence === undefined) return false;
    const own = this.own(line);
    open.lines.push(own);
    if (own.trim().startsWith(open.fence) && /^\s*[`~]+\s*$/.test(own)) {
      open.fence = undefined;
      if (open.item === undefined) this.end();
    }
    return true;
  }

  empty(line: string): boolean {
    if (line.trim() !== "") return false;
    // An item goes on after an empty line when what follows is set in.
    if (this.open?.item === undefined) this.end();
    else this.open.lines.push("");
    return true;
  }

  item(line: string): boolean {
    const [mark = "", , number, room = ""] = ITEM.exec(line) ?? [];
    if (mark === "" || this.within(line)) return false;
    this.end();
    // Four spaces or more after the mark are code in the item: the mark then takes one.
    const width = mark.length - (room.length > 4 ? room.length - 1 : 0);
    const text = line.slice(width);
    this.open = {
      item: {
        number: number === undefined ? undefined : Number(number),
        width,
      },
      lines: [text],
      fence: FENCE.exec(text)?.[1],
    };
    return true;
  }

  goesOn(line: string): boolean {
    const { open } = this;
    const own = this.own(line);
    if (open === undefined || HEADING.test(own)) return false;
    const setIn =
      open.item !== undefined && (this.within(line) || /^ {2,}/.test(line));
    const ended = open.lines.at(-1) === "";
    const fence = FENCE.exec(own)?.[1];
    if (!setIn && (ended || fence !== undefined)) return false;
    open.lines.push(own);
    open.fence = fence;
    return true;
  }

  begins(line: string): boolean {
    this.end();
    this.open = {
      item: undefined,
      lines: [line],
      fence: FENCE.exec(line)?.[1],
    };
    if (HEADING.test(line)) this.end();
    return true;
  }
}

export function piecesOf(text: string): Piece[] {
  const cut = new Cutter();
  for (const line of text.replaceAll("\r\n", "\n").split("\n"))
    void (
      cut.inCode(line) ||
      cut.empty(line) ||
      cut.item(line) ||
      cut.goesOn(line) ||
      cut.begins(line)
    );
  cut.end();
  return cut.pieces;
}

/** `before` and `now` are of a changed text: what it said, and what it says. */
export type Mark = "same" | "before" | "now";

export interface Marked<Item> {
  readonly item: Item;
  readonly mark: Mark;
}

/** Both lists as one: what they share once, and at each change the old before the new. */
export function compare<Item>(
  before: readonly Item[],
  now: readonly Item[],
  textOf: (item: Item) => string,
): Marked<Item>[] {
  const old = before.map(textOf);
  const fresh = now.map(textOf);
  // How much the rest of both shares, from each place in either on.
  const shared = Array.from({ length: old.length + 1 }, () =>
    Array.from({ length: fresh.length + 1 }, () => 0),
  );
  const at = (one: number, other: number) => shared[one]?.[other] ?? 0;
  for (let one = old.length - 1; one >= 0; one -= 1)
    for (let other = fresh.length - 1; other >= 0; other -= 1) {
      const row = shared[one];
      if (row !== undefined)
        row[other] =
          old[one] === fresh[other]
            ? at(one + 1, other + 1) + 1
            : Math.max(at(one + 1, other), at(one, other + 1));
    }
  const marked: Marked<Item>[] = [];
  let one = 0;
  let other = 0;
  while (one < before.length || other < now.length) {
    const [was, is] = [before[one], now[other]];
    if (is !== undefined && old[one] === fresh[other]) {
      marked.push({ item: is, mark: "same" });
      one += 1;
      other += 1;
    } else if (
      was !== undefined &&
      (is === undefined || at(one + 1, other) >= at(one, other + 1))
    ) {
      marked.push({ item: was, mark: "before" });
      one += 1;
    } else if (is !== undefined) {
      marked.push({ item: is, mark: "now" });
      other += 1;
    }
  }
  return marked;
}

export const pieceText = ({ item, text }: Piece) =>
  `${item === undefined ? "" : "- "}${text}`;

/** Names for texts that stay with them when others come and go: a second of one text is another. */
export function namesOf(texts: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return texts.map((text) => {
    const times = (seen.get(text) ?? 0) + 1;
    seen.set(text, times);
    return `${times} ${text}`;
  });
}

/** Pieces that stand together: the items of one list, or one other piece. */
export interface Run {
  readonly id: string;
  readonly list: "plain" | "numbered" | undefined;
  readonly pieces: readonly (Marked<Piece> & { readonly id: string })[];
}

export function runsOf(marked: readonly Marked<Piece>[]): Run[] {
  const names = namesOf(marked.map(({ item }) => pieceText(item)));
  const runs: {
    id: string;
    list: Run["list"];
    pieces: Run["pieces"][number][];
  }[] = [];
  let lists = 0;
  for (const [place, piece] of marked.entries()) {
    const id = names[place] ?? "";
    const { item } = piece.item;
    const list =
      item === undefined
        ? undefined
        : item.number === undefined
          ? "plain"
          : "numbered";
    const last = runs.at(-1);
    if (list !== undefined && last?.list === list)
      last.pieces.push({ ...piece, id });
    else {
      if (list !== undefined) lists += 1;
      runs.push({
        id: list === undefined ? id : `list ${lists}`,
        list,
        pieces: [{ ...piece, id }],
      });
    }
  }
  return runs;
}
