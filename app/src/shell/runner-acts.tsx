/**
 * A person's commands for the runner of this machine, where a page says whether one runs: start
 * one, and stop the one that runs, after its running steps or at once. Whether the session may give
 * them is what the server says of the session; one that may not (a delegate, a server that only
 * reads) has the command to copy in the button's place. Before a runner is stopped the page asks,
 * and says so when it is the runner that serves this page. Nothing is drawn as started or stopped
 * on a guess: the page reads the runner again and shows what that read says.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactElement, type RefObject, useEffect, useRef } from "react";
import {
  ActRefused,
  type RunnerAct,
  sendRunnerAct,
  sessionQuery,
} from "../data/acts.ts";
import { type RunnerData, runnerQuery } from "../data/runner.ts";
import { Button } from "../kit/button.tsx";
import { Command } from "../kit/command.tsx";
import { Dialog, DialogClose, Popover } from "../kit/overlay.tsx";
import { Text } from "../kit/text.tsx";
import { useToast } from "../kit/toast.tsx";
import { useServices } from "./services.ts";

type Look = "primary" | "secondary" | "link";
type Size = "small" | "row" | "setting";

const RUNNER_COMMANDS = {
  start: "ofs start",
  drain: "ofs stop",
  stop: "ofs stop --now",
} satisfies Record<RunnerAct, string>;

const IN_TERMINAL = "In your terminal:";
const NOT_DONE = {
  start: "The runner was not started",
  drain: "The runner was not asked to stop",
  stop: "The runner was not asked to stop",
} satisfies Record<RunnerAct, string>;

/** Why this session gives no command for the runner; undefined for one that does, or is not known yet. */
function whyNot(
  session:
    | { acts: { kind: string; reason?: string; name?: string } }
    | undefined,
): string | undefined {
  if (session === undefined || session.acts.kind === "person") return undefined;
  if (session.acts.kind === "delegate")
    return `This control room acts as the delegate ${session.acts.name ?? ""}, and starting and stopping the runner are a person's commands.`;
  return `${(session.acts.reason ?? "This control room cannot act").replace(/\.$/, "")}.`;
}

interface RunnerActing {
  /** What the server last said of the runner; null from a server that does not say. */
  readonly runner: RunnerData | null | undefined;
  /** True for a person; else why not, or undefined until the server has said. */
  readonly may: true | string | undefined;
  /** The server has not said yet, and has not failed to. */
  readonly pending: boolean;
  readonly sending: RunnerAct | undefined;
  readonly give: (act: RunnerAct) => void;
}

function useRunnerActing(): RunnerActing {
  const { ask, send } = useServices();
  const client = useQueryClient();
  const toast = useToast();
  const session = useQuery(sessionQuery(ask));
  const runner = useQuery(runnerQuery(ask));
  // Whether a runner is alive is on every page: each reads again.
  const reread = () => client.invalidateQueries();
  const giving = useMutation({
    mutationKey: ["runner-act"],
    mutationFn: (act: RunnerAct) => sendRunnerAct({ ask, send, client }, act),
    onSuccess: ({ outcome }, act) => {
      // Said where it stays: the server that would say it later is gone by then.
      if (outcome === "asked" && runner.data?.serves === true)
        toast({
          state: "warn",
          word: "Stopping",
          title: "This page stops with the runner",
          description:
            "It is served by the runner that was asked to stop, and shows nothing new once that has. Start both again in a terminal: ofs start --serve",
          id: "runner-serves",
          timeout: 0,
        });
      if (outcome === "none")
        toast({
          state: "warn",
          word: "Nothing to stop",
          title: "No runner is alive",
          description: "It had stopped before it was asked.",
          id: `runner-${act}`,
        });
      return reread();
    },
    onError: (refused, act) => {
      toast({
        state: "fail",
        word: "Not done",
        title: NOT_DONE[act],
        description:
          refused instanceof ActRefused
            ? `${refused.message.replace(/\.$/, "")}. ${IN_TERMINAL} ${refused.command ?? RUNNER_COMMANDS[act]}`
            : "The command could not be sent.",
        id: `runner-${act}`,
        timeout: 0,
      });
      return reread();
    },
  });
  // A runner that started or stopped by itself, or from a terminal: every page reads again.
  const alive = runner.data?.alive;
  const last = useRef(alive);
  useEffect(() => {
    const before = last.current;
    last.current = alive;
    if (before !== undefined && alive !== undefined && before !== alive)
      void client.invalidateQueries({
        predicate: ({ queryKey }) => queryKey[0] !== "runner",
      });
  }, [alive, client]);
  const why = whyNot(session.data);
  return {
    runner: runner.data,
    may:
      session.data === undefined || runner.data === undefined
        ? undefined
        : runner.data === null
          ? "This control room's server does not start or stop a runner."
          : (why ?? true),
    pending: session.isPending || runner.isPending,
    sending: giving.isPending ? giving.variables : undefined,
    give: giving.mutate,
  };
}

interface Drawn {
  readonly look?: Look | undefined;
  readonly size?: Size | undefined;
}

const sized = (size: Size | undefined) => (size === undefined ? {} : { size });

/** The button with the commands under it, for a session that gives none itself. */
const InTerminal = (
  props: Drawn & {
    readonly text: string;
    readonly title: string;
    readonly why: string | undefined;
    readonly commands: readonly RunnerAct[];
  },
) => (
  <Popover
    title={props.title}
    trigger={
      <Button look={props.look ?? "secondary"} {...sized(props.size)}>
        {props.text}
      </Button>
    }
  >
    <Text
      text={
        props.why === undefined ? IN_TERMINAL : `${props.why} ${IN_TERMINAL}`
      }
    />
    {props.commands.map((act) => (
      <Command key={act} command={RUNNER_COMMANDS[act]} />
    ))}
  </Popover>
);

