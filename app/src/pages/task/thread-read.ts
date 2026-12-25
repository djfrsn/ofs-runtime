/**
 * A task's thread as its page will read it (`GET /api/task/<id>/thread`, NOT SERVED YET: the
 * shape is `src/ui/server/api/thread-types.ts`), and what each part of `kit/thread.tsx` and
 * `kit/thread-cards.tsx` is given of it. Nothing asks a server for it: the workbench draws the
 * parts from made-up answers (`seed-thread.ts`) read here, so the day the route exists the page
 * needs a query and nothing else.
 */
import { z } from "zod";
import type { RecordIconName } from "../../kit/record-icon.tsx";
import type { ReplyBoxProps, Said } from "../../kit/thread.tsx";
import type { ReopenStep } from "../../kit/thread-cards.tsx";
import { stageLook } from "./stage-look.ts";

const Message = z.object({
  id: z.string(),
  text: z.string(),
  from: z.string(),
  sentAt: z.string(),
  state: z.enum(["queued", "delivered", "cancelled"]),
  afterTurn: z.number().optional(),
  interrupted: z.boolean().optional(),
  stage: z.string().optional(),
  turn: z.number().optional(),
});

const Reply = z.object({
  worker: z.string(),
  stage: z.string(),
  state: z.enum(["running", "waiting", "blocked", "completed"]),
  turn: z.number().optional(),
  attempt: z.number().optional(),
  maxAttempts: z.number().optional(),
  whileRunning: z.enum(["wait", "interrupt"]).catch("wait"),
});

const Blocked = z.object({
  worker: z.string(),
  stage: z.string(),
  visit: z.number(),
  since: z.string(),
  reason: z.string(),
  assumptions: z.array(z.string()).catch([]),
  suggestions: z.array(z.string()).catch([]),
  filesChanged: z.number().catch(0),
  files: z.array(z.string()).catch([]),
  checks: z.enum(["not-run", "passed", "failed"]).catch("not-run"),
});

const Reopen = z.object({
  stage: z.string(),
  worker: z.string(),
  visit: z.number(),
  maxVisits: z.number(),
  runsAgain: z.array(
    z.object({
      name: z.string(),
      kind: z.enum(["stage", "gate"]),
      visit: z.number().optional(),
    }),
  ),
  kept: z.object({
    worktree: z.string().optional(),
    branch: z.string().optional(),
    pullRequest: z.number().optional(),
  }),
});

const Thread = z.object({
  reply: Reply,
  // A message this version cannot read is left out; the others are shown.
  messages: z.array(Message.optional().catch(undefined)).catch([]),
  blocked: Blocked.optional().catch(undefined),
  reopen: Reopen.optional().catch(undefined),
});

type MessageData = z.infer<typeof Message>;
export type ReplyData = z.infer<typeof Reply>;
export type BlockedData = z.infer<typeof Blocked>;
export type ReopenData = z.infer<typeof Reopen>;
export interface ThreadData {
  readonly reply: ReplyData;
  readonly messages: readonly MessageData[];
  readonly blocked?: BlockedData | undefined;
  readonly reopen?: ReopenData | undefined;
}

/** The thread of an answer, or none for an answer that does not say whom a reply goes to. */
export function readThread(answer: unknown): ThreadData | undefined {
  const read = Thread.safeParse(answer);
  if (!read.success) return undefined;
  const { messages, ...rest } = read.data;
  return { ...rest, messages: messages.filter((one) => one !== undefined) };
}

/** A text with the names between backticks as code. A mark without its pair is text. */
export function saidOf(text: string): Said {
  const pieces = text.split("`");
  if (pieces.length % 2 === 0) return [{ text }];
  return pieces
    .map((piece, at) =>
      at % 2 === 1 ? { text: piece, code: true } : { text: piece },
    )
    .filter(({ text: piece }) => piece !== "");
}

/** The messages that wait for a turn to end, each with when it is delivered. */
export const queuedOf = (thread: ThreadData) =>
  thread.messages
    .filter(({ state }) => state === "queued")
    .map(({ id, text, afterTurn }) => ({
      id,
      text,
      when:
        afterTurn === undefined
          ? "delivers when the turn ends"
          : `delivers when turn ${afterTurn} ends`,
    }));

/** The messages that were taken back, each in a line that says it was never sent. */
export const cancelledOf = (thread: ThreadData) =>
  thread.messages
    .filter(({ state }) => state === "cancelled")
    .map(({ id }) => ({
      id,
      icon: "cross" as const,
      text: "Queued message cancelled. It was never sent.",
    }));

