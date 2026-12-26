/**
 * The branch a task starts from and the one it lands in, behind a button that names them: a search
 * over all branches, the choice left to an agent, and at the foot another branch to land in. The
 * arrow keys move in it, Enter picks, Escape closes it, and the focus goes back to its button.
 */
import { Popover } from "@base-ui/react/popover";
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import "./branch-pick.css";
import { RequestPick } from "./composer.tsx";
import { Icon, type IconName } from "./icon.tsx";

/** What is chosen: the agent's choice, or a branch by name with the one it lands in. */
export type PickedBranch =
  | { readonly by: "agent" }
  | {
      readonly by: "person";
      /** Undefined for the usual one. */
      readonly branch?: string | undefined;
      /** Undefined for the branch it starts from. */
      readonly landsIn?: string | undefined;
    };

interface BranchPickProps {
  readonly picked: PickedBranch;
  /** The branch without a choice: `main`. Undefined where nothing says which it is. */
  readonly usual: string | undefined;
  /** The names of all branches; undefined until they are read. */
  readonly branches: readonly string[] | undefined;
  /** They could not be read. */
  readonly failed?: boolean;
  /** One of those chosen is no longer there. */
  readonly gone: boolean;
  readonly onPick: (picked: PickedBranch) => void;
}

const AGENT = "Agent's choice";
const LANDS_IN = "Lands in";
/** Said in place of a name nothing gives. */
const USUAL = "Default";

/** The most branches that are drawn at once: the search finds the others. */
const MOST = 40;

/** What the button says. */
function wordsOf(picked: PickedBranch, usual: string | undefined): string {
  if (picked.by === "agent") return AGENT;
  const { branch = usual ?? USUAL, landsIn } = picked;
  return landsIn === undefined ? branch : `${branch} → ${landsIn}`;
}

/** A row that is pressed. */
const Choice = (props: {
  readonly icon: IconName;
  readonly text: ReactNode;
  /** At its end: what is said of it. */
  readonly note?: string | undefined;
  readonly pressed?: boolean;
  /** Enter in the search takes this one. */
  readonly next?: boolean;
  /** It leads to more rows, and is not a choice itself. */
  readonly leads?: boolean;
  readonly title?: string;
  readonly onClick: () => void;
}) => (
  <button
    type="button"
    className="ofs-branch-row"
    title={props.title}
    aria-pressed={props.leads === true ? undefined : props.pressed === true}
    data-next={props.next || undefined}
    onClick={props.onClick}
  >
    <Icon name={props.icon} size="small" fine />
    <span className="ofs-branch-name">{props.text}</span>
    {props.note !== undefined && (
      <span className="ofs-branch-note">{props.note}</span>
    )}
    {props.pressed === true && <Icon name="check" size="small" />}
    {props.leads === true && <Icon name="chevron" size="micro" fine />}
  </button>
);

/** A name with the part that was searched for marked. */
function Found({ name, query }: Record<"name" | "query", string>) {
  const at = name.toLowerCase().indexOf(query);
  if (query === "" || at < 0) return name;
  const end = at + query.length;
  return (
    <>
      {name.slice(0, at)}
      <mark>{name.slice(at, end)}</mark>
      {name.slice(end)}
    </>
  );
}

/** The branches with `query` in their name, the usual one first. */
function matching(
  { branches, usual }: Pick<BranchPickProps, "branches" | "usual">,
  query: string,
): readonly string[] {
  if (branches === undefined) return [];
  const found = branches.filter((name) => name.toLowerCase().includes(query));
  return usual !== undefined && found.includes(usual)
    ? [usual, ...found.filter((name) => name !== usual)]
    : found;
}

/** The search and what it finds. */
function Search(
  props: Pick<BranchPickProps, "branches" | "failed" | "usual"> & {
    readonly field: RefObject<HTMLInputElement | null>;
    readonly typed: string;
    readonly onType: (typed: string) => void;
    readonly now: string | undefined;
    readonly onChoose: (name: string) => void;
  },
) {
  const { branches, failed, usual, field, typed, onType, now, onChoose } =
    props;
  const loading = branches === undefined && failed !== true;
  const query = typed.trim().toLowerCase();
  const found = matching(props, query);
  const [first] = found;
  const label =
    branches === undefined
      ? "Search branches"
      : `Search ${branches.length} ${branches.length === 1 ? "branch" : "branches"}`;
  return (
    <>
      <label className="kit-ringed ofs-branch-search">
        <Icon name="search" size="small" fine />
        <input
          ref={field}
          aria-label="Search branches"
          placeholder={label}
          value={typed}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => onType(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (query !== "" && first !== undefined) onChoose(first);
          }}
        />
      </label>
      <div className="ofs-branch-list">
        {loading && (
          <div role="status" aria-label="Loading branches">
            <span className="ofs-branch-awaited" />
            <span className="ofs-branch-awaited" />
            <span className="ofs-branch-awaited" />
          </div>
        )}
        {found.slice(0, MOST).map((name) => (
          <Choice
            key={name}
            icon="branch"
            text={<Found name={name} query={query} />}
            title={name}
            note={name === usual ? "default" : undefined}
            pressed={name === now}
            next={query !== "" && name === first}
            onClick={() => onChoose(name)}
          />
        ))}
        {!loading && (
          <div role="status" className="ofs-branch-said">
            {branches === undefined
              ? "Branches not available"
              : found.length === 0
                ? typed.trim() === ""
                  ? "No branches"
                  : `No branch “${typed.trim()}”`
                : found.length > MOST &&
                  `${found.length - MOST} more, search to narrow`}
          </div>
        )}
      </div>
    </>
  );
}

