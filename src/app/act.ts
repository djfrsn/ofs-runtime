/**
 * What the control room's page and its server say to each other about acting: who the page acts
 * as, what it may do at one gate, and the body of an answer. One schema for both sides, so the page
 * cannot send what the server does not read; this module imports zod alone (`app/` builds it into
 * the page).
 */
import { z } from "zod";

/** Where the page asks who it acts as. */
export const SESSION_PATH = "/api/session";
/** Where the page asks what its session may do at one gate: this, a slash and the gate's id. */
export const GATE_RIGHTS_PATH = "/api/session/gate";
/** Where an answer to a gate is sent. */
export const ANSWER_PATH = "/api/act/answer";
/** Where a new task is sent. */
export const START_PATH = "/api/act/start";
/** Where the page asks what its session may do with one task: this, a slash and the task's id. */
export const TASK_RIGHTS_PATH = "/api/session/task";
/** Where a person's commands for a task are sent: this, a slash and one of `TASK_ACTS`. */
export const TASK_ACT_PATH = "/api/act/task";
/** What `ofs cancel`, `ofs pause`, `ofs stop <task>`, `ofs resume` of a paused task, `ofs retry`, `ofs reopen`, `ofs resolve` with its two answers, `ofs accept`, `ofs say` and `ofs rename` do. */
export const TASK_ACTS = [
  "cancel",
  "pause",
  "stop",
  "resume",
  "retry",
  "reopen",
  "resolve",
  "confirm",
  "refuse",
  "accept",
  "say",
  "rename",
] as const;
/** Where the page reads the runner of this machine (`src/ui/server/api/runner-types.ts`). */
export const RUNNER_PATH = "/api/runner";
/** Where a person's commands for the runner are sent: this, a slash and one of `RUNNER_ACTS`. */
export const RUNNER_ACT_PATH = "/api/act/runner";
/**
 * `start` is `ofs start`. `drain` is `ofs stop`: the runner starts no new step, lets the steps
 * that run end, and exits. `stop` is `ofs stop --now`: it quits at once and cuts them.
 */
export const RUNNER_ACTS = ["start", "drain", "stop"] as const;
export type RunnerAct = (typeof RUNNER_ACTS)[number];
/** The header that carries the session's token with every act. */
export const ACT_TOKEN_HEADER = "x-ofs-act-token";
/** The most bytes the body of an act may have. */
export const ACT_BODY_LIMIT = 256 * 1024;
/**
 * The most bytes the body of a start may have: the documents of one task (8 MiB together,
 * `src/documents/types.ts`) as JSON, which writes a quote or a line's end in two bytes.
 */
export const START_BODY_LIMIT = 20 * 1024 * 1024;

const line = (max: number) => z.string().trim().min(1).max(max);

/** Who the control room acts as, or why it cannot act. */
export const Acts = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("person"), name: z.string() }),
  z.object({ kind: z.literal("delegate"), name: z.string() }),
  z.object({ kind: z.literal("none"), reason: z.string() }),
]);
export type Acts = z.infer<typeof Acts>;

/** Whether the session may do one thing; when it may not, `reason` says why. */
export const Right = z.discriminatedUnion("may", [
  z.object({ may: z.literal(true) }),
  z.object({ may: z.literal(false), reason: z.string() }),
]);
export type Right = z.infer<typeof Right>;

/**
 * The answer of `SESSION_PATH`. `acts` is as whom a person's commands are given (answering a
 * gate, cancelling, retrying, resolving, accepting). `start` is whether a task may be started,
 * which is no person's command alone: an agent may, as `ofs run` lets it. The token is there
 * when the session can do any of it, and only then.
 */
export const Session = z.object({
  acts: Acts,
  start: Right.optional(),
  token: z.string().optional(),
});
export type Session = z.infer<typeof Session>;

/**
 * What the session may do at one gate. `choices` are the answers it may give, of those the gate
 * declares; null for a gate that takes any words. When it may not, `reason` says why.
 * Which answer may carry criteria is the runtime's rule, asked here and not worked out by the page.
 */
export const GateRights = z.discriminatedUnion("may", [
  z.object({
    may: z.literal(true),
    choices: z.array(z.string()).nullable(),
    /**
     * There when an answer the session may give can change the task's criteria: the list such an
     * answer changes (a proposal that waits at this gate, else the list in force), and `with`,
     * the answers that may carry a change; null for a gate that takes any words.
     */
    criteria: z
      .object({
        list: z.array(z.object({ id: z.string(), text: z.string() })),
        with: z.array(z.string()).nullable(),
      })
      .optional(),
  }),
  z.object({ may: z.literal(false), reason: z.string() }),
]);
export type GateRights = z.infer<typeof GateRights>;

