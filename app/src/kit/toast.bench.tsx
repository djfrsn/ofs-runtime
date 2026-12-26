import {
  type BenchState,
  useOnce,
  useStage,
  type BenchSection,
} from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { LONG } from "./samples.ts";
import { type ToastMessage, ToastProvider, useToast } from "./toast.tsx";

const EACH_STATE = [
  { id: "merge", state: "merge", title: "The pull request is merged" },
  { id: "warn", state: "warn", title: "A gate is open" },
  { id: "run", state: "run", title: "The review started" },
  { id: "fail", state: "fail", title: "The push was refused" },
  { id: "ok", state: "ok", title: "Every check passed" },
] as const;

const TEXTS = [
  { id: "short", state: "ok", word: "Saved", title: "Settings" },
  { id: "long", state: "fail", title: LONG, description: LONG },
] as const;

const WITH_LINK: readonly ToastMessage[] = [
  {
    id: "link",
    state: "warn",
    title: "A gate is open: checkout-limits",
    link: {
      text: "Open the task",
      to: { kind: "inside", path: "/storefront/tasks/t-1" },
    },
  },
];

const WITH_ACT: readonly ToastMessage[] = [
  {
    id: "act",
    state: "ok",
    word: "Moved",
    title: "Moved 3 tasks",
    act: { text: "Undo", onPress: () => {} },
  },
];

/** Shows its toasts once and keeps them. */
function Shown(props: { readonly messages: readonly ToastMessage[] }) {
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

const TOAST_STATES: readonly BenchState[] = [
  {
    name: "ok, fail, run, warn, merge (five, the most shown at once)",
    draw: () => (
      <Staged label="Toasts of each state">
        <Shown messages={EACH_STATE} />
      </Staged>
    ),
  },
  {
    name: "no description, long text",
    draw: () => (
      <Staged label="Toasts with other text">
        <Shown messages={TEXTS} />
      </Staged>
    ),
  },
  {
    name: "with a link",
    draw: () => (
      <Staged label="Toasts with a link">
        <Shown messages={WITH_LINK} />
      </Staged>
    ),
  },
  {
    name: "with a press that takes it back",
    draw: () => (
      <Staged label="Toasts with a press">
        <Shown messages={WITH_ACT} />
      </Staged>
    ),
  },
  {
    name: "arrives",
    draw: () => (
      <Staged label="Toasts that arrive">
        <Arrives />
      </Staged>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "toast",
    title: "Toast",
    order: 120,
    states: TOAST_STATES,
    on: ["window"],
  },
];
