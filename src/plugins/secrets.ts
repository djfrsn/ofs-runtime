/**
 * The values of the credentials one process of a plugin was handed (docs/plugins.md,
 * "Credentials"). They are in memory while it runs and nowhere else: what the plugin sends is held
 * against them before the host keeps, shows or repeats any of it.
 */

/** A value as it is, and as it stands inside a text of JSON. */
const formsOf = (value: string): string[] => [
  value,
  JSON.stringify(value).slice(1, -1),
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

  /** The name of a credential whose value is in what the plugin sent; undefined when none is. */
  within(message: unknown): string | undefined {
    if (this.forms.length === 0) return undefined;
    const text = JSON.stringify(message);
    return this.forms.find(([form]) => text.includes(form))?.[1];
  }

  /** The text with each value replaced by its credential's name. */
  hide(text: string): string {
    return this.forms.reduce(
      (hidden, [form, name]) =>
        hidden.replaceAll(form, () => `<credential ${name}>`),
      text,
    );
  }
}
