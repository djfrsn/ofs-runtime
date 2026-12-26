/**
 * A short list of links behind the button that counts them, over the page. The arrow keys move in
 * it, Escape and a press outside close it, and the focus goes back to its button. It may change
 * while it is open: it stays, and the focus stays in it.
 */
import { Popover } from "@base-ui/react/popover";
import {
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useRef,
} from "react";
import { type DataState, InPlace } from "./data-state.tsx";
import { Icon } from "./icon.tsx";
import "./list-popover.css";
import { type Titled, TitleWords, WholeTitle } from "./title.tsx";

export interface PopoverRow {
  readonly id: string;
  readonly of: Titled;
  /** Before the title. */
  readonly mark: ReactNode;
  /** Under the title. */
  readonly detail?: string | undefined;
  /** At the end of the row. */
  readonly end: string;
  readonly href: string;
  /** This is where the reader is. */
  readonly current: boolean;
}

const POPUP = "ofs-list-popover";

const linksOf = (popup: Element) => [
  ...popup.querySelectorAll<HTMLElement>("a"),
];

type Step = (at: number, count: number) => number;

/** From no link at all (-1) down is the first, and up the last. */
const KEYS: ReadonlyMap<string, Step> = new Map<string, Step>([
  ["ArrowDown", (at, count) => (at + 1) % count],
  ["ArrowUp", (at, count) => (at <= 0 ? count : at) - 1],
  ["Home", () => 0],
  ["End", (_, count) => count - 1],
]);

function moveAmongLinks(event: KeyboardEvent<HTMLElement>): void {
  const step = KEYS.get(event.key);
  const links = linksOf(event.currentTarget);
  if (step === undefined || links.length === 0) return;
  event.preventDefault();
  const at = links.findIndex((link) => link === document.activeElement);
  links[step(at, links.length)]?.focus();
}

export function ListPopover(props: {
  /** The button that opens it. */
  readonly trigger: ReactElement;
  /** What is listed, for who does not see the button. */
  readonly label: string;
  readonly open: boolean;
  readonly onOpen: (open: boolean) => void;
  /** What it hangs from, where that is not the button. */
  readonly from?: RefObject<Element | null>;
  /** Where the focus goes when it closes; `true` is the button, as without it. */
  readonly back?: () => HTMLElement | true | null;
  /** Leaves the focus where it is, for the workbench. */
  readonly still?: true;
  /** Its `PopoverRows`. */
  readonly children: ReactNode;
}) {
  const { trigger, label, open, onOpen, from, back, still, children } = props;
  const popup = useRef<HTMLDivElement>(null);
  /** The first row; the popup itself while there is none, until one comes. */
  const first = () =>
    popup.current?.querySelector<HTMLElement>("li a") ?? popup.current;
  return (
    <Popover.Root open={open} onOpenChange={(next) => onOpen(next)}>
      <Popover.Trigger render={trigger} />
      <Popover.Portal>
        <Popover.Positioner className="kit-place" align="start" anchor={from}>
          <Popover.Popup
            ref={popup}
            className={`kit-popup ${POPUP}`}
            aria-label={label}
            initialFocus={still ? false : first}
            finalFocus={back ?? true}
            // On its way down: the tooltip of a title that is cut keeps the first Escape for itself.
            onKeyDownCapture={(event) => {
              if (event.key === "Escape") onOpen(false);
            }}
            onKeyDown={moveAmongLinks}
          >
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** The rows, and under them the link to the page that lists all of them. */
export function PopoverRows(props: {
  readonly rows: readonly PopoverRow[];
  /** What stands in the place of the rows while there is none. */
  readonly state: DataState;
  readonly empty: string;
  readonly all: { readonly text: string; readonly href: string };
  /** A link was followed. */
  readonly onChoose: () => void;
}) {
  const { rows, state, empty, all, onChoose } = props;
  const foot = useRef<HTMLAnchorElement>(null);
  /** The place of the link that had the focus last, among all of them. */
  const last = useRef<number>(undefined);
  const ids = rows.map(({ id }) => id).join("\n");
  // A row that goes takes the focus with it: the one that comes to its place has it then. So has
  // the first row that comes, where the popup itself had it.
  useLayoutEffect(() => {
    const popup = foot.current?.closest(`.${POPUP}`);
    const now = document.activeElement;
    const lost = now === document.body && last.current !== undefined;
    if (!popup || !(lost || (now === popup && ids !== ""))) return;
    const links = linksOf(popup);
    links[Math.min(last.current ?? 0, links.length - 1)]?.focus();
  }, [ids]);
  const noted = (link: Element) => {
    const popup = link.closest(`.${POPUP}`);
    if (popup)
      last.current = linksOf(popup).findIndex((other) => other === link);
  };
  return (
    <>
      {rows.length === 0 ? (
        <p className="ofs-list-popover-none">
          <InPlace state={state} empty={empty} />
        </p>
      ) : (
        <ul>
          {rows.map(({ id, of, mark, detail, end, href, current }) => (
            <li key={id}>
              <WholeTitle of={of}>
                <a
                  className="ofs-list-popover-row"
                  href={href}
                  aria-current={current ? "page" : undefined}
                  onClick={onChoose}
                  onFocus={(event) => noted(event.currentTarget)}
                >
                  {mark}
                  <span className="ofs-list-popover-words">
                    <TitleWords of={of} />
                    {detail !== undefined && (
                      <span className="ofs-list-popover-detail">
                        <span className="kit-spoken">, </span>
                        {detail}
                      </span>
                    )}
                  </span>
                  <span className="ofs-list-popover-end">
                    <span className="kit-spoken">, </span>
                    {end}
                  </span>
                </a>
              </WholeTitle>
            </li>
          ))}
        </ul>
      )}
      <a
        ref={foot}
        className="ofs-list-popover-all"
        href={all.href}
        onClick={onChoose}
        onFocus={(event) => noted(event.currentTarget)}
      >
        {all.text}
        <Icon name="chevron" size="small" fine />
      </a>
    </>
  );
}
