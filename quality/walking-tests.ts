/**
 * The browser tests that go over the whole workbench or the whole page (docs/quality.md, "The tests
 * that walk everything"), and which of them a change can break. Such a test is near no one page, so
 * neither its name nor its imports lead to it from a change. It says what it walks in a line at its
 * top, `// @walks <kinds>`, and that line is the only list there is. The implementer's checkpoint
 * (quality/checkpoint.ts) runs the ones a change can break. Pure functions over texts.
 */

/** What a test can walk, and what in a change makes such a test run. */
export const WALKS = {
  sections:
    "every section of the workbench: a section, a state of one or a component of the kit came or went",
  states: "every state of the pages and the frame: a state of one came or went",
  pages: "every page: the app's list of its pages changed",
  words:
    "words that more than one page says: a sentence this test holds changed",
} as const;

type Walk = keyof typeof WALKS;

/** A changed file with its text at the base and now; undefined where it was not there. */
export interface Change {
  file: string;
  before: string | undefined;
  after: string | undefined;
}

/** The words of the line at a test's top, known or not; undefined for a test without the line. */
export function saidToWalk(text: string): string[] | undefined {
  const [top = ""] = text.split(/^import\b/m);
  const said = /^\/\/ @walks\b(.*)$/m.exec(top)?.[1];
  return said?.split(/\s+/).filter(Boolean);
}

/** A source of the page: not its tests, nor what only they use. */
const PAGE_CODE =
  /^app\/src\/(?!.*\.(?:test|testing)\.[jt]sx?$|test-setup\.ts$)/;

/** By its name, a file the workbench draws from: sections, samples and the made-up server's answers. */
const DRAWN_FROM =
  /(?:^|[-./])(?:bench|benches|made-up|seed|seeded|samples)(?:[-.][\w.-]*)?\.tsx?$/;

/** The components a file of the kit exports. */
const components = (text = "") =>
  [...text.matchAll(/^export (?:const|function|class) ([A-Z]\w*[a-z]\w*)/gm)]
    .map(([, name]) => name)
    .toSorted()
    .join();

/** What of the workbench and the pages can have come or gone with a change of this file. */
function walksOf({ file, before, after }: Change): Walk[] {
  if (!PAGE_CODE.test(file)) return [];
  const walks: Walk[] = [];
  const cameOrWent = before === undefined || after === undefined;
  if (DRAWN_FROM.test(file)) {
    const ofParts = /^app\/src\/(?:kit|view|workbench)\/|\.bench\.tsx$/.test(
      file,
    );
    walks.push(ofParts ? "sections" : "states");
    // The states of a page are a section of the workbench, and a page has one such file.
    if (cameOrWent && /^app\/src\/pages\/.*\.bench\.ts$/.test(file))
      walks.push("sections", "pages");
  }
  if (file.startsWith("app/src/workbench/")) walks.push("sections");
  if (
    /^app\/src\/kit\/.*\.tsx$/.test(file) &&
    (cameOrWent || components(before) !== components(after))
  )
    walks.push("sections");
  if (/^app\/src\/shell\/(?:address|navigation)\.ts$/.test(file))
    walks.push("pages");
  return walks;
}

/** Strings, templates and the text between tags; a comment is matched first, so that it is passed over. */
const SAID =
  /\/\*[\s\S]*?\*\/|(?<![:"'`\w])\/\/.*|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`|(?<=[>}])([^<>{}"`;=]*[A-Za-z][^<>{}"`;=]*)(?=[<{])/g;

/** Everything a source says in words, each as it stands but for the breaks of its lines. */
const saidIn = (text = "") =>
  [...text.matchAll(SAID)]
    .map((found) => found[1] ?? found[2] ?? found[3] ?? "")
    .map((said) => said.replaceAll(/\s+/g, " ").trim())
    .filter(Boolean);

const wordsOf = (text: string) => text.match(/[\p{L}\p{N}]+/gu) ?? [];

/** How many words in a row a test must share with a sentence to be taken to hold it. */
const IN_A_ROW = 3;

/**
 * The runs of words by which a test that holds `said` is found: each three in a row, or all of it
 * when it is shorter, also a word alone: a page says `3 running`, and a name in the code that looks
 * like such a word runs a test too many. A template is cut where a value stands.
 */
const runsOf = (said: string): string[] =>
  said.split(/\$\{[^}]*\}/).flatMap((part) => {
    const words = wordsOf(part);
    if (words.length === 0) return [];
    const size = Math.min(IN_A_ROW, words.length);
    return Array.from(
      { length: words.length - size + 1 },
      (_, at) => ` ${words.slice(at, at + size).join(" ")} `,
    );
  });

