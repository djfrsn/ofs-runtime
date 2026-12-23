/** The command of New task: what a shell reads back from it, and what it refuses to be built from. */
import { execFileSync } from "node:child_process";
import { expect, test } from "vitest";
import {
  attachProblem,
  commandOf,
  type Entered,
  nameProblem,
  quoted,
  ticketProblem,
} from "./command.ts";

const entered = (other: Partial<Entered> = {}): Entered => ({
  factory: "storefront-00000001",
  request: "Fix the login",
  ticket: "",
  name: "",
  criteria: "",
  attach: [],
  ...other,
});

/** The words a POSIX shell makes of the command, after `ofs`. */
function wordsOf(command: string): string[] {
  expect(command.startsWith("ofs run ")).toBe(true);
  const printed = execFileSync(
    "sh",
    ["-c", `printf '%s\\0' ${command.slice("ofs ".length)}`],
    { encoding: "utf8", env: { ...process.env, HOME: "/made-up-home" } },
  );
  return printed.split("\0").slice(0, -1);
}

/** What `ofs run` would be given, as its option parser reads the words: `--`, `--flag=value`. */
function readBack(words: readonly string[]) {
  const [run, ...rest] = words;
  expect(run).toBe("run");
  const options: [string, string][] = [];
  const positional: string[] = [];
  for (let at = 0; at < rest.length; at += 1) {
    const word = rest[at] ?? "";
    if (word === "--") {
      positional.push(...rest.slice(at + 1));
      break;
    }
    const joined = /^(--[a-z]+)=([\s\S]*)$/.exec(word);
    if (joined !== null) options.push([joined[1] ?? "", joined[2] ?? ""]);
    else if (word.startsWith("--")) {
      options.push([word, rest[at + 1] ?? ""]);
      at += 1;
    } else positional.push(word);
  }
  return { positional, options };
}

test("the plain command is the one docs/cli.md writes", () => {
  expect(
    commandOf(
      entered({
        request: "The login form refuses valid passwords",
        name: "Fix login",
        ticket: "OFS-13",
        criteria: "criteria.txt",
        attach: ["design.html", "notes.md"],
      }),
    ),
  ).toBe(
    "ofs run 'The login form refuses valid passwords' --factory storefront-00000001 --ticket OFS-13 --name 'Fix login' --criteria criteria.txt --attach design.html --attach notes.md",
  );
});

test("a field that is empty, or only spaces, has no flag", () => {
  expect(commandOf(entered({ ticket: "  ", name: " ", criteria: "\t" }))).toBe(
    "ofs run 'Fix the login' --factory storefront-00000001",
  );
});

test("the space around a field is not in the command", () => {
  expect(
    commandOf(entered({ request: "  Fix it \n", ticket: " OFS-13 " })),
  ).toBe("ofs run 'Fix it' --factory storefront-00000001 --ticket OFS-13");
});

test.each([
  ["plain", "plain"],
  ["a/path.to-file_1:2@x+y,z", "a/path.to-file_1:2@x+y,z"],
  ["", "''"],
  ["two words", "'two words'"],
  ["it's", "'it'\\''s'"],
  ["-dash", "'-dash'"],
  ["~home", "'~home'"],
  ["=zsh", "'=zsh'"],
  ["#key", "'#key'"],
  ["a=b", "'a=b'"],
  ["$HOME", "'$HOME'"],
])("%j is written %s", (word, written) => {
  expect(quoted(word)).toBe(written);
});

const HOSTILE = [
  `Don't "quote" me`,
  "$HOME and ${HOME} and $(echo no) and `echo no`",
  "a line\nand another\n\n\tand a tab",
  "-starts with a dash",
  "--name looks like a flag",
  "\\ back\\slash\\",
  "; rm -rf / && echo | cat > file < other &",
  "* ? [a-z] {a,b} ~ ! # % ^",
  "'",
  "''''",
  "ünï©ødé 文字 🏭",
  " spaces inside   kept ",
];

test.skipIf(process.platform === "win32").each(HOSTILE)(
  "a shell reads back what was typed: %j",
  (text) => {
    const typed = entered({
      factory: text.trim(),
      request: text,
      name: text.replaceAll(/\s/g, " "),
      criteria: text,
      attach: [`${text.trim()}.md`, "-other file.txt"],
    });
    const command = commandOf(typed);
    expect(command).toBeDefined();
    const { positional, options } = readBack(wordsOf(command ?? ""));
    expect(positional).toEqual([text.trim()]);
    expect(options).toEqual([
      ["--factory", text.trim()],
      ["--name", text.replaceAll(/\s/g, " ").trim()],
      ["--criteria", text.trim()],
      ["--attach", `${text.trim()}.md`],
      ["--attach", "-other file.txt"],
    ]);
  },
);

test("a request that begins with a dash stands last, after --", () => {
  expect(commandOf(entered({ request: "-v is ignored" }))).toBe(
    "ofs run --factory storefront-00000001 -- '-v is ignored'",
  );
});

test("a value that begins with a dash is joined to its flag", () => {
  expect(commandOf(entered({ name: "-x", ticket: "-1" }))).toBe(
    "ofs run 'Fix the login' --factory storefront-00000001 --ticket='-1' --name='-x'",
  );
});

test("there is no command without a request, or with a field that would be refused", () => {
  expect(commandOf(entered({ request: " \n " }))).toBeUndefined();
  expect(commandOf(entered({ ticket: "a/b" }))).toBeUndefined();
  expect(commandOf(entered({ name: "x".repeat(101) }))).toBeUndefined();
});

test.each([
  "OFS-13",
  "0.2.5-2",
  "X-search_index",
  "#12",
  "CON",
  "t-ABCD",
  "t-abc",
  "a".repeat(64),
])("%s is a ticket key", (key) => {
  expect(ticketProblem(key)).toBeUndefined();
});

test.each([
  ["a".repeat(65), /at most 64 characters; this one has 65/],
  ["a b", /letters, digits/],
  ["a/b", /letters, digits/],
  [".a", /begin with a dot/],
  ["a..b", /two dots/],
  ["CON.1", /device name/],
  ["com1.x", /device name/],
  ["t-k3m9qa", /shaped like a task id/],
])("%s is refused as a ticket key", (key, why) => {
  expect(ticketProblem(key)).toMatch(why);
});

test("a name is one line of at most 100 characters", () => {
  expect(nameProblem("")).toBeUndefined();
  expect(nameProblem("é".repeat(100))).toBeUndefined();
  expect(nameProblem("🏭".repeat(100))).toBeUndefined();
  expect(nameProblem("x".repeat(101))).toMatch(/this one has 101/);
  expect(nameProblem("a\u0007b")).toMatch(/one line of plain text/);
  expect(nameProblem("a\u2028b")).toMatch(/one line of plain text/);
});

test("a document is one of four kinds of file, attached once", () => {
  expect(attachProblem("docs/Design.HTML", [])).toBeUndefined();
  expect(attachProblem("a.htm", [])).toBeUndefined();
  expect(attachProblem("a.md", [])).toBeUndefined();
  expect(attachProblem("a.txt", ["b.txt"])).toBeUndefined();
  expect(attachProblem("", [])).toMatch(/Type the path/);
  expect(attachProblem("a.png", [])).toMatch(/\.html, \.htm, \.md or \.txt/);
  expect(attachProblem("a.md", ["a.md"])).toMatch(/attached already/);
});
