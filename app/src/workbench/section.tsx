import type { ReactNode } from "react";

/** One group of tokens, as a named region. */
export function Section(props: {
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <section aria-label={props.title}>
      <h2>{props.title}</h2>
      {props.children}
    </section>
  );
}

/** The value of a token that no mode and no theme changes. */
export function tokenValue(name: string): string {
  return getComputedStyle(document.documentElement)
    .getPropertyValue(`--ofs-${name}`)
    .trim();
}
