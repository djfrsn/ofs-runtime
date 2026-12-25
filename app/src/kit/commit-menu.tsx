/**
 * The commits of a task behind one button in the column beside it: a list that lies over the page.
 * One with an address on its forge is a link to it; one without, a local one, opens its details in
 * place. Escape and a click outside close the list, and the focus returns to its button.
 */
import { Popover } from "@base-ui/react/popover";
import { type ReactNode, useId, useState } from "react";
import { Button } from "./button.tsx";
import { useCopy } from "./command.tsx";
import "./commit-menu.css";
import { LineCounts, type Lines } from "./commits.tsx";
import { Badge } from "./pill.tsx";
import { addressOf } from "./place.ts";
import { RecordIcon } from "./record-icon.tsx";
import { Swap } from "./swap.tsx";

/** The rows of the list. */
export const CommitRows = (props: { readonly children?: ReactNode }) => (
  <ul className="ofs-commit-rows">{props.children}</ul>
);

export const CommitMenu = (props: {
  /** How many there are; nothing while it is not known. */
  readonly count?: number | undefined;
  readonly open: boolean;
  readonly onOpen: (open: boolean) => void;
  /** The commits, the newest first. */
  readonly children?: ReactNode;
  /** Said under them. */
  readonly foot: string;
}) => (
  <div className="ofs-commit-way">
    <span aria-hidden="true">Commits</span>
    <Popover.Root open={props.open} onOpenChange={(open) => props.onOpen(open)}>
      <Popover.Trigger className="ofs-commit-chip">
        <RecordIcon name="commit" />
        <span className="kit-spoken">Commits</span>
        {props.count !== undefined && <span>{props.count}</span>}
        <RecordIcon name="unfold" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="kit-place" align="start">
          <Popover.Popup
            className="kit-popup ofs-commit-menu"
            aria-label="Commits"
          >
            <CommitRows>{props.children}</CommitRows>
            <p>{props.foot}</p>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  </div>
);

interface CommitFacts {
  readonly title: string;
  /** Its short id. */
  readonly id: string;
  /** The stage it was made in, and how long ago. */
  readonly facts: readonly string[];
}

const Words = ({ title, id, facts }: CommitFacts) => (
  <span className="ofs-commit-words">
    <span title={title}>{title}</span>
    <span>
      <code>{id}</code>
      {facts.map((fact) => ` · ${fact}`).join("")}
    </span>
  </span>
);

/** A commit whose address on its forge is known: a link to it there. */
export const PushedCommit = (props: CommitFacts & { readonly url: string }) => (
  <li>
    <a
      className="ofs-commit"
      href={addressOf({ kind: "outside", url: props.url })}
      target="_blank"
      rel="noopener noreferrer"
      title="Opens on its forge"
    >
      <RecordIcon name="commit" />
      <Words {...props} />
      <RecordIcon name="outside" />
      <span className="kit-spoken">(opens in a new tab)</span>
    </a>
  </li>
);

const COPY = [
  { id: "rest", label: "Copy" },
  { id: "copied", label: "Copied" },
  { id: "refused", label: "Not copied" },
];
const COPY_SPOKEN = {
  rest: "",
  copied: "Copied",
  refused: "Not copied. Select the id and copy it by hand.",
};

function CopyId({ id }: { readonly id: string }) {
  const [said, copy] = useCopy(id);
  return (
    <>
      <Button look="link" onClick={copy}>
        <Swap shown={said} choices={COPY} />
        <span className="kit-spoken"> the commit's id</span>
      </Button>
      <span role="status" className="kit-spoken">
        {COPY_SPOKEN[said]}
      </span>
    </>
  );
}

/** The paths a commit changed, behind the words that ask for them. */
function CommitFiles(props: {
  readonly paths: readonly string[];
  readonly more: number;
}) {
  const [open, setOpen] = useState(false);
  const list = useId();
  return (
    <>
      <Button
        look="link"
        aria-expanded={open}
        aria-controls={open ? list : undefined}
        onClick={() => setOpen(!open)}
      >
        See its files
      </Button>
      {open && (
        <ul id={list} className="ofs-commit-paths">
          {props.paths.map((path) => (
            <li key={path}>{path}</li>
          ))}
          {props.more > 0 && <li data-rest>and {props.more} more</li>}
        </ul>
      )}
    </>
  );
}

/**
 * A commit with no known address on a forge: it opens to what is known of it. It may have been
 * pushed all the same, to a forge whose addresses the server does not know.
 */
export function LocalCommit(
  props: CommitFacts & {
    /** The whole id, which is what is copied. */
    readonly whole: string;
    /** The stage and the visit it was made in. */
    readonly made?: string | undefined;
    /** How many files it changed: `4 files`. */
    readonly files: string;
    /** Its lines, where its size is known. */
    readonly lines?: Lines | undefined;
    /** The files that are known by name, and how many more there are. */
    readonly paths: readonly string[];
    readonly more: number;
    /** Open at first, for the workbench. */
    readonly open?: boolean;
  },
) {
  const [open, setOpen] = useState(props.open === true);
  const details = useId();
  return (
    <li>
      <button
        type="button"
        className="ofs-commit"
        aria-expanded={open}
        aria-controls={open ? details : undefined}
        onClick={() => setOpen(!open)}
      >
        <RecordIcon name="more" />
        <Words {...props} />
        <Badge
          text="Local"
          detail="Not pushed yet, or its address on the forge is not known"
        />
      </button>
      {open && (
        <div id={details} className="ofs-commit-details">
          <dl>
            <dt>Commit</dt>
            <dd>
              <code title={props.whole}>{props.id}</code>{" "}
              <CopyId id={props.whole} />
            </dd>
            {props.made !== undefined && (
              <>
                <dt>Made in</dt>
                <dd>{props.made}</dd>
              </>
            )}
            <dt>Changed</dt>
            <dd>
              {props.files}{" "}
              {props.lines !== undefined && <LineCounts {...props.lines} />}
            </dd>
          </dl>
          {props.paths.length > 0 && (
            <CommitFiles paths={props.paths} more={props.more} />
          )}
        </div>
      )}
    </li>
  );
}
