/**
 * Button: a real `button` element, so Tab reaches it and Enter or Space presses it. This page
 * changes nothing on the server, so a button only ever acts on the page (copy, show more).
 */
import type { ReactNode } from "react";
import { cx } from "./cx.ts";
import { Icon, type IconName } from "./icons.tsx";

export type ButtonVariant = "default" | "quiet";

export function Button(props: {
  readonly onPress: () => void;
  readonly variant?: ButtonVariant;
  readonly icon?: IconName;
  /** The accessible name, when the visible text alone does not say enough. */
  readonly label?: string;
  readonly title?: string;
  readonly disabled?: boolean;
  readonly pressed?: boolean;
  readonly children: ReactNode;
}) {
  const variant = props.variant ?? "default";
  return (
    <button
      type="button"
      data-slot="button"
      data-variant={variant}
      aria-label={props.label}
      aria-pressed={props.pressed}
      title={props.title}
      disabled={props.disabled}
      onClick={props.onPress}
      className={cx(
        "focus-ring inline-flex flex-none cursor-pointer items-center gap-2xs rounded-button p-button text-sm text-ink disabled:cursor-not-allowed disabled:text-faint",
        variant === "default"
          ? "border-button border-line-strong bg-button hover:bg-page"
          : "border-button border-transparent bg-transparent hover:bg-surface-alt",
      )}
    >
      {props.icon === undefined ? null : <Icon name={props.icon} />}
      {props.children}
    </button>
  );
}
