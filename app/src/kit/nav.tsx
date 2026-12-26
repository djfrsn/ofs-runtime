/**
 * A row of a sidebar: an icon, its words and what stands at its end. A link where it leads
 * somewhere, a button where it does something, and a row that is off where what it would lead to is
 * not built. In a sidebar that is collapsed to a rail only the icon has room, and the words are a
 * tooltip.
 */
import {
  type ComponentPropsWithRef,
  isValidElement,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";
import { Icon, type IconName } from "./icon.tsx";
import "./nav.css";
import { Tooltip } from "./tooltip.tsx";

/** The keys that lead where a link does. */
export interface LinkKeys {
  /** As a person reads them: `⌘B`. */
  readonly shown: string;
  /** As `aria-keyshortcuts` has them. */
  readonly aria: string;
}

interface NavFace {
  /** An icon of the kit, or a mark of the caller's own in its place. */
  readonly icon: IconName | ReactElement;
  readonly label: string;
  /** At the end of the row: a count, a note, a mark. */
  readonly end?: ReactNode;
  /** The sidebar is collapsed. */
  readonly rail?: boolean;
  /** The words of the tooltip, where the rail hides more than the label. */
  readonly tip?: string | undefined;
}

function Face(props: NavFace & { readonly waiting?: Waiting | undefined }) {
  const { icon, label, end, rail = false, waiting } = props;
  return (
    <>
      <span className="kit-nav-icon">
        {isValidElement(icon) ? icon : <Icon name={icon} fine />}
      </span>
      <span className={rail ? "kit-spoken" : "kit-nav-label"}>{label}</span>
      {rail && waiting !== undefined && (
        <>
          <span className="kit-nav-mark" aria-hidden="true">
            {waiting.count}
          </span>
          <span className="kit-spoken">, {waiting.words}</span>
        </>
      )}
      {!rail && end !== undefined && end !== false && (
        <span className="kit-nav-end">{end}</span>
      )}
    </>
  );
}

/** What the row's own element is given; the words are cut when they are long, so it has a title. */
const row = ({ label, rail = false }: NavFace) => ({
  className: "kit-nav-row",
  "data-rail": rail,
  title: rail ? undefined : label,
});

/** How many wait there: the number as it is written, and the words with it. */
interface Waiting {
  readonly count: string;
  readonly words: string;
}

interface NavLinkProps extends NavFace {
  readonly ref?: Ref<HTMLAnchorElement>;
  readonly href: string;
  /** This is where the reader is. */
  readonly current?: boolean;
  /** What waits there: the rail has the number on the corner of the icon. */
  readonly waiting?: Waiting | undefined;
  /**
   * What stands at the end of the row beside the link and not in it: a button of its own. A press
   * on anything else there is one on the link. The rail has no room for it.
   */
  readonly beside?: ReactNode;
  /** Said by its tooltip after the words. */
  readonly keys?: LinkKeys | undefined;
}

/** The words of a tooltip, with the keys that do the same. */
const withKeys = (words: string, keys: LinkKeys | undefined) =>
  keys === undefined ? words : `${words} (${keys.shown})`;

export function NavLink(props: NavLinkProps) {
  const { ref, href, current = false, waiting, keys, beside, ...face } = props;
  const { label, rail = false, tip = label } = face;
  const split = beside !== undefined && !rail;
  const link = (
    <Tooltip text={withKeys(tip, keys)} side="right" disabled={!rail}>
      <a
        ref={ref}
        href={href}
        {...row(face)}
        title={rail ? undefined : withKeys(label, keys)}
        aria-current={current ? "page" : undefined}
        aria-keyshortcuts={keys?.aria}
      >
        {split ? (
          <span className="kit-nav-face">
            <Face {...face} />
          </span>
        ) : (
          <Face {...face} waiting={waiting} />
        )}
      </a>
    </Tooltip>
  );
  if (!split) return link;
  return (
    <div className="kit-nav-split">
      {link}
      <span className="kit-nav-beside">{beside}</span>
    </div>
  );
}

type NavButtonProps = NavFace &
  Omit<ComponentPropsWithRef<"button">, "className" | "children" | "title">;

export function NavButton(props: NavButtonProps) {
  const { icon, label, end, rail = false, ...rest } = props;
  const { tip = label, ...given } = rest;
  const face = { icon, label, end, rail };
  return (
    <Tooltip text={tip} side="right" disabled={!rail}>
      <button type="button" {...given} {...row(face)}>
        <Face {...face} />
      </button>
    </Tooltip>
  );
}

/**
 * A row for what is not built: it is drawn where it will be, off. It is no link and does nothing;
 * it takes the focus only so that `why` can be read, by a pointer and by the keyboard.
 */
export function NavOff(props: NavFace & { readonly why: string }) {
  const { why, ...face } = props;
  const { title: _, ...given } = row(face);
  return (
    <Tooltip text={why} side={face.rail === true ? "right" : "top"}>
      <button type="button" {...given} aria-disabled="true">
        <Face {...face} />
      </button>
    </Tooltip>
  );
}