/** The runs of words of every sentence that the page's code said and says so no more. */
function editedWords(changes: readonly Change[]): string[] {
  const code = changes.filter(({ file }) => PAGE_CODE.test(file));
  const now = new Set(code.flatMap(({ after }) => saidIn(after)));
  const gone = code
    .flatMap(({ before }) => saidIn(before))
    .filter((said) => !now.has(said));
  return [...new Set(gone.flatMap(runsOf))];
}

/** A text without its comments. */
const bareOf = (text: string) =>
  text.replaceAll(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");

/** The words a test holds, in order; `\s` and its like in a pattern are none. */
const heldBy = (text: string) =>
  ` ${wordsOf(bareOf(text).replaceAll(/\\[a-z]/gi, " ")).join(" ")} `;

/**
 * The walking tests among `tests` (their texts by path) that a change can break: those that walk
 * what may have come or gone with it, and those that hold a sentence it edits. None for a change
 * without page code.
 */
export function walkingTestsOf(
  tests: ReadonlyMap<string, string>,
  changes: readonly Change[],
): string[] {
  const walked = new Set<string>(changes.flatMap(walksOf));
  const edited = editedWords(changes);
  return [...tests]
    .filter(([, text]) => {
      const said = saidToWalk(text);
      if (said === undefined) return false;
      if (said.some((walk) => walked.has(walk))) return true;
      const held = heldBy(text);
      return edited.some((run) => held.includes(run));
    })
    .map(([file]) => file)
    .toSorted();
}

/** What there is to walk: the ids of the workbench's sections, and the pages by their folders. */
export interface Walked {
  sections: readonly string[];
  pages: readonly string[];
}

/** At least half of `all` are in the text, each as `quoted` finds it. */
const namesHalf = (
  text: string,
  all: readonly string[],
  quoted: (name: string) => string,
) =>
  all.length > 0 &&
  all.filter((name) => text.includes(quoted(name))).length >= all.length / 2;

/**
 * How a browser test goes over every section, state or page, read from its text; undefined for one
 * that does not. It knows the ways there are: the suite's lists, the workbench's own links, the
 * app's lists, and a list written by hand that names half of them.
 */
export function walksBy(text: string, all: Walked): string | undefined {
  const code = bareOf(text);
  const lists = [
    ...code.matchAll(
      /import (?!type\b)([^;]*?) from "\.\/(?:every-state|sections[\w-]*)\.js"/g,
    ),
  ];
  if (
    lists.some(([, names = ""]) => !/^\{(?:\s*type \w+,?)*\s*\}$/.test(names))
  )
    return "it takes the suite's list of sections";
  // The last link alone is a place to begin at, and no walk.
  if (
    /"All states"|name: "Sections"|\.bench-nav a(?!"\)\.last\(\))|href\^?='\/workbench/.test(
      code,
    )
  )
    return "it reads the workbench's own links";
  const named = [...code.matchAll(/["'`]([^"'`\s]*app\/src\/[^"'`\s]+)["'`]/g)]
    .map(([, path = ""]) => path.replace(/\.[jt]sx?$/, ".ts"))
    .find(
      (path) =>
        DRAWN_FROM.test(path) ||
        /\/workbench\/|\/shell\/(?:address|navigation)\.ts$/.test(path),
    );
  if (named !== undefined) return `it reads ${named}`;
  if (namesHalf(code, all.sections, (id) => `"${id}"`))
    return "it names half of the sections";
  if (namesHalf(code, all.pages, (page) => `"${page}/`))
    return "it names states of half of the pages";
  return undefined;
}
