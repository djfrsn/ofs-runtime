/** A page of cards with narrower cards beside them, which go under them where there is no room. */
import type { ReactNode } from "react";
import "./with-aside.css";

export const WithAside = (props: {
  /** What the cards beside are, for a screen reader. */
  readonly label: string;
  readonly aside: ReactNode;
  readonly children: ReactNode;
}) => (
  <div className="kit-with-aside">
    <div className="kit-with-aside-main">{props.children}</div>
    <aside className="kit-with-aside-side" aria-label={props.label}>
      {props.aside}
    </aside>
  </div>
);
