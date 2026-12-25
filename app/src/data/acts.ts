/**
 * How the page acts: who it acts as (`/api/session`), what that session may do at a gate, and
 * its acts: answering a gate, starting a task. What is sent and what comes back are read by the schema the
 * server reads them by (`src/app/act.ts`). An act is a POST with the session's token; every other
 * request of the page is a GET (`reads.ts`).
 */
import { type QueryClient, queryOptions } from "@tanstack/react-query";
import {
  ACT_TOKEN_HEADER,
  ANSWER_PATH,
  type AnswerBody,
  Answered,
  GATE_RIGHTS_PATH,
  GateRights,
  rightsWith,
  RUNNER_ACT_PATH,
  type RunnerAct,
  RunnerActed,
  Session,
  SESSION_PATH,
  START_PATH,
  type StartBody,
  Started,
  TASK_ACT_PATH,
  TASK_RIGHTS_PATH,
  type TaskAct,
  TaskRights,
  Acted,
} from "../../../src/app/act.ts";
import { SetupRefused } from "../../../src/app/setup.ts";
import type { Ask } from "./reads.ts";

export type {
  AnswerBody,
  GateRights,
  RunnerAct,
  StartBody,
  TaskAct,
  TaskRights,
};

/** How the page sends an act to its server: the path, the session's token, and the body as JSON. */
export type Send = (
  path: string,
  token: string,
  body: unknown,
) => Promise<Response>;

/** `fetch` in the browser, which adds the page's own `Origin`. */
export const browserSend: Send = (path, token, body) =>
  fetch(path, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json", [ACT_TOKEN_HEADER]: token },
    body: JSON.stringify(body),
  });

/** What the page says of a server that does not say who it acts as: an older one. */
const NO_ACTS = "This control room's server cannot act.";
const CANNOT_ACT: Session = { acts: { kind: "none", reason: NO_ACTS } };

/** Who the page acts as. Asked once; asked again when an act is refused. */
export const sessionQuery = (ask: Ask) =>
  queryOptions({
    queryKey: ["session"],
    queryFn: async () => {
      const reply = await ask(SESSION_PATH);
      if (reply.status === 404) return CANNOT_ACT;
      if (!reply.ok)
        throw new Error(`${SESSION_PATH} answered ${reply.status}`);
      return Session.parse(await reply.json());
    },
  });

/**
 * Whether whoever is at the page may start work there: true, why not, or undefined until the
 * server has said. `cannot` is what is said of a server that answers who acts and not this.
 */
export const mayStart = (
  session: Session | undefined,
  cannot: string,
): true | string | undefined => {
  if (session === undefined) return undefined;
  if (session.start === undefined) return cannot;
  return session.start.may ? true : session.start.reason;
};

/** What the session may do at one gate. Every event of the gate's task makes it stale. */
export const gateRightsQuery = (
  ask: Ask,
  factory: string,
  task: string,
  gate: string,
) =>
  queryOptions({
    queryKey: ["gate-rights", gate],
    queryFn: async (): Promise<GateRights> => {
      const reply = await ask(
        `${GATE_RIGHTS_PATH}/${encodeURIComponent(gate)}`,
      );
      if (reply.status === 404) return { may: false, reason: NO_ACTS };
      if (!reply.ok)
        throw new Error(`the gate's rights answered ${reply.status}`);
      return GateRights.parse(await reply.json());
    },
    meta: { follows: [{ factory, kind: `task:${task}` }] },
  });

/** What the session may do with one task. Every event of the task makes it stale. */
export const taskRightsQuery = (ask: Ask, factory: string, task: string) =>
  queryOptions({
    queryKey: ["task-rights", task],
    queryFn: async (): Promise<TaskRights> => {
      const reply = await ask(
        `${TASK_RIGHTS_PATH}/${encodeURIComponent(task)}`,
      );
      if (reply.status === 404)
        return rightsWith(() => ({ may: false, reason: NO_ACTS }));
      if (!reply.ok)
        throw new Error(`the task's rights answered ${reply.status}`);
      return TaskRights.parse(await reply.json());
    },
    meta: { follows: [{ factory, kind: `task:${task}` }] },
  });

/** An act the server refused, or could not be asked: its reason, and the command that does the same. */
export class ActRefused extends Error {
  readonly command: string | undefined;
  /** True when the server says the thing to act on is not there to act on any more. */
  readonly gone: boolean;
  /** What is wrong in a factory's files, where a refusal lists it (`src/app/setup.ts`). */
  readonly problems: readonly string[];
  constructor(
    reason: string,
    command?: string,
    gone = false,
    problems: readonly string[] = [],
  ) {
    super(reason);
    this.command = command;
    this.gone = gone;
    this.problems = problems;
  }
}

async function refusalOf(reply: Response): Promise<ActRefused> {
  const said = SetupRefused.safeParse(await reply.json().catch(() => null));
  // 404 and 409: no such gate, or one that was answered or whose task ended meanwhile.
  const gone = reply.status === 404 || reply.status === 409;
  return said.success
    ? new ActRefused(
        said.data.error,
        said.data.command,
        gone,
        said.data.problems,
      )
    : new ActRefused(`The server answered ${reply.status}.`);
}

export interface Acting {
  readonly ask: Ask;
  readonly send: Send;
  readonly client: QueryClient;
}

/**
 * Sends one act and returns the server's answer as JSON. A server that was started again has
 * another token, so an act it refuses is sent once more when the session, asked again, gives
 * another one. Throws `ActRefused` with the server's reason.
 */
export async function sendAct<Said>(
  { ask, send, client }: Acting,
  act: {
    readonly path: string;
    readonly body: unknown;
    /** Reads the server's answer by the schema the server writes it by. */
    readonly said: { parse(json: unknown): Said };
  },
): Promise<Said> {
  const { path, body } = act;
  const post = async (token: string) => {
    try {
      return await send(path, token, body);
    } catch {
      throw new ActRefused("The control room's server does not answer.");
    }
  };
  const { token = "" } = await client.ensureQueryData(sessionQuery(ask));
  let reply = await post(token);
  if (reply.status === 403) {
    const again = await client.fetchQuery({
      ...sessionQuery(ask),
      staleTime: 0,
    });
    if (again.token !== undefined && again.token !== token)
      reply = await post(again.token);
  }
  if (!reply.ok) throw await refusalOf(reply);
  return act.said.parse(await reply.json());
}

/** Sends an answer to a gate. */
export const sendAnswer = (acting: Acting, body: AnswerBody) =>
  sendAct(acting, { path: ANSWER_PATH, body, said: Answered });

/** Sends a task to start: the server queues it, and says which task it is. */
export const sendStart = (acting: Acting, body: StartBody) =>
  sendAct(acting, { path: START_PATH, body, said: Started });

/** One of a person's commands, without the task it is for. */
export type TaskCommand = TaskAct extends infer One
  ? One extends TaskAct
    ? Omit<One, "task">
    : never
  : never;

/** Gives one of a person's commands for a task: the address names the command, the body the rest. */
export function sendTaskAct(acting: Acting, task: string, given: TaskCommand) {
  const { act, ...rest } = given;
  return sendAct(acting, {
    path: `${TASK_ACT_PATH}/${act}`,
    body: { ...rest, task },
    said: Acted,
  });
}

/** Gives one of a person's commands for the runner of this machine: the address says all of it. */
export const sendRunnerAct = (acting: Acting, act: RunnerAct) =>
  sendAct(acting, {
    path: `${RUNNER_ACT_PATH}/${act}`,
    body: {},
    said: RunnerActed,
  });
