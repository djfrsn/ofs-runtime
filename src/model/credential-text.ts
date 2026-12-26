/** What is a credential in a text: by the name of its variable, or by its form. */

/** A variable whose value is taken for a credential, by its name. */
export const CREDENTIAL_NAME =
  /TOKEN|KEY|SECRET|PASS|CREDENTIAL|AUTH|COOKIE|_PAT$/i;

/** Shorter values are switches (`1`, `true`): replacing them would garble every text. */
export const MIN_CREDENTIAL = 6;

/** What is a credential by its form, wherever it came from. */
const CREDENTIAL_FORMS: readonly RegExp[] = [
  // With a whole first line: a text that only speaks of `-----BEGIN` is not cut there.
  /-----BEGIN [A-Z0-9 ]+-----[\s\S]*?(?:-----END[^-]*-----|$)/g,
  /\b(?:sk-|gh[opsur]_|github_pat[_]|glpat-|xox[a-z]-|AKIA|eyJ)[\w.-]{8,}/g,
  /\bBearer\s+\S+/gi,
];

/** The user and password of an address. */
const ADDRESS_SIGN_IN = /(:\/\/)[^\s/@]+@/g;

/** The text with everything that has the form of a credential replaced. */
export function withoutCredentialForms(text: string): string {
  let out = text;
  for (const form of CREDENTIAL_FORMS) out = out.replace(form, "<credential>");
  return out.replace(ADDRESS_SIGN_IN, "$1");
}
