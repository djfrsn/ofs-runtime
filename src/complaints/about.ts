/**
 * What a complaint is about, found without a model (docs/complaints.md, "Groups"): the test, file
 * or command it names, else the class of its first line. Two complaints about the same thing are
 * in one group. Pure functions.
 */
import type { Complaint } from "../exec/events/complaint.js";
import { reasonClass } from "../improve/excerpts.js";

export interface About {
  kind: "file" | "test" | "command" | "text";
  /** The file, test or command as it was written; for `text` the class of the first line. */
  name: string;
}

/** Endings of the files a repository holds: a name with another one (`v1.2`, `e.g`) is no file. */
const ENDINGS =
  "[cm]?[jt]sx?|json[c5]?|ya?ml|toml|lock|mdx?|txt|html?|s?css|less|vue|svelte|sh|bash|zsh|ps1|py|rb|go|rs|java|kts?|swift|[ch](?:pp|c)?|cs|php|sql|proto|graphql|snap|ini|cfg|env|xml|gradle|tf";
const FILE = new RegExp(
  `(?<![\\w@.+/~-])(?:~|[A-Za-z]:)?/?(?:[\\w@.+-]+/)*[\\w@+-][\\w@.+-]*\\.(?:${ENDINGS})(?![\\w/-]|\\.\\w)`,
  "g",
);
const TEST_FILE = /(?:[._-](?:test|spec)\.|(?:^|\/)test_|(?:^|\/)tests?\/)/;
const ADDRESS = /\bhttps?:\/\/\S+/g;
/** The workspace of a task, which a complaint read before this one may still name in another home. */
const WORKSPACE = /^.*\/workspaces\/t-[a-z0-9]+\//;
/** The word `test` with a name in quotes after or before it. */
const NAMED_TEST =
  /\btest\s+(?:"([^"\n]+)"|“([^”\n]+)”|`([^`\n]+)`)|(?:"([^"\n]+)"|“([^”\n]+)”|`([^`\n]+)`)\s+test\b/i;
/** Two words or more between backticks: a command, where one word may be any name of the code. */
const COMMAND = /`\s*(?:\$\s+)?([\w./@-]+\s[^`\n]*)`/;
/** Every task runs its commands through the pool: what is run is after it. */
const POOL = /^ofs exec\s(?:.*?\s)?--\s+/;

/** The files a text names, each as a repository would: `/` between its parts, no `./` before it. */
function filesIn(text: string): string[] {
  const read = text.replace(ADDRESS, " ").replaceAll("\\", "/");
  return [...read.matchAll(FILE)].map(([found]) => {
    const path = found.replace(WORKSPACE, "").replace(/^(?:\.\/)+/, "");
    // A folder of one machine says nothing to another: the file goes by its name.
    return /^(?:\/|~|[A-Za-z]:)/.test(path)
      ? path.slice(path.lastIndexOf("/") + 1)
      : path;
  });
}

/** The test file a text names first, else the first file. */
function fileIn(text: string): About | undefined {
  const files = filesIn(text);
  const name = files.find((file) => TEST_FILE.test(file)) ?? files[0];
  return name === undefined ? undefined : { kind: "file", name };
}

const commandIn = (text: string): string | undefined =>
  COMMAND.exec(text)?.[1]?.replace(POOL, "").replace(/\s+/g, " ").trim();

function testIn(text: string): About | undefined {
  const found = NAMED_TEST.exec(text);
  const name = found?.slice(1).find(Boolean)?.trim();
  // Between backticks, two words are a command (the test `npm test`), not the name of a test.
  return name === undefined || commandIn(found?.[0] ?? "") !== undefined
    ? undefined
    : { kind: "test", name };
}

/**
 * What the complaint is about. What happened is asked first: its test file, its named test, its
 * file, its command. How to see it again is asked for a file alone, since many complaints share one
 * command there (`npm test`).
 */
export function aboutOf({ what, how }: Pick<Complaint, "what" | "how">): About {
  const file = fileIn(what);
  if (file !== undefined && TEST_FILE.test(file.name)) return file;
  const named = testIn(what) ?? file;
  if (named !== undefined) return named;
  const command = commandIn(what);
  if (command !== undefined) return { kind: "command", name: command };
  return fileIn(how) ?? { kind: "text", name: reasonClass(what) };
}

/** The text two complaints share when they are about the same thing. */
export function aboutKey({ kind, name }: About): string {
  // A run with another count or seed is the same command.
  const same = kind === "command" ? name.replace(/\d+(?:\.\d+)?/g, "#") : name;
  return JSON.stringify([kind, same.toLowerCase()]);
}
