/**
 * The text of one file, as it is: its name over it, that it is only read here, what can be done
 * with it, and the text in the type of identifiers. It scrolls sideways before it breaks a line.
 */
import type { ReactNode } from "react";
import "./card.css";
import "./file-text.css";
import { Icon } from "./icon.tsx";

export const FileText = (props: {
  /** The file's name, by its place in what it is a file of. */
  readonly name: string;
  readonly text: string;
  /** At the end of the name's line. */
  readonly action?: ReactNode;
}) => (
  <section className="kit-box ofs-file" aria-label={props.name}>
    <div className="ofs-file-head">
      <Icon name="file" />
      <h2 className="ofs-file-name">{props.name}</h2>
      <span className="ofs-file-note">
        <Icon name="lock" size="small" />
        Read-only
      </span>
      {props.action}
    </div>
    {/* biome-ignore lint/a11y/noNoninteractiveTabindex: what scrolls is reached by keyboard */}
    <pre className="ofs-file-text" tabIndex={0}>
      {props.text}
    </pre>
  </section>
);
