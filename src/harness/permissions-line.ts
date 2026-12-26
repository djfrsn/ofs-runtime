/**
 * Reads a command line as a shell splits it: simple commands, quoted pieces, redirects, the bodies
 * of here-documents and substitutions. It knows the common forms only and gives nothing for any
 * other (`$'…'`, a function, a `case` in a substitution), so that nobody acts on a wrong reading.
 */

/** A stretch of the line, from `from` up to `to`. */
export interface Span {
  from: number;
  to: number;
}

/** The inside of a quoted piece of a word. */
export interface Quoted extends Span {
  /** It holds a substitution, or the variable of the runtime's home: more than text. */
  live: boolean;
}

export interface Word {
  /** The word without its quotes. A substitution stands in it as written. */
  value: string;
  quoted: Quoted[];
}

/** One simple command: its words, and the files its redirects name. */
export interface SimpleCommand {
  words: Word[];
  targets: Word[];
  /** Those of `targets` that a redirect writes to; a stream (`2>&1`) is none. */
  writes: Word[];
  /** The operators and line breaks between it and the command before it. */
  before: string;
}

export interface ParsedLine {
  commands: SimpleCommand[];
  bodies: Quoted[];
  /** The text of every substitution (`$( )`, backticks, `<( )`). */
  substitutions: string[];
}

/** Thrown inside this module only: the line is not read, and stays whole. */
class Doubt extends Error {}

