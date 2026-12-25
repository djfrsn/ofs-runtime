/** A button with a label, and one with an icon and a name. */
import type { ComponentPropsWithRef, ReactNode } from "react";
import "./button.css";
import { Icon } from "./icon.tsx";
import { LoadingWord } from "./data-state.tsx";
import { addressOf, type Place } from "./place.ts";
import { Swap } from "./swap.tsx";
import { Tooltip } from "./tooltip.tsx";

type NativeButton = Omit<ComponentPropsWithRef<"button">, "className">;

type ButtonSize = "small" | "large" | "row" | "setting";

interface ButtonProps extends NativeButton {
  /** `link` looks like a link and stands in a line of text. */
  readonly look?: "primary" | "secondary" | "ghost" | "link";
  /** The lower height, for a bar. */
  readonly dense?: boolean;
  /**
   * `small` in a card or a row, `large` beside the title of a page, `row` at the end of a row of
   * a card.
   */
  readonly size?: ButtonSize | undefined;
  /**
   * For a button whose work takes time: false at rest, true while it works. When it is given, the
   * button is always wide enough for both labels, so its width never changes.
   */
  readonly loading?: boolean;
  /** Its word while it works. */
  readonly loadingLabel?: string;
}

/** A button that works refuses a second click and keeps the focus. */
function whileLoading(loading: boolean): NativeButton {
  if (!loading) return {};
  return {
    "aria-busy": true,
    "aria-disabled": true,
    onClick: (event) => event.preventDefault(),
  };
}

export function Button(props: ButtonProps) {
  const {
    look = "secondary",
    dense = false,
    size,
    loading,
    loadingLabel = "Working",
    children,
    ...rest
  } = props;
  return (
    <button
      type="button"
      {...rest}
      {...whileLoading(loading === true)}
      className="kit-button"
      data-look={look}
      data-dense={dense}
      data-size={size}
    >
      {loading === undefined ? (
        children
      ) : (
        <Swap
          shown={loading ? "loading" : "rest"}
          choices={[
            { id: "rest", label: children },
            {
              id: "loading",
              label: <LoadingWord label={loadingLabel} />,
            },
          ]}
        />
      )}
    </button>
  );
}

/** A link that looks like a button: the way on from a card to a page. */
export const ButtonLink = (props: {
  readonly to: Place;
  readonly look?: "primary" | "secondary";
  readonly size?: ButtonSize;
  readonly text: string;
  /** The way back to the page this one is a part of: an arrow stands before the words. */
  readonly back?: boolean;
  /** An icon before the words. */
  readonly icon?: ReactNode;
}) => (
  <a
    className="kit-button"
    href={addressOf(props.to)}
    data-look={props.look ?? "secondary"}
    data-size={props.size}
    data-back={props.back}
  >
    {props.back === true && <Icon name="back" />}
    {props.icon}
    {props.text}
  </a>
);

/**
 * A button for what the control room cannot do yet, at the place it will have. It is off and takes
 * the focus, so its tooltip is reached by the keyboard too.
 */
export const NotBuiltYet = (props: {
  readonly text: string;
  /** What it is about, read to who does not see where it stands. */
  readonly about: string;
}) => (
  <Tooltip text="Not built yet">
    <Button size="small" aria-disabled>
      {props.text}
      <span className="kit-spoken">: {props.about}</span>
    </Button>
  </Tooltip>
);

interface IconButtonProps extends Omit<NativeButton, "children"> {
  /** What it does, in words: its accessible name. */
  readonly label: string;
  readonly icon: ReactNode;
  /** With an edge, beside a button that has one. */
  readonly framed?: boolean;
}

export function IconButton(props: IconButtonProps) {
  const { label, icon, framed = false, ...rest } = props;
  return (
    <button
      type="button"
      {...rest}
      aria-label={label}
      className="kit-button"
      data-look="icon"
      data-framed={framed}
    >
      {icon}
    </button>
  );
}
