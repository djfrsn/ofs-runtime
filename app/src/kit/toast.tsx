/**
 * A short word about something that just happened. It goes by itself, so nothing else is in it but
 * a link to what it is about, or the one press that takes back what was just done.
 */
import { Toast as Base } from "@base-ui/react/toast";
import type { ReactNode, RefObject } from "react";
import { Button, IconButton } from "./button.tsx";
import { Icon } from "./icon.tsx";
import { useInSight } from "./in-sight.ts";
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

/** One thing to press, which closes the toast. */
interface ToastAct {
  readonly text: string;
  readonly onPress: () => void;
}

export interface ToastMessage {
  readonly state: State;
  /** The word of the state, when its own does not fit: "Saved", not "Passed". */
  readonly word?: string;
  readonly title: string;
  readonly description?: string;
  /** Where the thing itself is: it is there after the toast has gone. */
  readonly link?: ToastLink;
  /** What takes it back. */
  readonly act?: ToastAct;
  /** A second toast with the same id takes the place of the first; nothing of the first is left. */
  readonly id?: string;
  /** Milliseconds until it goes; 0 keeps it. Base UI's 5 seconds without it. */
  readonly timeout?: number;
  /**
   * Instead of `timeout`: milliseconds a person can see it until it goes. They stand still while the
   * page is not visible and while the pointer or the keyboard focus is on this toast. Base UI's own
   * time also stands still while another window is in front, and for all toasts at once.
   */
  readonly inSight?: number;
}

/** What Base UI carries for us from the message to its toast. */
interface ToastData {
  readonly state: State;
  readonly word: string;
  readonly link: ToastLink | undefined;
  readonly act: ToastAct | undefined;
  readonly inSight: number | undefined;
}

/** Shows a toast in the `ToastProvider` around the caller. */
export function useToast(): (message: ToastMessage) => void {
  const { add } = Base.useToastManager<ToastData>();
  return ({ state, word, id, title, description, link, act, ...time }) => {
    const { inSight } = time;
    const timeout = inSight === undefined ? time.timeout : 0;
    // Base UI lays a second toast with the same id over the first: what is not named here would stay.
    const data = { state, word: wordOf(state, word), link, act, inSight };
    add({ id, title, description, timeout, data });
  };
}

/** Takes the toast with this id away; nothing happens when it has gone. */
export function useCloseToast(): (id: string) => void {
  return Base.useToastManager<ToastData>().close;
}

type Shown = ReturnType<
  typeof Base.useToastManager<ToastData>
>["toasts"][number];

function ToastCard({ toast }: { readonly toast: Shown }) {
  const { close } = Base.useToastManager<ToastData>();
  const act = toast.data?.act;
  const held = useInSight({
    time: toast.data?.inSight,
    // Every message has data of its own, also one that takes the place of another.
    of: toast.data,
    out: toast.limited === true || toast.transitionStatus === "ending",
    end: () => close(toast.id),
  });
  return (
    <Base.Root
      toast={toast}
      swipeDirection={[]}
      className="kit-toast"
      {...held}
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
      {act !== undefined && (
        <Button
          size="small"
          onClick={() => {
            close(toast.id);
            act.onPress();
          }}
        >
          {act.text}
        </Button>
      )}
      <Base.Close
        aria-hidden={false}
        render={<IconButton label="Close" icon={<Icon name="close" />} />}
      />
    </Base.Root>
  );
}

/** The newest is on top and the others keep their place under it. */
function ToastList() {
  const { toasts } = Base.useToastManager<ToastData>();
  return toasts.map((toast) => <ToastCard key={toast.id} toast={toast} />);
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
