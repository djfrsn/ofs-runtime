/** Several workers of a stage as one line, "3 workers", that opens to a line for each. */
import type { ReactNode } from "react";
import { LineFold } from "./line-fold.tsx";

export const WorkersFold = (props: {
  readonly count: number;
  /** Something under it was opened from elsewhere, as by the address: it opens with it. */
  readonly opens?: boolean;
  readonly onClose?: () => void;
  readonly children: ReactNode;
}) => (
  <li className="ofs-stage-workers-fold">
    <LineFold
      look="line"
      title={`${props.count} workers`}
      opens={props.opens}
      onClose={props.onClose}
    >
      <ul aria-label={`${props.count} workers`}>{props.children}</ul>
    </LineFold>
  </li>
);