const SUBSTITUTES = /`|\$\(|\$\{?OFS_HOME\b/;

/** Whether text the shell expands holds more than text (escaped characters are left out). */
const isLive = (text: string) =>
  SUBSTITUTES.test(text.replace(/\\[\s\S]/g, ""));

/** The redirects, but for `<<` and `<<<`. */
const REDIRECT = /&>>?|<>|>>?[|!&]?|<&?/y;
const HERE_DOCUMENT =
  /<<(-?)[ \t]*(?:'([\w.-]+)'|"([\w.-]+)"|(\\?)([\w.-]+))(?=[\s;&|)<>]|$)/y;
/** `${name}` and the forms of it that hold plain text only. */
const PARAMETER = /\$\{[\w:+\-?.#%/=,^@!*~[\]]*\}/y;

/** Whether a redirect opens a file to write: not one that reads, or joins or closes a stream. */
const writesFile = (redirection: string, file: string) =>
  redirection.includes(">") &&
  !(redirection.endsWith("&") && /^(?:\d+-?|-)$/.test(file));

/** Reads a command line into its simple commands. Throws `Doubt` at anything it does not know. */
class LineReader {
  private readonly line: string;
  private at = 0;
  private word: Word | undefined;
  private command = LineReader.empty();
  /** The next word is the file of a redirect. */
  private toTarget = false;
  /** The redirect itself, as written. */
  private redirection = "";
  private readonly waiting: { end: string; tabs: boolean; plain: boolean }[] =
    [];
  private readonly parsed: ParsedLine = {
    commands: [],
    bodies: [],
    substitutions: [],
  };

  constructor(line: string) {
    this.line = line;
  }

  private static empty(): SimpleCommand {
    return { words: [], targets: [], writes: [], before: "" };
  }

  read(): ParsedLine {
    while (this.at < this.line.length) this.step();
    this.endCommand();
    if (this.waiting.length > 0) throw new Doubt();
    return this.parsed;
  }

  private step(): void {
    const char = this.line.charAt(this.at);
    if (char === "'" || char === '"') this.quote(char);
    else if (char === "\\") this.escape();
    else if (char === "`") this.add(this.backticks());
    else if (char === "$") this.dollar();
    else if (/\s/.test(char)) this.blank(char);
    else if (char === "#" && this.word === undefined) this.comment();
    else if (/[<>]/.test(char) || this.line.startsWith("&>", this.at))
      this.redirect();
    else if (/[;&|()]/.test(char)) this.operator(char);
    else {
      this.add(char);
      this.at += 1;
    }
  }

  private add(text: string): Word {
    this.word ??= { value: "", quoted: [] };
    this.word.value += text;
    return this.word;
  }

  private endWord(): void {
    if (this.word === undefined) return;
    (this.toTarget ? this.command.targets : this.command.words).push(this.word);
    if (this.toTarget && writesFile(this.redirection, this.word.value))
      this.command.writes.push(this.word);
    this.toTarget = false;
    this.word = undefined;
  }

  private endCommand(): void {
    this.endWord();
    if (this.toTarget) throw new Doubt();
    if (this.command.words.length + this.command.targets.length === 0) return;
    this.parsed.commands.push(this.command);
    this.command = LineReader.empty();
  }

  /** The text from `from` to here. A line break in it moves a waiting here-document: not read. */
  private taken(from: number): string {
    const text = this.line.slice(from, this.at);
    if (this.waiting.length > 0 && text.includes("\n")) throw new Doubt();
    return text;
  }

  /** Moves to after the next `end` that no backslash stands before. */
  private skipTo(end: string): void {
    while (this.at < this.line.length) {
      const char = this.line.charAt(this.at);
      this.at += char === "\\" ? 2 : 1;
      if (char === end) return;
    }
    throw new Doubt();
  }

  private quote(mark: string): void {
    // `$'…'` and `$"…"` have rules of their own.
    if (this.line[this.at - 1] === "$") throw new Doubt();
    const from = this.at + 1;
    this.at = from;
    let live = false;
    if (mark === "'") {
      const end = this.line.indexOf("'", from);
      if (end === -1) throw new Doubt();
      this.at = end + 1;
    } else {
      this.doubleQuoted();
      live = isLive(this.line.slice(from, this.at - 1));
    }
    const text = this.taken(from).slice(0, -1);
    this.add(text).quoted.push({ from, to: this.at - 1, live });
  }

  private doubleQuoted(): void {
    while (this.at < this.line.length) {
      const char = this.line[this.at];
      if (char === "`") this.backticks();
      else if (this.line.startsWith("$(", this.at)) this.parentheses();
      else if (this.line.startsWith("${", this.at)) this.parameter();
      else {
        this.at += char === "\\" ? 2 : 1;
        if (char === '"') return;
      }
    }
    throw new Doubt();
  }

  private escape(): void {
    const next = this.line[this.at + 1];
    if (next === undefined) throw new Doubt();
    if (next !== "\n") this.add(next);
    this.at += 2;
  }

  private backticks(): string {
    const from = this.at;
    this.at += 1;
    this.skipTo("`");
    return this.substitution(from);
  }

  private substitution(from: number): string {
    const text = this.taken(from);
    this.parsed.substitutions.push(text);
    return `$${text}`;
  }

  /** `$( … )`, `<( … )` or `>( … )`, from its first character to its last parenthesis. */
  private parentheses(): string {
    const from = this.at;
    this.at += 2;
    for (let depth = 1; depth > 0; ) {
      const char = this.line.charAt(this.at);
      if (char === "" || char === "`") throw new Doubt();
      if (char === "'") {
        this.at = this.line.indexOf("'", this.at + 1) + 1;
        if (this.at === 0) throw new Doubt();
        continue;
      }
      this.at += char === "\\" ? 2 : 1;
      if (char === '"') {
        const inside = this.at;
        this.skipTo('"');
        if (isLive(this.line.slice(inside, this.at))) throw new Doubt();
      }
      if (char === "(") depth += 1;
      if (char === ")") depth -= 1;
    }
    const text = this.substitution(from);
    // A comment, a here-document or a `case` can hold a parenthesis or a quote that closes nothing.
    if (/<<|\s#|\bcase\b/.test(text)) throw new Doubt();
    return text;
  }

  private dollar(): void {
    if (this.line[this.at + 1] === "(") {
      this.add(this.parentheses());
      return;
    }
    if (this.line[this.at + 1] === "{") {
      this.add(this.parameter());
      return;
    }
    this.add("$");
    this.at += 1;
  }

  private parameter(): string {
    PARAMETER.lastIndex = this.at;
    const parameter = PARAMETER.exec(this.line)?.[0];
    if (parameter === undefined) throw new Doubt();
    this.at += parameter.length;
    return parameter;
  }

  private blank(char: string): void {
    this.at += 1;
    if (char !== "\n") {
      this.endWord();
      return;
    }
    this.endCommand();
    this.command.before += char;
    for (const document of this.waiting.splice(0)) this.body(document);
  }

  private comment(): void {
    const end = this.line.indexOf("\n", this.at);
    const text = this.line.slice(this.at, end === -1 ? undefined : end);
    // Not every shell reads a comment here: one that would change how the rest is read is not taken.
    if (/['"`\\]|<</.test(text)) throw new Doubt();
    this.at += text.length;
  }

  private operator(char: string): void {
    // A function, an array, a pattern: a parenthesis only starts a group where a command may start.
    if (
      char === "(" &&
      (this.word !== undefined || this.command.words.length > 0)
    )
      throw new Doubt();
    this.endCommand();
    this.command.before += char;
    this.at += 1;
  }

  /** The word that ends here is the number of a stream (`2>file`), and no word of the command. */
  private isStream(): boolean {
    const digits = this.word?.value ?? "";
    if (this.toTarget || !/^\d+$/.test(digits)) return false;
    const from = this.at - digits.length;
    // With a quote or a backslash in it, it is a word as any other.
    return (
      this.line.slice(from, this.at) === digits &&
      /^(?:|[\s;&|(])$/.test(this.line.charAt(from - 1))
    );
  }

  private redirect(): void {
    if (this.line[this.at + 1] === "(") {
      this.add(this.parentheses());
      return;
    }
    if (this.isStream()) this.word = undefined;
    this.endWord();
    if (this.toTarget) throw new Doubt();
    const from = this.at;
    if (this.line.startsWith("<<<", this.at)) this.at += 3;
    else if (this.line.startsWith("<<", this.at)) {
      this.hereDocument();
      return;
    } else {
      REDIRECT.lastIndex = this.at;
      this.at += REDIRECT.exec(this.line)?.[0].length ?? 1;
    }
    this.redirection = this.line.slice(from, this.at);
    this.toTarget = true;
  }

  private hereDocument(): void {
    HERE_DOCUMENT.lastIndex = this.at;
    const found = HERE_DOCUMENT.exec(this.line);
    if (found === null) throw new Doubt();
    const [whole, tabs, single, double, escaped, bare] = found;
    this.waiting.push({
      end: single ?? double ?? bare ?? "",
      tabs: tabs === "-",
      plain: bare === undefined || escaped === "\\",
    });
    this.at += whole.length;
  }

  private body(document: { end: string; tabs: boolean; plain: boolean }): void {
    const from = this.at;
    while (this.at < this.line.length) {
      const start = this.at;
      const end = this.line.indexOf("\n", start);
      const row = this.line.slice(start, end === -1 ? undefined : end);
      this.at = end === -1 ? this.line.length : end + 1;
      if ((document.tabs ? row.replace(/^\t+/, "") : row) !== document.end)
        continue;
      const text = this.line.slice(from, start);
      // A joined line may hide the end the shell sees.
      if (!document.plain && text.includes("\\\n")) throw new Doubt();
      const live = !document.plain && isLive(text);
      this.parsed.bodies.push({ from, to: start, live });
      return;
    }
    throw new Doubt();
  }
}

/** The line as a shell splits it, or undefined when a part of it is not known here. */
export function parseLine(line: string): ParsedLine | undefined {
  try {
    return new LineReader(line).read();
  } catch (error) {
    if (error instanceof Doubt) return undefined;
    throw error;
  }
}