/**
 * An answer to a gate, as `ofs answer` takes one: the choice, the text, how far the task runs from
 * it (`to`, as `--to`: `next`, a checkpoint of the factory or `pull-request`), and what an answer
 * that sends the task back to work may say of its criteria. `criteria` is the whole list (`--criteria`,
 * as texts and never as a file); the three others are single changes (`--remove-criterion`,
 * `--change-criterion`, `--add-criterion`) and do not go with it.
 */
export const AnswerBody = z
  .strictObject({
    gate: line(64),
    choice: line(200).optional(),
    text: z.string().max(100_000).optional(),
    to: line(200).optional(),
    criteria: z.array(z.string().max(8000)).min(1).max(200).optional(),
    removeCriteria: z.array(line(64)).max(200).optional(),
    changeCriteria: z
      .array(z.strictObject({ id: line(64), text: z.string().max(8000) }))
      .max(200)
      .optional(),
    addCriteria: z.array(z.string().max(8000)).max(200).optional(),
    /** With the approval of a proposed improvement: the request of its task, changed by the person. */
    request: z.string().max(100_000).optional(),
  })
  .refine(
    (body) =>
      body.criteria === undefined ||
      (body.removeCriteria ?? []).length +
        (body.changeCriteria ?? []).length +
        (body.addCriteria ?? []).length ===
        0,
    "criteria gives the whole list: it does not go with removeCriteria, changeCriteria or addCriteria",
  );
export type AnswerBody = z.infer<typeof AnswerBody>;

/** What the server says of an answer it recorded. */
export const Answered = z.object({
  gate: z.object({ id: z.string(), taskId: z.string() }),
  /** The task an approved improvement started. */
  started: z.string().optional(),
  /** Whether a runner is alive to take the task on; without one it waits for `ofs start`. */
  runnerAlive: z.boolean(),
});
export type Answered = z.infer<typeof Answered>;

/**
 * A task to start, as `ofs run --detach` takes one. `criteria` is the text of a criteria file (a
 * list, numbered or with `-`, or paragraphs separated by a blank line), never the path of one.
 * `documents` are the files a person chose, each by its name with its whole text: what `--attach`
 * reads from the disk, the page sends, and the server opens no file for it.
 */
export const StartBody = z.strictObject({
  factory: line(200),
  request: z.string().trim().min(1).max(100_000),
  ticket: line(200).optional(),
  name: line(1000).optional(),
  criteria: z.string().max(400_000).optional(),
  documents: z
    .array(z.strictObject({ name: line(200), content: z.string() }))
    .max(100)
    .optional(),
  /**
   * The landed task that caused what this one is to mend, as `--caused-by` names it: its id, its
   * ticket key, or the merged commit or pull request it landed.
   */
  causedBy: line(500).optional(),
  /** The branch the task starts from and lands on, as `--branch` names it (`auto`: a model chooses). */
  branch: line(255).optional(),
  /** The branch it lands on, when that is another, as `--lands-in` names it. */
  landsIn: line(255).optional(),
});
export type StartBody = z.infer<typeof StartBody>;

/** What the server says of a task it queued. */
export const Started = z.object({
  task: z.object({ id: z.string(), factory: z.string() }),
  /** Whether a runner is alive to run it; without one it waits for `ofs start`. */
  runnerAlive: z.boolean(),
  /** One line, when a completed task of the factory carries the same ticket: which, and when. */
  earlier: z.string().optional(),
});
export type Started = z.infer<typeof Started>;

/**
 * What the session may do with one task: a right for each of `TASK_ACTS`. A person may do all of
 * them, a delegate those the machine config gives it for the task's factory, by the rule its
 * command with `--as` is held to. `rename` is no person's alone: whoever may start a task may.
 * Whether the task is in a state that takes the command is the runtime's to say when it is given.
 */
export const TaskRights = z.record(z.enum(TASK_ACTS), Right);
export type TaskRights = z.infer<typeof TaskRights>;

