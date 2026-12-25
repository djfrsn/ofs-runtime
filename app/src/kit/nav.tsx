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

function Face(props: NavFace & { readonly marked?: boolean }) {
  const { icon, label, end, rail = false, marked = false } = props;
  return (
    <>
      <span className="kit-nav-icon">
        {isValidElement(icon) ? icon : <Icon name={icon} fine />}
        {marked && <span className="kit-nav-mark" />}
      </span>
      <span className={rail ? "kit-spoken" : "kit-nav-label"}>{label}</span>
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

interface NavLinkProps extends NavFace {
  readonly href: string;
  /** This is where the reader is. */
  readonly current?: boolean;
  /** Something waits there. The rail marks the icon, since it has no room for the count. */
  readonly waiting?: boolean;
  /** Said by its tooltip after the words. */
  readonly keys?: LinkKeys | undefined;
}

/** The words of a tooltip, with the keys that do the same. */
const withKeys = (words: string, keys: LinkKeys | undefined) =>
  keys === undefined ? words : `${words} (${keys.shown})`;

export function NavLink(props: NavLinkProps) {
  const { href, current = false, waiting = false, keys, ...face } = props;
  const { label, rail = false, tip = label } = face;
  return (
    <Tooltip text={withKeys(tip, keys)} side="right" disabled={!rail}>
      <a
        href={href}
        {...row(face)}
        title={rail ? undefined : withKeys(label, keys)}
        aria-current={current ? "page" : undefined}
        aria-keyshortcuts={keys?.aria}
      >
        <Face {...face} marked={rail && waiting} />
      </a>
    </Tooltip>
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
