/**
 * Shared by the tests of the control room's acting routes: a scratch home with a task at a gate, a
 * server over it started in a chosen environment, and requests as the page sends them.
 */
import { request } from "node:http";
import { expect } from "vitest";
import {
  ACT_TOKEN_HEADER,
  ANSWER_PATH,
  GATE_RIGHTS_PATH,
  GateRights,
  Refused,
  Session,
  SESSION_PATH,
} from "../../src/app/act.js";
import {
  type AppServerOptions,
  startAppServer,
} from "../../src/app/server/server.js";
import { type RoleMapping, updateConfig } from "../../src/registry/config.js";
import type { DelegateMapping } from "../../src/registry/delegates.js";
import { registerFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import { logOf } from "../review/helpers.js";
import {
  cli,
  type FactoryFiles,
  fakeDrivers,
  closeBeforeRemoval,
  gateIdFrom,
  personEnv,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";
import { PAGE_ROOT } from "../ui/helpers.js";

// A file's tests may run beside each other, so what they made is kept to its end.
const temp = useTemp("file");

/** The person these tests are: a fixture names no user of the machine it runs on. */
export const PERSON = { OFS_ACTOR: "sam" };
/** A coding agent's shell that names the delegate it acts as. */
export const AGENT = { CLAUDECODE: "1", OFS_ACTOR: "foreman-bot" };

export interface Gated {
  home: string;
  factory: string;
  taskId: string;
  gateId: string;
}

/** A scratch home with one task of a small factory waiting at its `ship` gate (approve | reject). */
export async function atShipGate(
  prefix: string,
  {
    roles,
    env = {},
    ...spec
  }: Pick<FactoryFiles, "shipGateXOfs" | "implementerExtra" | "reportXOfs"> & {
    /** The roles of the machine config, set before the task runs. */
    roles?: Record<string, RoleMapping>;
    /** What the command that starts the task has beside the person's environment. */
    env?: NodeJS.ProcessEnv;
  } = {},
): Promise<Gated> {
  const home = temp(`${prefix}-home`);
  const factory = `${prefix}-factory`;
  await registerFactory(
    writeFactory(temp(prefix), { name: factory, repositories: [], ...spec }),
    { env: personEnv({ OFS_HOME: home }) },
  );
  if (roles !== undefined)
    await updateConfig(personEnv({ OFS_HOME: home }), (config) => {
      config.roles = roles;
    });
  const started = await cli(["run", "make a change", "--factory", factory], {
    home,
    env: { ...PERSON, ...env },
    driverFactory: fakeDrivers().factory,
  });
  expect(started.code, started.err).toBe(0);
  return {
    home,
    factory,
    taskId: taskIdFrom(started.out),
    gateId: gateIdFrom(started.out),
  };
}

export const declare = (
  home: string,
  delegates: Record<string, DelegateMapping>,
) =>
  updateConfig(personEnv({ OFS_HOME: home }), (config) => {
    config.delegates = delegates;
  });

export interface Room {
  port: number;
  origin: string;
  /** `GET` of a path, as the page's own script sends it. */
  get(path: string, headers?: Record<string, string>): Promise<Sent>;
  /** `POST` of a body to the answer route, with the headers given and no others. */
  post(body: string, headers: Record<string, string>): Promise<Sent>;
  /** An answer as the page sends it: its origin, the session's token, JSON. */
  answer(body: unknown, token?: string): Promise<Sent>;
  /** Any act as the page sends it, to the route at `path`. */
  act(path: string, body: unknown, token?: string): Promise<Sent>;
  session(): Promise<Session>;
}

export interface Sent {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

export function send(
  port: number,
  method: string,
  path: string,
  headers: Record<string, string>,
  body?: string,
): Promise<Sent> {
  return new Promise((done, reject) => {
    const req = request(
      { host: "127.0.0.1", port, path, method, headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () =>
          done({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

/** The control room over `home`, started in the environment `started` adds to a person's. */
export async function room(
  home: string,
  started: NodeJS.ProcessEnv = PERSON,
  options: Partial<AppServerOptions> = {},
): Promise<Room> {
  const read = new ReadHome({ env: personEnv({ OFS_HOME: home, ...started }) });
  const server = await startAppServer({
    home: read,
    port: 0,
    webRoot: PAGE_ROOT,
    ...options,
  });
  // The server holds the stores it read open until it closes: it closes before any home goes.
  closeBeforeRemoval(async () => {
    await server.close();
    read.close();
  });
  const { port } = server;
  const origin = `http://127.0.0.1:${port}`;
  /** No answer of the room, a refusal included, names the home's folder on this machine. */
  const pathless = async (sent: Promise<Sent>) => {
    const answer = await sent;
    expect(answer.body).not.toContain(home);
    return answer;
  };
  const get: Room["get"] = (path, headers = {}) =>
    pathless(send(port, "GET", path, headers));
  const session = async () =>
    Session.parse(JSON.parse((await get(SESSION_PATH)).body));
  const post: Room["post"] = (body, headers) =>
    pathless(send(port, "POST", ANSWER_PATH, headers, body));
  const act: Room["act"] = async (path, body, token) =>
    pathless(
      send(
        port,
        "POST",
        path,
        {
          Origin: origin,
          "Content-Type": "application/json",
          [ACT_TOKEN_HEADER]: token ?? (await session()).token ?? "",
        },
        JSON.stringify(body),
      ),
    );
  return {
    port,
    origin,
    get,
    post,
    session,
    act,
    answer: (body, token) => act(ANSWER_PATH, body, token),
  };
}

export const rights = async (r: Room, gateId: string) =>
  GateRights.parse(
    JSON.parse((await r.get(`${GATE_RIGHTS_PATH}/${gateId}`)).body),
  );

export const refusal = (sent: Sent) => Refused.parse(JSON.parse(sent.body));

/** The payloads of the answers in a task's log. */
export const answers = async (g: Gated) =>
  (await logOf(g.home, g.taskId))
    .filter((event) => event.type === "gate.answered")
    .map((event) => event.payload);
