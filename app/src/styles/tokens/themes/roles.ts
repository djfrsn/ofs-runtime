/**
 * What a built-in theme is made from: the colours its palette publishes, by the part each plays
 * here, once for light and once for dark. `derive.ts` makes every colour token from them, and
 * `../themes.css` is what it made. A theme sets colours only (docs/design/language.md).
 */

/** One mode of a palette. A part left out is made from the others (`derive.ts` says how). */
export interface Roles {
  /** The page's ground. */
  readonly window: string;
  readonly card?: string;
  readonly sidebar?: string;
  /** The ground under a graph, the furthest back. */
  readonly canvas?: string;
  readonly hover?: string;
  readonly active?: string;
  readonly line?: string;
  /** The strongest text. */
  readonly ink: string;
  /** Running text. */
  readonly body?: string;
  /** Text said in passing. */
  readonly sub?: string;
  /** What is off. */
  readonly faint?: string;
  /** Links, the focus ring, what is selected. */
  readonly accent: string;
  /** The fill of a primary button and of what is chosen; the accent where left out. */
  readonly primary?: string;
  /** What failed. */
  readonly red: string;
  /** What is done. */
  readonly green: string;
  /** What waits on a person. */
  readonly yellow: string;
  /** What runs. */
  readonly blue: string;
  readonly purple: string;
  readonly orange: string;
  readonly pink: string;
  readonly teal: string;
}

export interface Palette {
  /** The value of `data-theme`. */
  readonly id: string;
  /** Whose palette it is, where its values were read, and under which licence. */
  readonly source: string;
  readonly light: Roles;
  readonly dark: Roles;
}