/** **Start runner**: starts one, and works until the server says that it holds the machine. */
export function StartRunner(props: Drawn) {
  const acting = useRunnerActing();
  const { look = "primary", size } = props;
  // Until the server has said who may, it is the same button and cannot be pressed: the one with the
  // command in its place would answer an early click with a terminal, and then be swapped away.
  const { pending } = acting;
  if (acting.may !== true && !pending)
    return (
      <InTerminal
        look={look}
        size={size}
        text="Start runner"
        title="Start the runner"
        why={acting.may}
        commands={["start"]}
      />
    );
  return (
    <Button
      look={look}
      {...sized(size)}
      loading={acting.sending === "start"}
      loadingLabel="Starting"
      {...(pending && { "aria-disabled": true })}
      onClick={() => {
        if (!pending) acting.give("start");
      }}
    >
      Start runner
    </Button>
  );
}

const two = (part: number) => String(part).padStart(2, "0");

/** `process 48213, started 2 March 14:05`: which runner it is, in the reader's own time. */
export function processWords(runner: RunnerData): string {
  if (runner.pid === undefined) return "";
  const since =
    runner.startedAt === undefined ? undefined : new Date(runner.startedAt);
  if (since === undefined || Number.isNaN(since.getTime()))
    return `process ${runner.pid}`;
  const day = since.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
  });
  return `process ${runner.pid}, started ${day} ${two(since.getHours())}:${two(since.getMinutes())}`;
}

const steps = (count: number) =>
  count === 1 ? "1 task" : `${count.toLocaleString("en-US")} tasks`;

/** What is asked before a runner is stopped, and what follows either way. */
function stopAsk(runner: RunnerData) {
  const which = processWords(runner);
  const running =
    runner.running === 0
      ? `The runner${which === "" ? "" : ` (${which})`} runs no task now.`
      : `The runner${which === "" ? "" : ` (${which})`} runs ${steps(runner.running)} now.`;
  return {
    title: "Stop the runner?",
    description: `${running} After its running steps: it starts no new step, lets those that run end, and exits. At once: it cuts them, and the next runner runs them again. Queued tasks wait either way until a runner starts.`,
    serves: runner.serves
      ? "This control room is served by that runner (ofs start --serve). When the runner has stopped, the page stops with it and shows nothing new. Start both again in a terminal: ofs start --serve."
      : undefined,
  };
}

/** The question before a runner is stopped, with both ways to stop it. */
export function StopDialog(props: {
  readonly runner: RunnerData;
  readonly trigger: ReactElement;
  readonly give: (act: RunnerAct) => void;
  /** Shows it from the start in this element, for the workbench. */
  readonly stage?: RefObject<HTMLElement | null>;
}) {
  const { runner, trigger, give, stage } = props;
  const ask = stopAsk(runner);
  const draining = runner.stopping === "after-steps";
  return (
    <Dialog
      trigger={trigger}
      {...(stage !== undefined && { stage })}
      title={draining ? "Stop the runner at once?" : ask.title}
      description={
        draining
          ? "It was asked to stop after its running steps and waits for them. At once: it cuts them, and the next runner runs them again."
          : ask.description
      }
      actions={
        <>
          <DialogClose>
            <Button>Not now</Button>
          </DialogClose>
          <DialogClose>
            <Button
              look={draining ? "primary" : "secondary"}
              onClick={() => give("stop")}
            >
              Stop at once
            </Button>
          </DialogClose>
          {!draining && (
            <DialogClose>
              <Button look="primary" onClick={() => give("drain")}>
                Stop after running steps
              </Button>
            </DialogClose>
          )}
        </>
      }
    >
      {ask.serves !== undefined && <Text text={ask.serves} look="note" />}
    </Dialog>
  );
}

/**
 * **Stop runner**: asks how, and asks the runner. While the runner ends its running steps the
 * button says so, and stops it at once when asked again.
 */
export function StopRunner(props: Drawn) {
  const acting = useRunnerActing();
  const { look = "secondary", size } = props;
  const { runner } = acting;
  if (acting.may !== true || runner === null || runner === undefined)
    return (
      <InTerminal
        look={look}
        size={size}
        text="Stop runner"
        title="Stop the runner"
        why={acting.may === true ? undefined : acting.may}
        commands={["drain", "stop"]}
      />
    );
  const { stopping } = runner;
  const busy = acting.sending !== undefined || stopping === "now";
  const button = (
    <Button
      look={look}
      {...sized(size)}
      loading={busy}
      loadingLabel="Stopping"
      title={
        stopping === "after-steps"
          ? "The runner ends after its running steps. Press to stop it at once."
          : undefined
      }
    >
      {stopping === "after-steps" ? "Stopping after steps" : "Stop runner"}
    </Button>
  );
  if (busy) return button;
  return <StopDialog runner={runner} trigger={button} give={acting.give} />;
}

/** The one of the two that fits: a runner that is alive is stopped, and none is started. */
export const RunnerButton = (props: Drawn & { readonly alive: boolean }) =>
  props.alive ? (
    <StopRunner look={props.look ?? "secondary"} {...sized(props.size)} />
  ) : (
    <StartRunner look={props.look ?? "secondary"} {...sized(props.size)} />
  );
