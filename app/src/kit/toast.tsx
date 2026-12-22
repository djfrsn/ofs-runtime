/**
 * A short word about something that just happened. It goes by itself, so nothing else is in it but
 * a link to what it is about.
 */
import { Toast as Base } from "@base-ui/react/toast";
import type { ReactNode, RefObject } from "react";
import { IconButton } from "./button.tsx";
import { Icon } from "./icon.tsx";
import { Link } from "./link.tsx";
import { wordOf } from "./pill.tsx";
import type { Place } from "./place.ts";
import { type State, StateMark } from "./state-mark.tsx";
import "./toast.css";

/** With more than this the oldest are hidden until there is room. */
const MOST_SHOWN = 5;

interface ToastLink {
  readonly text: string;
  readonly to: Place;
}

export interface ToastMessage {
  readonly state: State;
  /** The word of the state, when its own does not fit: "Saved", not "Passed". */
  readonly word?: string;
  readonly title: string;
  readonly description?: string;
  /** Where the thing itself is: it is there after the toast has gone. */
  readonly link?: ToastLink;
  /** A second toast with the same id takes the place of the first; nothing of the first is left. */
  readonly id?: string;
  /** Milliseconds until it goes; 0 keeps it. Base UI's 5 seconds without it. */
  readonly timeout?: number;
}

/** What Base UI carries for us from the message to its toast. */
interface ToastData {
  readonly state: State;
  readonly word: string;
  readonly link: ToastLink | undefined;
}

/** Shows a toast in the `ToastProvider` around the caller. */
export function useToast(): (message: ToastMessage) => void {
  const { add } = Base.useToastManager<ToastData>();
  return ({ state, word, id, title, description, timeout, link }) => {
    // Base UI lays a second toast with the same id over the first: what is not named here would stay.
    const data = { state, word: wordOf(state, word), link };
    add({ id, title, description, timeout, data });
  };
}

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
        {/* It runs while it is shown: what has ended is another toast. */}
        <StateMark state={toast.data?.state ?? "none"} live />
        <div className="kit-toast-text">
          <Base.Title className="kit-toast-title" render={<p />} />
          <div className="kit-toast-more">
            <span className="kit-toast-word">{toast.data?.word}</span>
            <Base.Description render={<span />} />
          </div>
          {toast.data?.link !== undefined && <Link {...toast.data.link} />}
        </div>
        <Base.Close
          aria-hidden={false}
          render={<IconButton label="Close" icon={<Icon name="close" />} />}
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