const STANDS = {
  running: "working",
  waiting: "waiting on your answer",
  blocked: "blocked",
  completed: "completed",
} as const;

/** The box of a reply: whom it goes to, where that worker stands, and what sending does now. */
export function replyOf(thread: ThreadData): ReplyBoxProps {
  const { reply, blocked } = thread;
  const running = reply.state === "running";
  const stands =
    running && reply.turn !== undefined
      ? `turn ${reply.turn} running`
      : STANDS[reply.state];
  return {
    to: reply.worker,
    context: [
      { text: "at " },
      { text: reply.stage, code: "stage" },
      { text: ` · ${stands}` },
    ],
    tone: reply.state === "blocked" ? "blocked" : undefined,
    chips: reply.state === "blocked" ? blocked?.suggestions : undefined,
    // A reply can cancel a turn only while one runs, and only where a reply waits by default.
    interrupt: running && reply.whileRunning === "wait",
    hint:
      reply.state === "completed"
        ? "A reply reopens the task at this stage."
        : running
          ? undefined
          : "Goes straight into this agent's conversation in the task.",
  };
}

/** What the box asks before it cancels the running turn, and what it says once it has. */
export function interruptOf(reply: ReplyData) {
  const turn = reply.turn === undefined ? "the turn" : `turn ${reply.turn}`;
  const title = `Interrupt ${turn}?`;
  const attempt =
    reply.attempt === undefined || reply.maxAttempts === undefined
      ? "the attempt is unchanged"
      : `attempt ${reply.attempt} of ${reply.maxAttempts} is unchanged`;
  return {
    confirm: {
      title,
      words: `Cancels ${turn} and sends now. Doesn't use an attempt.`,
    },
    note: `${turn.charAt(0).toUpperCase()}${turn.slice(1)} cancelled. Your message is the next prompt; ${attempt}.`,
  };
}

const CHECKS = {
  "not-run": "checks not run yet",
  passed: "checks passed",
  failed: "checks failed",
} as const;

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

/** The card of a worker that cannot go on. */
export function blockedOf(blocked: BlockedData) {
  const first = blocked.files[0];
  return {
    worker: blocked.worker,
    stage: blocked.stage,
    visit: `visit ${blocked.visit}`,
    reason: saidOf(blocked.reason),
    assumptions: blocked.assumptions,
    changed: [
      [{ text: `${plural(blocked.filesChanged, "file")} changed so far` }],
      ...(first === undefined ? [] : [[{ text: first, code: true }]]),
      [{ text: CHECKS[blocked.checks] }],
    ] satisfies Said[],
  };
}

/** What a step that runs again does, in a few words. */
function stepOf(
  step: ReopenData["runsAgain"][number],
  first: boolean,
): ReopenStep {
  const { name, kind, visit } = step;
  if (kind === "gate")
    return { name, gate: true, words: "human gate · asks you again" };
  return {
    name,
    look: stageLook(name),
    words: first
      ? `${visit === undefined ? "a new visit" : `visit ${visit}`} · your message is the prompt`
      : "runs again on what changed",
  };
}

/** The card that says what reopening the task does. */
export function reopenOf(reopen: ReopenData) {
  const { stage, worker, visit, maxVisits, kept } = reopen;
  const rows: { icon: RecordIconName; label: string; value: string }[] = [];
  if (kept.worktree !== undefined)
    rows.push({ icon: "folder", label: "Worktree", value: kept.worktree });
  if (kept.branch !== undefined)
    rows.push({ icon: "trigger", label: "Branch", value: kept.branch });
  if (kept.pullRequest !== undefined)
    rows.push({
      icon: "outside",
      label: "PR",
      value: `#${kept.pullRequest} is updated, not replaced`,
    });
  rows.push({
    icon: "unfold",
    label: "History",
    value: "Earlier turns stay in the conversation",
  });
  return {
    stage,
    look: stageLook(stage),
    words: [
      { text: `The task is complete. Your message starts visit ${visit} of ` },
      { text: stage, code: "stage" },
      {
        text: ` in ${worker}'s conversation, and everything after it runs again, so a follow-up can't skip the review or the gates.`,
      },
    ] satisfies Said,
    runs: reopen.runsAgain.map((step, at) => stepOf(step, at === 0)),
    kept: rows,
    uses: [
      { text: "Uses a new visit: " },
      { text: stage, code: "stage" },
      { text: ` ${visit} of ${maxVisits}.` },
    ] satisfies Said,
    reopened: {
      stage,
      words: `visit ${visit} · ${worker} is reading your message`,
    },
  };
}
