/** A heading under a section heading (level 4), which the kit's SectionTitle does not offer. */
import type { ReactNode } from "react";

export function SubTitle(props: {
  readonly id?: string;
  readonly children: ReactNode;
}) {
  return (
    <h4
      id={props.id}
      data-slot="sub-title"
      className="m-0 mt-md mb-xs font-heading text-sm font-semibold text-ink-2"
    >
      {props.children}
    </h4>
  );
}
