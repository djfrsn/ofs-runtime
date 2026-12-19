/**
 * Button: a real `button` element, so Tab reaches it and Enter or Space presses it. This page
 * changes nothing on the server, so a button only ever acts on the page (copy, show more). Its
 * icon is one of the kit's by name (`icon`) or a symbol a view drew (`iconNode`); `data-*`
 * attributes pass through to the element.
 */
import type { ReactNode } from "react";
import type { DataAttributes } from "./attributes.ts";
import { cx } from "./cx.ts";
import { Icon, type IconName } from "./icons.tsx";

export type ButtonVariant = "default" | "quiet";

export function Button(
  props: DataAttributes & {
    readonly onPress: () => void;
    readonly variant?: ButtonVariant;
    readonly icon?: IconName;
    /** An icon drawn by the view, shown where `icon` would be (it wins over `icon`). */
    readonly iconNode?: ReactNode;
    /** The accessible name, when the visible text alone does not say enough. */
    readonly label?: string;
    readonly title?: string;
    readonly disabled?: boolean;
    readonly pressed?: boolean;
    readonly children: ReactNode;
  },
) {
  const {
    onPress,
    variant = "default",
    icon,
    iconNode,
    label,
    title,
    disabled,
    pressed,
    children,
    ...data
  } = props;
  const shownIcon =
    iconNode ?? (icon === undefined ? null : <Icon name={icon} />);
  return (
    <button
      {...data}
      type="button"
      data-slot="button"
      data-variant={variant}
      aria-label={label}
      aria-pressed={pressed}
      title={title}
      disabled={disabled}
      onClick={onPress}
      className={cx(
        "focus-ring inline-flex flex-none cursor-pointer items-center gap-2xs rounded-button p-button text-sm text-ink disabled:cursor-not-allowed disabled:text-faint",
        variant === "default"
          ? "frame-button border-line-strong bg-button hover:bg-page"
          : "frame-button border-transparent bg-transparent hover:bg-surface-alt",
      )}
    >
      {shownIcon}
      {children}
    </button>
  );
}
