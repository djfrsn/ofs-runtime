/**
 * What of a result must not be written to disk (docs/harness.md, "What came back"): the values of
 * the turn's secret variables, what has the form of a token, and the contents of secret files.
 */
import { basename } from "node:path";
import {
  CREDENTIAL_NAME,
  MIN_CREDENTIAL,
  withoutCredentialForms,
} from "../model/credential-text.js";
import { Secrets } from "../model/secrets.js";
import { commandWords } from "./permissions-state.js";

export type Env = Readonly<Record<string, string | undefined>> | undefined;

/** `GIT_AUTHOR_NAME` names a person and no credential. */
const NO_CREDENTIAL = /AUTHOR/i;

const secretsOf = (env: Env = {}): Secrets =>
  new Secrets(
    Object.fromEntries(
      Object.entries(env).flatMap(([name, raw]) => {
        const value = raw?.trim() ?? "";
        return CREDENTIAL_NAME.test(name) &&
          !NO_CREDENTIAL.test(name) &&
          value.length >= MIN_CREDENTIAL
          ? [[name, value]]
          : [];
      }),
    ),
  );

/** Replaces the secrets of these environments, and every known form of a token, in a text. */
export function hider(...envs: readonly Env[]): (text: string) => string {
  const secrets = envs.map(secretsOf);
  return (text) =>
    withoutCredentialForms(
      secrets.reduce((hidden, one) => one.hide(hidden), text),
    );
}

/** Files that hold credentials, by name: env files, keys, and where programs keep a sign-in. */
const SECRET_FILES: readonly RegExp[] = [
  /^\.env(?:\.(?!example$|sample$|template$|dist$).+)?$/i,
  /.\.(?:pem|key|p8|p12|pfx|jks|keystore)$/i,
  /^id_(?:rsa|dsa|ecdsa|ed25519)(?:_sk)?$/,
  /^\.(?:netrc|npmrc|pgpass|git-credentials)$/,
  /^\.?credentials(?:\.json)?$/,
  /^auth\.json$/,
];

export function isSecretFile(path: string): boolean {
  const name = basename(path);
  return SECRET_FILES.some((form) => form.test(name));
}

/** Words of a command that read like a secret file and are none: a search for it, a filter of `jq`. */
const NO_FILE = /^(?:credentials$|\.[^/]+\.key$)/;
/** An option that gives a program its environment, and prints none of it. */
const ENV_FILE = /--env-file(?:-if-exists)?(?:=|\s+)\S+/g;

/** Whether a command line names a secret file in one of its words, by a pattern too (`.env*`). */
export const namesSecretFile = (command: string): boolean =>
  commandWords(command.replace(ENV_FILE, "")).some(
    (word) => !NO_FILE.test(word) && isSecretFile(word.replace(/\*+$/, "")),
  );

/** The file a line of a search begins with: of a match (`file:`), and of a line beside one (`file-3-`). */
const LINE_FILES: readonly RegExp[] = [
  /^((?:[A-Za-z]:)?[^\s:][^:\n]*):/,
  /^(\S.*?)-\d+-/,
];

function withoutSecretMatch(line: string): string {
  for (const form of LINE_FILES) {
    const file = form.exec(line)?.[1];
    // A path of Windows, whatever this machine is.
    if (file !== undefined && isSecretFile(file.replaceAll("\\", "/")))
      return `${file}: <not kept: a secret file>`;
  }
  return line;
}

/** The text without what a wider search found in a secret file. */
export const withoutSecretMatches = (text: string): string =>
  text.split("\n").map(withoutSecretMatch).join("\n");
