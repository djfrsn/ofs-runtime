/** A row that opens in place to say more. */
import type { ReactNode } from "react";
import "./disclosure.css";
import { Icon } from "./icon.tsx";

export const Disclosure = (props: {
  readonly title: string;
  /** What it is about, at the end of the row; cut when it is long. */
  readonly beside: string;
  readonly children: ReactNode;
}) => (
  <details className="ofs-disclosure">
    <summary className="ofs-disclosure-row">
      <Icon name="next" />
      <span className="ofs-disclosure-title">{props.title}</span>
      <span className="ofs-disclosure-beside" title={props.beside}>
        {props.beside}
      </span>
    </summary>
    <div className="ofs-disclosure-body">{props.children}</div>
  </details>
);
