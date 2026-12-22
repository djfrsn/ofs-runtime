/**
 * A row of a sidebar: an icon, its words and what stands at its end. A link where it leads
 * somewhere, a button where it does something. In a sidebar that is collapsed to a rail only the icon
 * has room, and the words are a tooltip.
 */
import type { ComponentPropsWithRef, ReactNode } from "react";
import { Icon, type IconName } from "./icon.tsx";
import "./nav.css";
import { Tooltip } from "./tooltip.tsx";

interface NavFace {
  readonly icon: IconName;
  readonly label: string;
  /** A second, quieter line. */
  readonly detail?: string | undefined;
  /** At the end of the row: a count, a key, an icon. */
  readonly end?: ReactNode;
  /** The sidebar is collapsed. */
  readonly rail?: boolean;
  /** The words of the tooltip, where the rail hides more than the label. */
  readonly tip?: string | undefined;
}

function Face(props: NavFace & { readonly marked?: boolean }) {
  const { icon, label, detail, end, marked = false } = props;
  return (
    <>
      <span className="kit-nav-icon">
        <Icon name={icon} />
        {marked && <span className="kit-nav-mark" />}
      </span>
      <span className="kit-nav-words">
        <span className="kit-nav-label">{label}</span>
        {detail !== undefined && (
          <span className="kit-nav-label kit-nav-detail">{detail}</span>
        )}
      </span>
      {end !== undefined && <span className="kit-nav-end">{end}</span>}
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
  /** Without an address there is nowhere to go yet: the row is drawn, and is off. */
  readonly href: string | undefined;
  /** This is where the reader is. */
  readonly current?: boolean;
  /** Something waits there. The rail marks the icon, since it has no room for the count. */
  readonly waiting?: boolean;
}

export function NavLink(props: NavLinkProps) {
  const { icon, label, detail, end, rail = false, tip = label } = props;
  const { href, current = false, waiting = false } = props;
  const face = { icon, label, detail, end, rail };
  return (
    <Tooltip text={tip} side="right" disabled={!rail}>
      <a
        {...(href === undefined
          ? { role: "link", "aria-disabled": true }
          : { href })}
        {...row(face)}
        aria-current={current ? "page" : undefined}
      >
        <Face {...face} marked={rail && waiting} />
      </a>
    </Tooltip>
  );
}

type NavButtonProps = NavFace &
  Omit<ComponentPropsWithRef<"button">, "className" | "children" | "title">;

export function NavButton(props: NavButtonProps) {
  const {
    icon,
    label,
    detail,
    end,
    rail = false,
    tip = label,
    ...rest
  } = props;
  const face = { icon, label, detail, end, rail };
  return (
    <Tooltip text={tip} side="right" disabled={!rail}>
      <button type="button" {...rest} {...row(face)}>
        <Face {...face} />
      </button>
    </Tooltip>
  );
}
