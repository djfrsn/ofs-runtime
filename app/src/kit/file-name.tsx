/**
 * The name of a file, as the way to it: a link that opens it in the person's code editor, a link to
 * it on its forge, or its text alone with why it leads nowhere. It takes the type of what it stands in.
 */
import "./file-name.css";
import { Icon } from "./icon.tsx";
import { addressOf } from "./place.ts";
import { Tooltip } from "./tooltip.tsx";

export type FileWay =
  | {
      readonly kind: "editor";
      /** What asks the server to open it. */
      readonly address: string;
      /** Asks for it in place of the browser, which would show a refusal as a page of its own. */
      readonly onOpen: () => void;
    }
  | {
      readonly kind: "none";
      readonly why: string;
      /** Where it is on its forge, when it is there. */
      readonly forge?: string | undefined;
    };

/** The name with its folders quieter than the file itself. */
function Parted({ text }: { readonly text: string }) {
  const at = text.lastIndexOf("/") + 1;
  if (at === 0) return text;
  return (
    <>
      <span className="ofs-file-folders">{text.slice(0, at)}</span>
      {/* Where the line is too short for both, the file itself is not cut in two. */}
      <wbr />
      {text.slice(at)}
    </>
  );
}

export function FileName(props: {
  /** The name, with its line where one is given. */
  readonly text: string;
  /** What is shown of the name, where its place has no room for all of it; the whole is its title. */
  readonly short?: string | undefined;
  /** Its folders are drawn quieter, in a list of files. */
  readonly parted?: boolean | undefined;
  /** Absent while it is not known: the text alone. */
  readonly way?: FileWay | undefined;
  /** Says in words that it opens in the editor, where it stands alone. */
  readonly says?: boolean | undefined;
}) {
  const { text, way } = props;
  const name = props.short ?? text;
  const short = props.parted === true ? <Parted text={name} /> : name;
  if (way === undefined) return <span title={text}>{short}</span>;
  if (way.kind === "editor")
    return (
      <a
        className="ofs-file-way"
        href={way.address}
        title={`Open ${text} in VS Code`}
        onClick={(event) => {
          event.preventDefault();
          way.onOpen();
        }}
        // The middle button would open the address in a tab of its own, which stays empty.
        onAuxClick={(event) => {
          if (event.button !== 1) return;
          event.preventDefault();
          way.onOpen();
        }}
      >
        {short}
        {props.says === true && (
          <span className="ofs-file-way-says"> Open in editor</span>
        )}
      </a>
    );
  const forge =
    way.forge === undefined
      ? undefined
      : addressOf({ kind: "outside", url: way.forge });
  if (forge === undefined)
    return (
      <Tooltip title={text} text={way.why} stays>
        <span tabIndex={0}>{short}</span>
      </Tooltip>
    );
  return (
    <Tooltip title={text} text={`${way.why} This leads to it on its forge.`}>
      <a
        className="ofs-file-way"
        href={forge}
        target="_blank"
        rel="noopener noreferrer"
      >
        {short}
        <Icon name="outside" />
        <span className="kit-spoken">(opens in a new tab)</span>
      </a>
    </Tooltip>
  );
}
