/**
 * The words of `ofs doctor` for a reader who is not at the machine. The command prints them to the
 * person whose machine it is, so they name its folders, and an error of a program may quote
 * anything. Here every folder and every credential is taken out before a text is split or cut.
 */
import { homedir, tmpdir } from "node:os";
import { isAbsolute } from "node:path";
import { withEnvFile } from "../../exec/home.js";
import { isObject, isString } from "../../load/json.js";
import type { MachineConfig } from "../../registry/config.js";
import type { DoctorCheckView } from "./api/doctor-types.js";

/** An address. It holds slashes and is no folder. */
const ADDRESS = /(\bhttps?:\/\/[^\s'"`(),;<>]+)/;

/** How an absolute path starts: `/`, `~/`, `~name/`, `C:\` or `\\`. */
const START = String.raw`(?:~[\w.-]*|[A-Za-z]:)?[/\\]`;
/**
 * The rest of a path, once it has started. A name in it may hold a space, so it goes on to the last
 * separator of its clause and then to the end of that word. Words between two paths of one clause
 * may go with them: too much is taken out rather than a piece of a folder left in. It stops before
 * another path that starts after a space, at `: `, and at a character no path here holds.
 */
const REST = [
  String.raw`(?:(?:[^\s"${"`"};<>:$]|:(?!\s)|\$(?!OFS_HOME)|<credential>`,
  String.raw`|[^\S\r\n](?!~?[/\\]|[A-Za-z]:[/\\]))*[/\\])?`,
  String.raw`(?:[^\s'"${"`"}(),;\]<>]|<credential>)*`,
].join("");

/** A path in quotes ends where they do, whatever it holds. */
const QUOTED_PATH = new RegExp(
  String.raw`(?<=(['"${"`"}]))${START}[^\r\n]*?(?=\1)`,
  "gu",
);
/** Not a slash inside a relative path (`node_modules/bin`, `./x`) or alone (`a / b`). */
const BARE_PATH = new RegExp(
  String.raw`(?<![\p{L}\p{N}_.*])(?:${START}|<credential>[/\\])(?=[^\s'"${"`"}(),;\]>])${REST}`,
  "gu",
);

/** What stands for a path; the full stop or colon after it is the sentence's. */
const asPath = (path: string) => `<path>${/[.:]*$/.exec(path)?.[0] ?? ""}`;

/** `text` with every absolute path replaced, addresses left alone. */
export function withoutPaths(text: string): string {
  return text
    .split(ADDRESS)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part.replace(QUOTED_PATH, asPath).replace(BARE_PATH, asPath),
    )
    .join("");
}

/** A known path in a pattern, and not as the start of a longer name (`/srv/a` in `/srv/ab`). */
const known = (path: string) =>
  `${path.replace(/[\\^$.*+?()[\]{}|/]/g, String.raw`\$&`)}${String.raw`(?![\p{L}\p{N}_-]|\.[\p{L}\p{N}])`}`;

/** A variable whose value is taken for a credential, by its name. */
const CREDENTIAL_NAME = /TOKEN|KEY|SECRET|PASS|CREDENTIAL|AUTH|COOKIE|_PAT$/i;

/** Shorter values are switches (`1`, `true`): replacing them would garble every text. */
const MIN_CREDENTIAL = 6;

/** What is a credential by its form, wherever it came from. */
const CREDENTIAL_FORMS: readonly RegExp[] = [
  /-----BEGIN[\s\S]*?(?:-----END[^-]*-----|$)/g,
  /\b(?:sk-|gh[opsur]_|github_pat[_]|glpat-|xox[a-z]-|AKIA|eyJ)[\w.-]{8,}/g,
  /\bBearer\s+\S+/gi,
];

/** The user and password of an address, and what it asks for after its path: each may be a token. */
const ADDRESS_SIGN_IN = /(:\/\/)[^\s/@]+@/g;
const ADDRESS_QUERY = /(\bhttps?:\/\/[^\s?]+)\?\S+/g;

/** Every text anywhere in a value of the config. */
function textsIn(value: unknown): string[] {
  if (isString(value)) return [value];
  return value instanceof Object ? Object.values(value).flatMap(textsIn) : [];
}

/**
 * Every value that must not be sent: of a variable, of the environment or the home's env file,
 * that is named as a credential or that an identity reads; and all of an adapter's own
 * environment, of which the runtime shows no value whatever its name.
 */
function credentials(
  config: MachineConfig | undefined,
  env: NodeJS.ProcessEnv,
): string[] {
  const read = new Set(
    Object.values(config?.identities ?? {}).flatMap((source) =>
      source.source === "env" ? [source.name] : [],
    ),
  );
  const values = Object.entries(withEnvFile(env))
    .filter(([name]) => read.has(name) || CREDENTIAL_NAME.test(name))
    .map(([, value]) => value ?? "");
  const own = Object.values(config?.adapters ?? {}).flatMap((adapter) =>
    isObject(adapter) ? textsIn(adapter["env"]) : [],
  );
  return [...values, ...own]
    .map((value) => value.trim())
    .filter((value) => value.length >= MIN_CREDENTIAL);
}

/**
 * The folders this machine is known to have. `withoutPaths` finds a path by its shape and cannot
 * tell a space in its last name from the end of it, so a known one is taken out first. One of a
 * single name (`/bin`) is left to it, since that is also a piece of `node_modules/bin`.
 */
function folders(config: MachineConfig | undefined): string[] {
  return [homedir(), tmpdir(), process.cwd(), ...textsIn(config)]
    .filter((path) => isAbsolute(path))
    .map((path) => path.replace(/[\\/]+$/, ""))
    .filter((path) => /[\\/].+[\\/\s]/.test(path));
}

const longestFirst = (texts: readonly string[]) =>
  [...new Set(texts)].toSorted((a, b) => b.length - a.length);

/**
 * A function that takes this machine's folders and credentials out of a text. Of `prose`, which
 * people wrote for others to read, it takes out only those this machine is known to have: what
 * merely has the shape of a path, and what an address asks for, stay.
 */
export function cleaner(
  home: string,
  config: MachineConfig | undefined,
  env: NodeJS.ProcessEnv,
  { prose = false }: { prose?: boolean } = {},
): (text: string) => string {
  const secret = longestFirst(credentials(config, env));
  const atHome = new RegExp(known(home), "gu");
  const paths = longestFirst(folders(config));
  // Made for a path that a text holds: a config may name thousands, and a text holds one or two.
  const wholes = new Map<string, RegExp>();
  const wholeOf = (path: string): RegExp => {
    const made = wholes.get(path);
    if (made !== undefined) return made;
    // With all that is under it: `<path>/.ssh` would still name a folder.
    const whole = new RegExp(
      String.raw`${known(path)}(?:(?=[/\\])${REST})?`,
      "gu",
    );
    wholes.set(path, whole);
    return whole;
  };
  return (text) => {
    let out = text;
    for (const value of secret) out = out.replaceAll(value, "<credential>");
    for (const form of CREDENTIAL_FORMS)
      out = out.replace(form, "<credential>");
    out = out.replace(ADDRESS_SIGN_IN, "$1");
    if (!prose) out = out.replace(ADDRESS_QUERY, "$1");
    // By the name every document gives it: a fix may say to write a file there.
    out = out.replace(atHome, () => "$OFS_HOME");
    for (const path of paths)
      if (out.includes(path)) out = out.replace(wholeOf(path), asPath);
    return prose ? out : withoutPaths(out);
  };
}

/**
 * Where a line of `ofs doctor` turns from what is wrong to what to do: its last clause, which
 * starts with one of these words, or a few words in brackets at its end. The checks, and the
 * errors they pass on, are written so; `test/ui/doctor-checks.test.ts` holds the lines there are.
 */
const FIX_CLAUSE =
  /[;.]\s+((?:run: |map it with: |install it |change it with: |name the branch: |add it under |they are copied |Sign in to ).*)$/;
const FIX_IN_BRACKETS = /\s\((needs \d+ or later|reinstall ofs-runtime)\)$/;
/** Under a failed sign-in, when another agent is installed here. */
const OTHER_AGENT = "one signed-in agent is enough";
/** Last on a warning, after what to do. */
const UNUSED = " (no registered factory uses it)";

/** What a check found, in one line, and what to do about it where the doctor says so. */
type Said = Pick<DoctorCheckView, "message" | "fix">;

export function messageAndFix(
  status: DoctorCheckView["state"],
  detail: string,
): Said {
  const [whole = "", ...under] = detail
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line !== "");
  if (status === "ok") return { message: [whole, ...under].join("; ") };
  const unused = whole.endsWith(UNUSED) ? UNUSED : "";
  const first = whole.slice(0, whole.length - unused.length);
  const found = FIX_CLAUSE.exec(first) ?? FIX_IN_BRACKETS.exec(first);
  const said = found === null ? first : first.slice(0, found.index);
  const isOther = (line: string) => line.startsWith(OTHER_AGENT);
  const message = [
    `${said}${unused}`,
    ...under.filter((line) => !isOther(line)),
  ].join("; ");
  const fix = [found?.[1] ?? "", ...under.filter(isOther)]
    .filter((line) => line !== "")
    .join("; ");
  return fix === "" ? { message } : { message, fix };
}