/** The arrow keys go from one row or field to the next, and around at both ends. */
function moveAmongRows(event: KeyboardEvent<HTMLElement>): void {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (step === undefined) return;
  const rows = [
    ...event.currentTarget.querySelectorAll<HTMLElement>("button, input"),
  ];
  const at = rows.findIndex((row) => row === document.activeElement);
  event.preventDefault();
  const to = at < 0 && step < 0 ? rows.length - 1 : at + step;
  rows[(to + rows.length) % rows.length]?.focus();
}

/** What a state of the workbench begins with. */
interface Begun {
  readonly landing?: true;
  readonly typed?: string;
}

/**
 * Whether the branch to start from is what is gone. Where only the one to land in is, another one to
 * land in can still be chosen.
 */
const startGone = ({ picked, branches, gone }: BranchPickProps): boolean =>
  gone &&
  picked.by === "person" &&
  picked.branch !== undefined &&
  branches?.includes(picked.branch) !== true;

function Rows(
  props: BranchPickProps & {
    readonly field: RefObject<HTMLInputElement | null>;
    readonly begun: Begun;
  },
) {
  const { picked, usual, branches, failed, onPick, field, begun } = props;
  const [landing, setLanding] = useState(begun.landing === true);
  const [typed, setTyped] = useState(begun.typed ?? "");
  const drawn = useRef(landing);
  // The row that was pressed is gone: the focus goes to the search of what came in its place.
  useLayoutEffect(() => {
    if (drawn.current !== landing) field.current?.focus();
    drawn.current = landing;
  }, [landing, field]);
  const turn = (to: boolean) => {
    setLanding(to);
    setTyped("");
  };
  const person = picked.by === "person" ? picked : undefined;
  const from = person?.branch ?? usual;
  const lost = startGone(props);
  const search = {
    branches,
    failed: failed === true,
    usual,
    field,
    typed,
    onType: setTyped,
  };
  if (landing)
    return (
      <>
        <button
          type="button"
          className="ofs-branch-row"
          aria-label={`${LANDS_IN}: back to the branch`}
          onClick={() => turn(false)}
        >
          <Icon name="previous" size="small" fine />
          <strong className="ofs-branch-name">{LANDS_IN}</strong>
        </button>
        <Search
          {...search}
          now={person?.landsIn ?? from}
          onChoose={(name) =>
            onPick({
              by: "person",
              branch: person?.branch,
              landsIn: name === from ? undefined : name,
            })
          }
        />
      </>
    );
  return (
    <>
      <Choice
        icon="workers"
        text={AGENT}
        pressed={picked.by === "agent"}
        onClick={() => onPick({ by: "agent" })}
      />
      <Search
        {...search}
        now={person === undefined || lost ? undefined : from}
        onChoose={(name) =>
          onPick({ by: "person", branch: name === usual ? undefined : name })
        }
      />
      {person !== undefined && branches !== undefined && !lost && (
        <div className="ofs-branch-foot">
          <Choice
            icon="input"
            text={LANDS_IN}
            note={person.landsIn ?? from ?? USUAL}
            leads
            onClick={() => turn(true)}
          />
        </div>
      )}
    </>
  );
}

export function BranchPick(
  props: BranchPickProps & {
    /** The menu was opened: what may have changed since is read again. */
    readonly onOpen?: () => void;
    /** Holds the menu open and leaves the focus where it is, for the workbench. */
    readonly held?: Begun;
  },
) {
  const { picked, usual, gone, onPick, onOpen, held } = props;
  const [open, setOpen] = useState(false);
  const popup = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  return (
    <Popover.Root
      open={open || held !== undefined}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) onOpen?.();
      }}
    >
      <Popover.Trigger
        render={
          <RequestPick
            label="Branch"
            text={wordsOf(picked, usual)}
            icon={
              gone ? "warning" : picked.by === "agent" ? "workers" : "branch"
            }
            bad={gone}
          />
        }
      />
      <Popover.Portal>
        <Popover.Positioner className="kit-place" align="start">
          <Popover.Popup
            ref={popup}
            className="kit-popup ofs-branch-menu"
            aria-label="Branch"
            // A touch brings no keyboard up over the list before the search is pressed.
            initialFocus={
              held === undefined
                ? (by) => (by === "touch" ? popup.current : field.current)
                : false
            }
            finalFocus
            onKeyDown={moveAmongRows}
          >
            <Rows
              {...props}
              field={field}
              begun={held ?? {}}
              onPick={(next) => {
                setOpen(false);
                onPick(next);
              }}
            />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
