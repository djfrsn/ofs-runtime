// @module-tag protection
/**
 * Who a person is after a deploy of this repository's own factory (docs/deploying.md): the process that
 * keeps the runner and the control room was started with a task's marker, as a command of that task has it,
 * and what a person answers on the page of the release it put to work is still the person's. The processes
 * are real (`deploy-kit.ts`).
 */
import { join } from "node:path";
import { expect, it } from "vitest";
import {
  ACT_TOKEN_HEADER,
  ANSWER_PATH,
  Session,
  SESSION_PATH,
} from "../../src/app/act.js";
import { isUnattended } from "../../src/exec/attended.js";
import { Store } from "../../src/exec/store.js";
import { send } from "../app/act-helpers.js";
import { machine } from "./deploy-kit.js";
import { parseJson } from "./helpers.js";

type Machine = Awaited<ReturnType<typeof machine>>;

/** Whether nobody attends the task, read from its log. */
function unattended(at: Machine, id: string): boolean {
  const store = Store.open(
    { name: "ofs-runtime", root: join(at.checkout, "factory") },
    { env: { OFS_HOME: at.home } },
  );
  try {
    return isUnattended(store, id);
  } finally {
    store.close();
  }
}

/** Answers a gate as the page sends it. */
async function answerOnPage(at: Machine, gate: string, choice: string) {
  const close = { Connection: "close" };
  const session = await send(at.port, "GET", SESSION_PATH, close);
  const { token } = parseJson(Session, session.body);
  const headers = {
    ...close,
    Origin: `http://127.0.0.1:${at.port}`,
    "Content-Type": "application/json",
    [ACT_TOKEN_HEADER]: token ?? "",
  };
  const body = JSON.stringify({ gate, choice });
  return send(at.port, "POST", ANSWER_PATH, headers, body);
}

// `keep.mjs` reads the processes of the machine with `ps` (docs/deploying.md).
it.skipIf(process.platform === "win32")(
  "AC1: an answer on the page of a deployed release is the person's, and the task is attended",
  async () => {
    const at = await machine({ OFS_TASK_ID: "t-deploys", OFS_ACTOR: "sam" });
    const keep = at.keep("v0.1.0");
    await keep.up();
    const repository = `gigabrain-os/ofs-runtime=${at.checkout}`;
    at.ok("register", join(at.checkout, "factory"), "--checkout", repository);
    at.release("v0.2.0");
    expect(await at.has(await at.deploy("v0.2.0")), keep.out()).toBe(
      "completed",
    );
    expect(at.runs()).toBe("v0.2.0");
    // The marker, and nothing else of the environment.
    expect(at.withheld("start")).toEqual(["OFS_TASK_ID"]);
    expect(at.withheld("control-room")).toEqual(["OFS_TASK_ID"]);

    // The next one asks a person, and an automation started it: nobody attends it yet.
    at.release("v0.3.0", { data: true });
    const asks = await at.deploy("v0.3.0");
    await at.has(asks, "waiting_gate");
    expect(unattended(at, asks)).toBe(true);
    const sent = await answerOnPage(at, at.gate(asks), "no");
    expect(sent.status, sent.body).toBe(200);
    const answered = at.log(asks).find(({ type }) => type === "gate.answered");
    expect(answered?.["payload"]).toMatchObject({ by: "human" });
    expect(answered?.["payload"]).toHaveProperty("actor", {
      kind: "person",
      name: "sam",
      via: "control-room",
    });
    expect(unattended(at, asks)).toBe(false);
  },
  180_000,
);
