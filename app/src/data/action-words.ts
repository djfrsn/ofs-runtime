/**
 * What an agent does with a tool call, in two or three plain words: "Running tests", "Reading
 * reads.ts". A command is known by the program it starts; one that is not known is called by that
 * program's name, so the words are never more than what the call says.
 */

export interface ActionWords {
  /** While it goes on: `Running tests`. */
  readonly doing: string;
  /** Once it has ended, after "Last" or with a capital of its own: `ran tests`. */
  readonly did: string;
}

const runs = (what: string): ActionWords => ({
  doing: `Running ${what}`,
  did: `ran ${what}`,
});
const reads = (what: string): ActionWords => ({
  doing: `Reading ${what}`,
  did: `read ${what}`,
});
const edits = (what: string): ActionWords => ({
  doing: `Editing ${what}`,
  did: `edited ${what}`,
});
const SEARCHES = { doing: "Searching files", did: "searched files" };

/** The programs that look at files, whatever words their arguments have. */
const LOOKS = new Map([
  ...["rg", "grep", "ugrep", "find", "fd"].map(
    (name) => [name, SEARCHES] as const,
  ),
  ...["cat", "head", "tail", "sed", "ls", "wc", "tree"].map(
    (name) => [name, reads("files")] as const,
  ),
]);

/** What a tool does, by its name or the name of a project's script, and by the word after it. */
const TOOLS: readonly (readonly [RegExp, string])[] = [
  [/^(?:vitest|jest|mocha|pytest|rspec|phpunit|tests?)(?![\w.-])/, "tests"],
  [/^(?:tsc|typecheck|mypy|pyright)(?![\w.-])/, "the type checker"],
  [/^(?:prettier|format|fmt|(?:ruff|biome) format)(?![\w.-])/, "the formatter"],
  [/^(?:eslint|oxlint|ruff|clippy|lint|biome lint)(?![\w.-])/, "the linter"],
  [/^biome(?![\w.-])/, "biome"],
  [/^build(?![\w.-])/, "the build"],
  [/^(?:ci|install|add|i)(?= |$)/, "an install"],
];

/** Programs that start what stands after them, and the words between the two. */
const STARTERS =
  /^(?:npx|npm|pnpm|yarn|node|bun|bunx|python3?|pip3?|uv|go|cargo|make|vite|playwright)$/;
const BETWEEN = /^(?:run|run-script|exec|dlx|x)$/;
/** Flags of those programs whose value stands after them, which is not what they start. */
const WITH_VALUE =
  /^(?:--prefix|--filter|--workspace|--cwd|--dir|--package|--import|--require|-C|-F|-f|-p|-w)$/;

const baseOf = (path: string) => path.split(/[/\\]/).at(-1) ?? path;

/** The first command of a line that does something: no change of folder, no variable, no wrapper. */
function commandOf(line: string): readonly string[] {
  const steps = line.split(/&&|\|\||[;|]/).map((step) =>
    step
      .trim()
      .replace(/^(?:\w+=\S* +)+/, "")
      .replace(/^ofs exec (?:.*? )?-- /, ""),
  );
  const first = steps.find(
    (step) => step !== "" && !/^(?:cd|export) /.test(step),
  );
  return (first ?? line).trim().split(/\s+/);
}

/**
 * What a line starts, and the word after it: past the starters, their flags and the values of
 * those. The words after it are its arguments, whatever they are called (`prettier test/a.test.ts`).
 */
function startedBy(words: readonly string[]): string {
  let at = 0;
  for (; at < words.length; at += 1) {
    const word = words[at] ?? "";
    // The test runner that Node.js has itself.
    if (word === "--test") return "test";
    // `-r` names a module to `node`; to `pnpm` it says "in every package".
    if (WITH_VALUE.test(word) || (word === "-r" && words[0] === "node"))
      at += 1;
    else if (!/^[-+]/.test(word) && !STARTERS.test(word) && !BETWEEN.test(word))
      break;
  }
  const [started = "", next = ""] = words.slice(at);
  // A script by its file: `scripts/build.mjs` is `build`.
  return `${baseOf(started).replace(/\.\w+$/, "")} ${next}`.trim();
}

const EDITS_FILES = edits("files");

/** A look at files that writes them: `sed -i`, `cat > a.ts`. */
const writes = (name: string, rest: readonly string[]) =>
  (name === "sed" && rest.some((word) => /^(?:-i|--in-place)/.test(word))) ||
  (name === "cat" && rest.some((word) => word.startsWith(">")));

function commandWords(line: string): ActionWords {
  const [program = "", ...rest] = commandOf(line);
  const name = baseOf(program);
  const looks = LOOKS.get(name);
  if (looks !== undefined) return writes(name, rest) ? EDITS_FILES : looks;
  const started = startedBy([name, ...rest]);
  const tool = TOOLS.find(([word]) => word.test(started))?.[1];
  if (tool !== undefined) return runs(tool);
  const [sub] = rest;
  if (name === "git" && sub !== undefined && /^[a-z-]+$/.test(sub))
    return runs(`git ${sub}`);
  return /^[\w.-]+$/.test(name) ? runs(name) : runs("a command");
}

/** `Read src/a.ts (1 - 5)`, `Edit src/a.ts`: how agents call a look at a file or a change of it. */
const OF_FILE = /^(?:Read|Edit|Write|Update) (?<path>\S+\.\w+)(?: \(.*\))?$/;

export function actionWords(call: {
  readonly kind: string;
  /** The command line, or what the agent calls the call. */
  readonly what: string;
}): ActionWords {
  const { kind, what } = call;
  const path = OF_FILE.exec(what)?.groups?.["path"];
  const file = path === undefined ? "a file" : baseOf(path);
  switch (kind) {
    case "execute":
      return commandWords(what);
    case "read":
      return reads(file);
    case "edit":
      return edits(file);
    case "delete":
      return { doing: "Deleting a file", did: "deleted a file" };
    case "move":
      return { doing: "Moving a file", did: "moved a file" };
    case "search":
      return SEARCHES;
    case "fetch":
      return reads("a web page");
    case "think":
      return { doing: "Thinking", did: "thought" };
    default:
      return { doing: "Using a tool", did: "used a tool" };
  }
}
