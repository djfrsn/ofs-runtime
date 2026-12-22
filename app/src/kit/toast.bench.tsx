import {
  LONG_TEXT,
  OnSurfaces,
  State,
  useOnce,
  useStage,
} from "../workbench/states.tsx";
import { Button } from "./button.tsx";
import { ToastProvider, useToast } from "./toast.tsx";

const EACH_STATE = [
  { id: "merge", state: "merge", title: "The pull request is merged" },
  { id: "warn", state: "warn", title: "A gate is open" },
  { id: "run", state: "run", title: "The review started" },
  { id: "fail", state: "fail", title: "The push was refused" },
  { id: "ok", state: "ok", title: "Every check passed" },
] as const;

const TEXTS = [
  { id: "short", state: "ok", word: "Saved", title: "Settings" },
  { id: "long", state: "fail", title: LONG_TEXT, description: LONG_TEXT },
] as const;

type Message = Parameters<ReturnType<typeof useToast>>[0];

/** Shows its toasts once and keeps them. */
function Shown(props: { readonly messages: readonly Message[] }) {
  const show = useToast();
  useOnce(() => {
    for (const message of props.messages) show({ ...message, timeout: 0 });
  });
  return null;
}

type Provided = Parameters<typeof ToastProvider>[0];

/** Toasts in a box of their own, and not in the page's corner. */
function Staged(props: Omit<Provided, "stage">) {
  const stage = useStage();
  return (
    <div ref={stage} className="bench-stage" data-size="large">
      <ToastProvider {...props} stage={stage} />
    </div>
  );
}

function Arrives() {
  const show = useToast();
  return (
    <Button
      onClick={() =>
        show({
          state: "ok",
          word: "Saved",
          title: "The task is saved",
          description: "It starts when a runner is free.",
          timeout: 0,
        })
      }
    >
      Show a toast
    </Button>
  );
}

const states = () => (
  <>
    <State
      name="ok, fail, run, warn, merge (five, the most shown at once)"
      wide
    >
      <Staged label="Toasts of each state">
        <Shown messages={EACH_STATE} />
      </Staged>
    </State>
    <State name="no description, long text" wide>
      <Staged label="Toasts with other text">
        <Shown messages={TEXTS} />
      </Staged>
    </State>
    <State name="arrives" wide>
      <Staged label="Toasts that arrive">
        <Arrives />
      </Staged>
    </State>
  </>
);

export const ToastBench = () => (
  <OnSurfaces states={states} on={["surface-window"]} />
);