/** The rights of a session with one task, where `right` says each. */
export const rightsWith = (
  right: (act: (typeof TASK_ACTS)[number]) => Right,
): TaskRights => ({
  cancel: right("cancel"),
  pause: right("pause"),
  stop: right("stop"),
  resume: right("resume"),
  retry: right("retry"),
  reopen: right("reopen"),
  resolve: right("resolve"),
  confirm: right("confirm"),
  refuse: right("refuse"),
  accept: right("accept"),
  say: right("say"),
  rename: right("rename"),
});

const task = line(64);
const note = z.string().trim().min(1).max(100_000).optional();

/** The whole id of the commit the person was shown: an answer never counts for another one. */
const matched = z.string().regex(/^[0-9a-f]{40,64}$/);

/**
 * One of a person's commands for a task, with what the command takes. `confirm` and `refuse` answer
 * the near match that waits on it (docs/cli.md, "A near match").
 */
export const TaskAct = z.discriminatedUnion("act", [
  z.strictObject({
    act: z.literal("cancel"),
    task,
    reason: z.string().trim().min(1).max(2000).optional(),
  }),
  z.strictObject({ act: z.literal("pause"), task, note }),
  z.strictObject({
    act: z.literal("stop"),
    task,
    note,
    /** The person was told that the command that runs is not run again by itself. */
    cutCommand: z.literal(true).optional(),
  }),
  z.strictObject({ act: z.literal("resume"), task, note }),
  z.strictObject({ act: z.literal("retry"), task, note }),
  z.strictObject({
    act: z.literal("reopen"),
    task,
    /** Why: the worker is given it. */
    reason: z.string().trim().min(1).max(100_000),
    /** The stage to begin at; without it, the one of the worker who made the change. */
    from: line(200).optional(),
    /** The check that failed, when that is the reason: its name, and where to read of it. */
    check: z
      .strictObject({ name: line(200), url: line(2000).optional() })
      .optional(),
  }),
  z.strictObject({
    act: z.literal("resolve"),
    task,
    note: z.string().trim().min(1).max(100_000),
    /** A full or abbreviated commit id of the work. */
    commit: z
      .string()
      .trim()
      .regex(/^[0-9a-fA-F]{4,40}$/)
      .optional(),
  }),
  z.strictObject({ act: z.literal("confirm"), task, commit: matched }),
  z.strictObject({ act: z.literal("refuse"), task, commit: matched }),
  z.strictObject({ act: z.literal("accept"), task }),
  z.strictObject({
    act: z.literal("say"),
    task,
    /** The worker it is for; without it, the one of the agent stage the task entered last. */
    to: line(200).optional(),
    /** The person's exact words. The runtime refuses blank ones. */
    text: z.string().max(100_000),
    /** Into the running turn, or held until it ends; without it, as `into-turn`. */
    way: z.enum(["into-turn", "after-turn"]).optional(),
    /**
     * The person was told what runs again: the task ended, and the words open it at that worker's
     * stage, as `reopen` does with them as the reason.
     */
    reopen: z.literal(true).optional(),
  }),
  z.strictObject({
    act: z.literal("rename"),
    task,
    /** The new name; a blank one takes the name away. The runtime says what a name may be. */
    name: z.string().max(1000),
  }),
]);
export type TaskAct = z.infer<typeof TaskAct>;

/** What the server says of a command it gave: the task as it now is. */
export const Acted = z.object({
  task: z.object({ id: z.string(), factory: z.string(), status: z.string() }),
  /** Whether a runner is alive to take the task on; without one it waits for `ofs start`. */
  runnerAlive: z.boolean(),
});
export type Acted = z.infer<typeof Acted>;

/** The body of an act on the runner: the address says all of it. */
export const RunnerBody = z.strictObject({});

/**
 * What the server says of an act on the runner it took. Of a start: `started` once the new
 * process holds the home's lock, `running` when one already did. Of a drain or a stop: `asked`
 * once the request is written where the runner looks, with the steps it ran then, and `none` when
 * no runner was there to ask. The server never waits for a runner to stop: the page reads
 * `RUNNER_PATH` until it has.
 */
export const RunnerActed = z.object({
  act: z.enum(RUNNER_ACTS),
  outcome: z.enum(["started", "running", "asked", "none"]),
  pid: z.number().optional(),
  steps: z.number().optional(),
});
export type RunnerActed = z.infer<typeof RunnerActed>;

/** What the server says of an act it refused: the reason, and the command that does the same. */
export const Refused = z.object({
  error: z.string(),
  command: z.string().optional(),
});
export type Refused = z.infer<typeof Refused>;
