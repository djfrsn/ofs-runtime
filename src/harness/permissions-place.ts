/**
 * Where the files a command is given lie, seen from the folder the command runs in. A line may
 * change its folder (`cd`), and whether it did is not always known: a command after `cd x &&` runs
 * in `x`, and one after `cd x;` in `x` or, when that failed, where the line was before.
 */
import { existsSync, readlinkSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import type { SimpleCommand, Word } from "./permissions-line.js";
import { canonicalPath, locate } from "./permissions-paths.js";
import type { PermissionQuery } from "./permissions.js";

/** A file or a folder a command may not change, or one nobody can place. */
export interface Misplaced {
  target: string;
  why: string;
  /** False when only this reading is in doubt: the line is then decided as a whole. */
  sure: boolean;
}

/** A folder a command may run in; undefined for one the line does not tell. */
type Folder = string | undefined;

/** Where a link leads, as it is written in it; undefined for anything else. */
function linkOf(at: string): string | undefined {
  try {
    return readlinkSync(at);
  } catch {
    return undefined;
  }
}

/** Where a link that leads to nothing would make a file; `at` itself for anything else. */
function throughDangling(at: string): string {
  let file = at;
  for (let hops = 0; hops < 40 && !existsSync(file); hops += 1) {
    const to = linkOf(file);
    if (to === undefined) break;
    file = path.resolve(canonicalPath(path.dirname(file)), to);
  }
  return file;
}

/** `file` as the system finds it from `folder`: `..` leaves the folder a link led to. */
function follow(folder: string, file: string): string {
  const { root } = path.parse(file);
  let at = root === "" ? folder : path.resolve(root);
  // A backslash is never in `file`: `EXPANDS` leaves it out.
  for (const part of file.slice(root.length).split("/"))
    at =
      part === ".."
        ? path.dirname(canonicalPath(at))
        : throughDangling(path.join(at, part));
  return at;
}

const LIST = /\{([^{},]*,[^{}]*)\}/;
const RANGE = /\{(?:\w+)\.\.(?:\w+)(?:\.\.\d+)?\}/g;
const MOST_NAMES = 64;

/** The names a shell makes of the braces in a word; undefined when there are too many. */
export function unfold(value: string): string[] | undefined {
  let names = [value.replace(RANGE, "x")];
  for (;;) {
    if (names.length > MOST_NAMES) return undefined;
    if (!names.some((name) => LIST.test(name))) return names;
    names = names.flatMap((name) => {
      const list = LIST.exec(name);
      if (list === null) return [name];
      const after = name.slice(list.index + list[0].length);
      return (list[1] ?? "")
        .split(",")
        .map((one) => name.slice(0, list.index) + one + after);
    });
  }
}

/** The word stands in quotes as a whole: no brace and no pattern in it is one. */
export const isLiteral = (word: Word): boolean =>
  word.quoted.reduce((sum, q) => sum + q.to - q.from, 0) === word.value.length;

/** What a shell makes something else of: a variable, `~user`, zsh's `=name`; a backslash is doubt. */
const EXPANDS = /[$`\\]|^=|^!$|^~[^/]/;
/** What a command prints, but for arithmetic. */
const SUBSTITUTED = /`|\$\((?!\()/;
const PATTERN = /[*?[]/;
/** A pattern that `..` may match: `.*`, `.?`. `.??*`, `.*.swp` and `.[!.]*` do not. */
const MAY_BE_PARENT =
  /(?:^|[\\/])\.(?:\*+\.?\**|\.\*+|\**(?:\?|\[(?![!^][^\]]*\.)[^\]/]*\]+)\**)(?=$|[\\/])/;

/** A name without a known place that is refused whatever else the line holds. */
const isRefusedAlone = (name: string, literal: boolean): boolean =>
  SUBSTITUTED.test(name) ||
  (!literal && (name.startsWith("~") || MAY_BE_PARENT.test(name)));

const atHome = (value: string) =>
  /^~(?:$|[\\/])/.test(value) ? homedir() + value.slice(1) : value;

/** The commands of a line that run again: a `cd` after one of them comes before it as well. */
const LOOPS = new Set(["for", "foreach", "while", "until", "select", "repeat"]);

/** A command that changes the folder of the shell. */
export const MOVES = /^(?:cd|pushd|popd|chdir)$/;

const unknown = (target: string, sure = false): Misplaced => ({
  target,
  why: "where it leads cannot be told from the line",
  sure,
});
const outside = (target: string, sure = true): Misplaced => ({
  target,
  why: "it is outside the workspace",
  sure,
});

export class Places {
  private readonly query: PermissionQuery;
  /** Where the next command may run, and every folder the line has been in. */
  private now: Folder[];
  private seen: Folder[];

  constructor(
    query: PermissionQuery,
    commands: SimpleCommand[],
    from: Folder[] = [query.workspace],
  ) {
    this.query = query;
    const loops = commands.some((c) => c.words.some((w) => LOOPS.has(w.value)));
    const moves = commands.some((c) =>
      c.words.some((w) => MOVES.test(w.value)),
    );
    this.now = loops && moves ? [undefined] : from;
    this.seen = this.now;
  }

  /** The folders a substitution of the line may run in. */
  get anywhere(): Folder[] {
    return this.seen;
  }

  /** Goes on to a command: unless it runs only when the one before it did, any folder may hold. */
  reach(command: SimpleCommand): void {
    if (!/^\s*&&[\s(]*$/.test(command.before)) this.now = this.seen;
  }

  /** The folder changes in a way that is not read. */
  lose(): void {
    this.now = [undefined];
    this.seen = [...this.seen, undefined];
  }

  /** `cd` with these arguments. `mayFail`: the next command runs also when it did not happen. */
  move(args: Word[], mayFail: boolean): void {
    const names = args.filter((w) => !/^-(?:[LPe@]+|-)$/.test(w.value));
    const [name] = names;
    const to = name === undefined ? "~" : name.value;
    const pattern = name !== undefined && !isLiteral(name) && /[*?[{]/.test(to);
    if (names.length > 1 || pattern || EXPANDS.test(to) || /^[-+]/.test(to)) {
      this.lose();
      return;
    }
    const file = atHome(to);
    // A shell goes up by the name of its folder, and a program by where that folder is.
    const next = this.now.flatMap((folder) => {
      if (folder === undefined && !path.isAbsolute(file)) return [undefined];
      const from = folder ?? path.parse(file).root;
      return [path.resolve(from, file), follow(from, file)];
    });
    const unique = [...new Set(mayFail ? [...this.now, ...next] : next)];
    this.now = unique.length > MOST_NAMES ? [undefined] : unique;
    this.seen = [...new Set([...this.seen, ...this.now])];
  }

  /**
   * What is wrong with a command changing the file a word names. `removes`: the command takes the
   * name itself away, so a link there does not lead it anywhere.
   */
  judge(word: Word, removes = false): Misplaced | undefined {
    const literal = isLiteral(word);
    const names = literal ? [word.value] : unfold(word.value);
    if (names === undefined) return unknown(word.value, true);
    const found = names.map((name) => this.place(name, literal, removes));
    return found.find((f) => f?.sure) ?? found.find((f) => f !== undefined);
  }

  /** Whether a command may run outside the workspace, for one whose words nobody knows. */
  folder(): Misplaced | undefined {
    const away = this.now.find((f) => f !== undefined && !this.holds(f));
    if (away !== undefined) return outside(away, false);
    return this.now.includes(undefined)
      ? unknown("the folder the command runs in")
      : undefined;
  }

  /** A word in text that leads outside, through a link or by its name. */
  leadsOut(text: string): string | undefined {
    const pieces = new Set(text.split(/[\s'"`;|&<>()=]+/));
    return [...pieces].find(
      (piece) =>
        piece !== "" &&
        piece !== "/dev/null" &&
        !EXPANDS.test(piece) &&
        this.now.some(
          (f) => f !== undefined && !this.reaches(f, atHome(piece)),
        ),
    );
  }

  private holds(at: string): boolean {
    const { command: _line, ...query } = this.query;
    return locate({ ...query, kind: "execute", paths: [at] }) === "inside";
  }

  private place(
    name: string,
    literal: boolean,
    removes: boolean,
  ): Misplaced | undefined {
    if (name === "" || name === "/dev/null") return undefined;
    if (EXPANDS.test(name) || (!literal && MAY_BE_PARENT.test(name)))
      return unknown(name, isRefusedAlone(name, literal));
    const file = atHome(name);
    const folders = path.isAbsolute(file) ? [this.query.workspace] : this.now;
    // With a slash after its name a link is followed.
    const keeps = removes && !file.endsWith("/");
    const away = folders.find((f) => f !== undefined && !this.reaches(f, file));
    if (away !== undefined)
      return outside(name, !(keeps && this.isOwnLink(away, file)));
    if (folders.includes(undefined)) return unknown(name);
    // A pattern may match a link, which only a command that removes the link does not follow.
    const followed = keeps ? path.dirname(file) : file;
    return !literal && PATTERN.test(followed) ? unknown(name) : undefined;
  }

  /**
   * Whether a file is in a place the turn may change, by where it leads and by its name: a link in
   * the place of the scratch folder gives no right to what it leads to.
   */
  private reaches(folder: string, file: string): boolean {
    return (
      this.holds(follow(folder, file)) && this.holds(path.resolve(folder, file))
    );
  }

  /** The name is a link in a folder of the workspace. */
  private isOwnLink(folder: string, file: string): boolean {
    const parent = follow(folder, path.dirname(file));
    return (
      this.holds(parent) &&
      linkOf(path.join(canonicalPath(parent), path.basename(file))) !==
        undefined
    );
  }
}
