/** A short word about something that just happened. It goes by itself, so nothing else is in it. */
import { Toast as Base } from "@base-ui/react/toast";
import type { ReactNode, RefObject } from "react";
import { IconButton } from "./button.tsx";
import { CloseIcon } from "./icons.tsx";
import { type State, wordOf } from "./pill.tsx";
import "./toast.css";

/** With more than this the oldest are hidden until there is room. */
const MOST_SHOWN = 5;

interface ToastMessage {
  readonly state: State;
  /** The word of the state, when its own does not fit: "Saved", not "Passed". */
  readonly word?: string;
  readonly title: string;
  readonly description?: string;
  /** A second toast with the same id takes the place of the first; nothing of the first is left. */
  readonly id?: string;
  /** Milliseconds until it goes; 0 keeps it. Base UI's 5 seconds without it. */
  readonly timeout?: number;
}

/** What Base UI carries for us from the message to its toast. */
interface ToastData {
  readonly state: State;
  readonly word: string;
}

/** Shows a toast in the `ToastProvider` around the caller. */
export function useToast(): (message: ToastMessage) => void {
  const { add } = Base.useToastManager<ToastData>();
  return ({ state, word, id, title, description, timeout }) => {
    // Base UI lays a second toast with the same id over the first: what is not named here would stay.
    const data = { state, word: wordOf(state, word) };
    add({ id, title, description, timeout, data });
  };
}

/** The mark of a toast is the dot of a pill, which beats while something runs. */
const markOf = (state: State | undefined) =>
  state === "run" ? "kit-toast-mark kit-live" : "kit-toast-mark";

/** The newest is on top and the others keep their place under it. */
function ToastList() {
  const { toasts } = Base.useToastManager<ToastData>();
  return toasts.map((toast) => {
    return (
      <Base.Root
        key={toast.id}
        toast={toast}
        swipeDirection={[]}
        className="kit-toast"
      >
        <span
          className={markOf(toast.data?.state)}
          data-state={toast.data?.state}
        />
        <div className="kit-toast-text">
          <Base.Title className="kit-toast-title" render={<p />} />
          <div className="kit-toast-more">
            <span className="kit-toast-word">{toast.data?.word}</span>
            <Base.Description render={<span />} />
          </div>
        </div>
        <Base.Close
          aria-hidden={false}
          render={<IconButton label="Close" icon={<CloseIcon />} />}
        />
      </Base.Root>
    );
  });
}

export function ToastProvider(props: {
  readonly children: ReactNode;
  /** The name of the place the toasts are in. */
  readonly label?: string;
  /** Shows them in this element and not in the page's corner, for the workbench. */
  readonly stage?: RefObject<HTMLElement | null>;
}) {
  const { children, label = "Notifications", stage } = props;
  return (
    <Base.Provider limit={MOST_SHOWN}>
      {children}
      <Base.Portal container={stage}>
        <Base.Viewport className="kit-toasts" aria-label={label}>
          <ToastList />
        </Base.Viewport>
      </Base.Portal>
    </Base.Provider>
  );
}
