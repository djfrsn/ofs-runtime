/**
 * The parts of a task's thread, drawn from made-up answers of the read that is not served yet
 * (`pages/task/seed-thread.ts`), each through the page's own reading of it
 * (`pages/task/thread-read.ts`): what the workbench shows is what the page will show of a real
 * answer. `live` draws the controls as they will be; the last state of each draws them as a page
 * may show them today, off.
 */
import {
  BLOCKED,
  ENDED,
  QUEUED,
  TAKEN_BACK,
  WRITTEN,
} from "../pages/task/seed-thread.ts";
import {
  blockedOf,
  cancelledOf,
  interruptOf,
  queuedOf,
  readThread,
  reopenOf,
  replyOf,
  saidOf,
  type ThreadData,
} from "../pages/task/thread-read.ts";
import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { QueuedMessage, ReplyBox, ThreadNote } from "./thread.tsx";
import { BlockedCard, ReopenCard, ReopenedLine } from "./thread-cards.tsx";

/** A made-up answer as the page reads it. */
function read(answer: unknown): ThreadData {
  const thread = readThread(answer);
  if (thread === undefined) throw new Error("a made-up thread cannot be read");
  return thread;
}

const queued = read(QUEUED);
const takenBack = read(TAKEN_BACK);
const blocked = read(BLOCKED);
const ended = read(ENDED);
const interrupt = interruptOf(queued.reply);

const Queued = (props: { readonly live?: boolean | undefined }) =>
  queuedOf(queued).map(({ id, text, when }) => (
    <QueuedMessage key={id} text={text} when={when} live={props.live} />
  ));

const THREAD_STATES: readonly BenchState[] = [
  {
    name: "A message the worker has",
    draw: () => (
      <QueuedMessage
        text="Keep the fix inside packages/preview."
        when="release-desk to lifecycle-worker · it has it, in the turn under way"
        taken
      />
    ),
  },
  {
    name: "A message queued behind a turn",
    draw: () => (
      <>
        <Queued live />
        <ReplyBox {...replyOf(queued)} text={WRITTEN.running} live />
      </>
    ),
  },
  {
    name: "The ways to send, open",
    draw: () => (
      <>
        <Queued live />
        <ReplyBox
          {...replyOf(queued)}
          text={WRITTEN.running}
          menu={queued.reply.whileRunning}
          live
        />
      </>
    ),
  },
  {
    name: "Asked before a turn is cancelled",
    draw: () => (
      <>
        <Queued live />
        <ReplyBox
          {...replyOf(queued)}
          text={WRITTEN.running}
          confirm={interrupt.confirm}
          live
        />
      </>
    ),
  },
  {
    name: "A turn cancelled, a message taken back",
    draw: () => (
      <>
        {cancelledOf(takenBack).map(({ id, icon, text }) => (
          <ThreadNote key={id} icon={icon} text={text} />
        ))}
        <ReplyBox
          {...replyOf(takenBack)}
          interrupt={false}
          note={interrupt.note}
          live
        />
      </>
    ),
  },
  {
    name: "Long text",
    draw: () => (
      <>
        <QueuedMessage text={LONG} when={LONG} live />
        <ReplyBox
          to={UNBROKEN}
          context={saidOf(LONG)}
          text={LONG}
          chips={[UNBROKEN, LONG]}
          chosen={LONG}
          hint={LONG}
          interrupt
          note={LONG}
          live
        />
      </>
    ),
  },
  {
    name: "Not built yet: every control off",
    draw: () => (
      <>
        <Queued />
        <ReplyBox {...replyOf(queued)} text={WRITTEN.running} />
      </>
    ),
  },
];

const Blocked = (props: {
  readonly chosen?: string | undefined;
  readonly live?: boolean | undefined;
}) =>
  blocked.blocked === undefined ? null : (
    <>
      <BlockedCard {...blockedOf(blocked.blocked)} />
      <ReplyBox
        {...replyOf(blocked)}
        chosen={props.chosen}
        text={props.chosen}
        live={props.live}
      />
    </>
  );

const BLOCKED_STATES: readonly BenchState[] = [
  { name: "A worker that needs a decision", draw: () => <Blocked live /> },
  {
    name: "An offered answer chosen",
    draw: () => <Blocked chosen={BLOCKED.blocked?.suggestions[1]} live />,
  },
  {
    name: "Long text",
    draw: () => (
      <BlockedCard
        worker={UNBROKEN}
        reason={saidOf(`${LONG} \`${UNBROKEN}\``)}
        assumptions={[LONG, UNBROKEN]}
        changed={[saidOf(LONG), saidOf(`\`${UNBROKEN}\``), saidOf(LONG)]}
      />
    ),
  },
  { name: "Not built yet: every control off", draw: () => <Blocked /> },
];

const Reopen = (props: { readonly live?: boolean | undefined }) => {
  if (ended.reopen === undefined) return null;
  const { reopened: _reopened, ...card } = reopenOf(ended.reopen);
  return (
    <>
      <ReopenCard {...card} live={props.live} />
      <ReplyBox {...replyOf(ended)} text={WRITTEN.ended} live={props.live} />
    </>
  );
};

const REOPEN_STATES: readonly BenchState[] = [
  { name: "Asked before a task is reopened", draw: () => <Reopen live /> },
  {
    name: "Reopened",
    draw: () =>
      ended.reopen === undefined ? null : (
        <ReopenedLine {...reopenOf(ended.reopen).reopened} />
      ),
  },
  {
    name: "Not sent",
    draw: () => (
      <>
        <ThreadNote
          icon="info"
          text="Not sent. The task stays complete; your message is still in the box."
        />
        <ReplyBox {...replyOf(ended)} text={WRITTEN.ended} live />
      </>
    ),
  },
  {
    name: "Long text",
    draw: () => (
      <>
        <ReopenCard
          stage={UNBROKEN}
          words={saidOf(LONG)}
          runs={[
            { name: UNBROKEN, words: LONG },
            { name: "ship", gate: true, words: LONG },
          ]}
          kept={[
            { icon: "folder", label: "Worktree", value: UNBROKEN },
            { icon: "trigger", label: "Branch", value: LONG },
          ]}
          uses={saidOf(LONG)}
          live
        />
        <ReopenedLine stage={UNBROKEN} words={LONG} />
      </>
    ),
  },
  { name: "Not built yet: every control off", draw: () => <Reopen /> },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "thread", title: "Thread: queued and reply", states: THREAD_STATES },
  { id: "thread-blocked", title: "Thread: blocked", states: BLOCKED_STATES },
  { id: "thread-reopen", title: "Thread: reopen", states: REOPEN_STATES },
];
