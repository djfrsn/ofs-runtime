/** The frame of the kit page: a group of specimens under a heading, and one named specimen. */
import type { ReactNode } from "react";
import { SectionTitle } from "../../kit/text.tsx";

export function Specimen(props: {
  readonly name: string;
  readonly children: ReactNode;
}) {
  return (
    <div data-slot="specimen" className="flex min-w-0 flex-col gap-xs">
      <p className="m-0 font-mono text-xs text-faint">{props.name}</p>
      <div className="flex min-w-0 flex-wrap items-center gap-sm">
        {props.children}
      </div>
    </div>
  );
}

export function Group(props: {
  readonly id: string;
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <section aria-labelledby={props.id} className="grid min-w-0 gap-md">
      <SectionTitle id={props.id}>{props.title}</SectionTitle>
      {props.children}
    </section>
  );
}
