/**
 * One thing said on a line, and the rest of what is known of it in a card: while it is pointed at,
 * while it has the keyboard's focus, and after a press, as a finger cannot point.
 */
import type { ReactNode } from "react";
import type { LineFact } from "./line-facts.tsx";
import { Tooltip } from "./tooltip.tsx";

export const SaysMore = (props: {
  readonly facts: readonly LineFact[] | undefined;
  readonly children: ReactNode;
}) => {
  const { facts = [], children } = props;
  return facts.length === 0 ? (
    children
  ) : (
    <Tooltip text="" facts={facts} stays>
      <span className="ofs-says-more" tabIndex={0}>
        {children}
      </span>
    </Tooltip>
  );
};
