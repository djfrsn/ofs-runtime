/**
 * The fake `gh` of `fake-gh.ts` as a shell script. On Windows, where a script cannot be started as a
 * program, `shellGh` gives that one instead.
 * A start of `node` takes some 40 ms, one of `sh` a few, and the tests call `gh` for many hundreds
 * of answers. The program is the same for every test; what it answers is a second script, written
 * from the test's replies, that it reads. It starts no program of its own, but for a download and a
 * call that never answers.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { passFakeGh } from "./delivery.js";
import { fakeGh, type FakeGh, type GhCall, type GhReply } from "./fake-gh.js";

/** Ends a field and a record of the log: neither stands in an argument of a `gh` call. */
const FIELD = "\u001f";
const RECORD = "\u001e";

/** The program: `OFS_FAKE_GH_SCRIPT` is what `answersOf` wrote. */
const SHELL_GH = `#!/bin/sh
. "$OFS_FAKE_GH_SCRIPT"
`;

/** One word of a shell command, whatever it holds. */
const quoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

const print = (text: string | undefined, to = "") =>
  text === undefined || text === ""
    ? ""
    : `  printf '%s' ${quoted(text)}${to}\n`;

/** What says that the one-shot reply `index` was used; the scripts of a test do not share it. */
const usedFile = (used: string, index: number) => quoted(`${used}-${index}`);

function condition(reply: GhReply, index: number, used: string): string {
  const words = reply.match.map(
    (word, at) => `[ "\${${at + 1}}" = ${quoted(word)} ]`,
  );
  const unused = reply.once ? [`[ ! -e ${usedFile(used, index)} ]`] : [];
  return [`[ $# -ge ${words.length} ]`, ...words, ...unused].join(" && ");
}

function download({ name, text }: { name: string; text: string }): string {
  return `  while [ $# -gt 0 ] && [ "$1" != --dir ]; do shift; done
  if [ $# -lt 2 ]; then echo "fake gh: a download without --dir" >&2; exit 9; fi
  mkdir -p "$2"
  printf '%s' ${quoted(text)} >"$2"/${quoted(name)}
`;
}

function answer(reply: GhReply, index: number): string {
  return `${index})
${reply.hangs ? "  exec sleep 1000000\n" : ""}${
  reply.download ? download(reply.download) : ""
}${print(reply.stdout)}${print(reply.stderr, " >&2")}  exit ${reply.exitCode ?? 0} ;;
`;
}

/**
 * The script that answers with the first of `replies` that matches a call, after it wrote the call
 * to the log. A one-shot reply leaves a file named `used` and its number.
 */
function answersOf(replies: readonly GhReply[], used: string): string {
  const choices = replies.map(
    (reply, index) =>
      `if ${condition(reply, index, used)}; then
  reply=${index}
${reply.once ? `  : >${usedFile(used, index)}\n` : ""}el`,
  );
  const choose = choices.length === 0 ? "" : `${choices.join("")}se :\nfi\n`;
  // The folder without links, as node says it. One `printf`, so that a call is written at once.
  return `reply=-1
${choose}cd -P .
printf '%s${FIELD}' "$reply" "$PWD" "\${GH_TOKEN+=$GH_TOKEN}" "\${GH_HOST+=$GH_HOST}" \\
  "\${GITHUB_TOKEN+=$GITHUB_TOKEN}" "$@" '${RECORD}' >>"$OFS_FAKE_GH_LOG"
case $reply in
${replies.map(answer).join("")}esac
echo "fake gh: no scripted reply for: $*" >&2
exit 9
`;
}

/** The value of a variable the script wrote as `=<value>`, or as nothing when it was not set. */
const valueOf = (field: string | undefined) =>
  field?.startsWith("=") ? field.slice(1) : undefined;

/** The calls in the log, in order. */
function callsIn(log: string): GhCall[] {
  return log
    .split(`${RECORD}${FIELD}`)
    .slice(0, -1)
    .map((line) => {
      const [reply, cwd = "", token, host, github, ...args] = line
        .split(FIELD)
        .slice(0, -1);
      return {
        args,
        cwd,
        reply: Number(reply),
        env: {
          GH_TOKEN: valueOf(token),
          GH_HOST: valueOf(host),
          GITHUB_TOKEN: valueOf(github),
        },
      };
    });
}

/** The folder with the one program of the whole test run, as `fake-gh.ts` keeps its own. */
let shared: string | undefined;
function sharedBin(): string {
  if (shared !== undefined) return shared;
  const run = process.env["OFS_FIXTURE_RUN"];
  let bin: string;
  if (run !== undefined && run !== "") bin = join(run, "gh-shell-bin");
  else {
    const own = mkdtempSync(join(tmpdir(), "ofs-gh-shell-bin-"));
    process.once("exit", () => rmSync(own, { recursive: true, force: true }));
    bin = own;
  }
  mkdirSync(bin, { recursive: true });
  const target = join(bin, "gh");
  if (!existsSync(target)) {
    // Renamed into place whole: another worker of the run may be starting it.
    const own = `${target}.${process.pid}.tmp`;
    writeFileSync(own, SHELL_GH, { mode: 0o755 });
    renameSync(own, target);
  }
  shared = bin;
  return bin;
}

/** How many scripts this process wrote: each keeps its own count of the one-shot replies used. */
let scripts = 0;

/** Writes the answers of `replies`, whole at once: a `gh` may be reading the ones before. */
function writeAnswers(file: string, replies: readonly GhReply[]): void {
  scripts += 1;
  const next = `${file}.${scripts}`;
  writeFileSync(next, answersOf(replies, `${file}.used-${scripts}`));
  renameSync(next, file);
}

/** `fakeGh`, with a program that starts several times faster than `node`. */
export function shellGh(
  dir: string,
  replies: readonly GhReply[],
  options: { found?: boolean } = {},
): FakeGh {
  if (process.platform === "win32" || options.found === false)
    return fakeGh(dir, replies, options);
  const bin = sharedBin();
  const log = join(dir, "fake-gh.log");
  const script = join(dir, "fake-gh.sh");
  writeFileSync(log, "");
  writeAnswers(script, replies);
  const path = `${bin}${delimiter}${process.env["PATH"] ?? ""}`;
  return {
    bin,
    passNames: ["OFS_FAKE_GH_LOG", "OFS_FAKE_GH_SCRIPT"],
    env: {
      PATH: path,
      Path: path,
      OFS_FAKE_GH_LOG: log,
      OFS_FAKE_GH_SCRIPT: script,
    },
    calls: () => callsIn(readFileSync(log, "utf8")),
    script: (next) => writeAnswers(script, next),
  };
}

/** `setupGh` of `delivery.ts` with `shellGh`. */
export function setupShellGh(
  dir: string,
  home: string,
  replies: readonly GhReply[],
): FakeGh {
  const gh = shellGh(dir, replies);
  passFakeGh(home, gh);
  return gh;
}
