/**
 * Values that must not be kept, shown or repeated: the credentials one process of a plugin was
 * handed (docs/plugins.md, "Credentials"), which are in memory while it runs and nowhere else, and
 * the secret variables of a turn (`src/harness/secret-text.ts`). A text is held against them
 * before any of it goes on.
 */

/** A line of a value that is shorter says too little to be looked for by itself. */
const LINE_CHARS = 8;

/** The lines of a value of several, each as it is and without the space around it. */
const linesOf = (value: string): string[] =>
  value
    .split(/[\r\n\p{Zl}\p{Zp}]+/u)
    .flatMap((line) => [line, line.trim()])
    .filter((line) => line.length >= LINE_CHARS);

/** A value and each of its lines, as they are and as they stand inside a text of JSON. */
const formsOf = (value: string): string[] => [
  ...new Set(
    [value, ...linesOf(value)].flatMap((text) => [
      text,
      JSON.stringify(text).slice(1, -1),
    ]),
  ),
];

export class Secrets {
  /** Every form of every value with its credential's name, the longest first: one may hold another. */
  private readonly forms: readonly (readonly [form: string, name: string])[];

  /** `values` by the names of their credentials; none of them may be empty. */
  constructor(values: Readonly<Record<string, string>> = {}) {
    this.forms = Object.entries(values)
      .flatMap(([name, value]) =>
        formsOf(value).map((form) => [form, name] as const),
      )
      .toSorted(([a], [b]) => b.length - a.length);
  }

  /** The name of a credential whose value, or a line of it, is in what the plugin sent. */
  within(message: unknown): string | undefined {
    if (this.forms.length === 0) return undefined;
    const text = JSON.stringify(message);
    return this.forms.find(([form]) => text.includes(form))?.[1];
  }

  /** The text with each value, and each line of one, replaced by its credential's name. */
  hide(text: string): string {
    return this.forms.reduce(
      (hidden, [form, name]) =>
        hidden.replaceAll(form, () => `<credential ${name}>`),
      text,
    );
  }
}
