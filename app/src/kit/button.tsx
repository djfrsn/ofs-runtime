/** A button with a label, and one with an icon and a name. */
import type { ComponentPropsWithRef, ReactNode } from "react";
import "./button.css";
import { Swap } from "./swap.tsx";

type NativeButton = Omit<ComponentPropsWithRef<"button">, "className">;

interface ButtonProps extends NativeButton {
  readonly look?: "primary" | "secondary" | "ghost";
  /** The lower height, for a bar. */
  readonly dense?: boolean;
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
              label: (
                <>
                  <span className="kit-live" />
                  {loadingLabel}
                </>
              ),
            },
          ]}
        />
      )}
    </button>
  );
}

interface IconButtonProps extends Omit<NativeButton, "children"> {
  /** What it does, in words: its accessible name. */
  readonly label: string;
  readonly icon: ReactNode;
}

export function IconButton(props: IconButtonProps) {
  const { label, icon, ...rest } = props;
  return (
    <button
      type="button"
      {...rest}
      aria-label={label}
      className="kit-button"
      data-look="icon"
    >
      {icon}
    </button>
  );
}
