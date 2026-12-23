/**
 * The words of `ofs doctor` for a reader who is not at the machine. The command prints them to the
 * person whose machine it is, so they name its folders, and an error of a program may quote
 * anything. Here every folder and every credential is taken out before a text is split or cut.
 */
import { homedir, tmpdir } from "node:os";
import { isAbsolute } from "node:path";
import { withEnvFile } from "../../exec/home.js";
import { isObject, isString } from "../../load/json.js";
import { scrubPaths } from "../../model/commands.js";
import type { MachineConfig } from "../../registry/config.js";
import type { DoctorCheckView } from "./api/doctor-types.js";

/** An address. It holds slashes and is no folder. */
const ADDRESS = /(\bhttps?:\/\/[^\s'"`(),;<>]+)/;

/** `text` with every absolute path replaced, addresses left alone. */
export function withoutPaths(text: string): string {
  return text
    .split(ADDRESS)
    .map((part, index) => (index % 2 === 1 ? part : scrubPaths(part)))
    .join("");
}

/** A variable whose value is taken for a credential, by its name. */
const CREDENTIAL_NAME = /TOKEN|KEY|SECRET|PASS|CREDENTIAL|AUTH|COOKIE|_PAT$/i;

/** Shorter values are switches (`1`, `true`): replacing them would garble every text. */
const MIN_CREDENTIAL = 6;

/** What is a credential by its form, wherever it came from. */
const CREDENTIAL_FORMS: readonly RegExp[] = [
  /-----BEGIN[\s\S]*?(?:-----END[^-]*-----|$)/g,
  /\b(?:sk-|gh[opsur]_|github_pat_|glpat-|xox[a-z]-|AKIA|eyJ)[\w.-]{8,}/g,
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
 * The folders this machine is known to have. `withoutPaths` finds a path by its shape and stops
 * at a space, so a known one is taken out whole first. One of a single name (`/bin`) is left to
 * it, since that is also a piece of `node_modules/bin`.
 */
function folders(config: MachineConfig | undefined): string[] {
  return [homedir(), tmpdir(), process.cwd(), ...textsIn(config)].filter(
    (path) => isAbsolute(path) && /[\\/].+[\\/\s]/.test(path),
  );
}

const longestFirst = (texts: readonly string[]) =>
  [...new Set(texts)].toSorted((a, b) => b.length - a.length);

/** A function that takes this machine's folders and credentials out of a text. */
export function cleaner(
  home: string,
  config: MachineConfig | undefined,
  env: NodeJS.ProcessEnv,
): (text: string) => string {
  const secret = longestFirst(credentials(config, env));
  const known = longestFirst(folders(config));
  return (text) => {
    let out = text;
    for (const value of secret) out = out.replaceAll(value, "<credential>");
    for (const form of CREDENTIAL_FORMS)
      out = out.replace(form, "<credential>");
    out = out.replace(ADDRESS_SIGN_IN, "$1").replace(ADDRESS_QUERY, "$1");
    // By the name every document gives it: a fix may say to write a file there.
    out = out.replaceAll(home, () => "$OFS_HOME");
    for (const path of known) out = out.replaceAll(path, "<path>");
    return withoutPaths(out);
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
