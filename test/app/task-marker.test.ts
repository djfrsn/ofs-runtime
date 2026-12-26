// @module-tag protection
/**
 * What the marker of a task (`OFS_TASK_ID`) says of an answer: a command of a task answers as the task and
 * makes nothing attended, and an agent's session is no person, with that marker and without it.
 */
import { expect, it } from "vitest";
import { isUnattended } from "../../src/exec/attended.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { cli, personEnv } from "../runtime/helpers.js";
import {
  answers,
  atShipGate,
  type Gated,
  PERSON,
  rights,
  room,
} from "./act-helpers.js";

const MARKER = { OFS_TASK_ID: "t-other" };

/** A task at its gate that a command of another task started: nobody attends it. */
const followUp = (prefix: string) => atShipGate(prefix, { env: MARKER });

async function unattended(g: Gated): Promise<boolean> {
  const runtime = openRuntime({ env: personEnv({ OFS_HOME: g.home }) });
  try {
    return isUnattended(runtime.store(runtime.factory(g.factory)), g.taskId);
  } finally {
    await runtime.close();
  }
}

it("AC3: an answer by a command of a task does not count as a person's", async () => {
  const g = await followUp("command");
  const args = ["answer", g.gateId, "approve", "--no-run"];
  const env = { ...PERSON, ...MARKER };
  const ran = await cli(args, { home: g.home, env });
  expect(ran.code, ran.err).toBe(0);
  expect(await answers(g)).toMatchObject([{ actor: { ofTask: true } }]);
  expect(await unattended(g)).toBe(true);
});

it("AC4: an agent's session is no person with the marker of its task cleared, on the command line and on a page it starts", async () => {
  const g = await followUp("agent");
  for (const session of [{ OFS_AGENT_SESSION: "1" }, { CLAUDECODE: "1" }])
    for (const marker of [MARKER, {}]) {
      const env = { ...session, ...marker, OFS_ACTOR: "" };
      const args = ["answer", g.gateId, "approve", "--no-run"];
      const ran = await cli(args, { home: g.home, env });
      expect(ran.code, ran.out).toBe(2);
      const r = await room(g.home, env);
      expect(await rights(r, g.gateId)).toMatchObject({ may: false });
      const sent = await r.answer({ gate: g.gateId, choice: "approve" });
      expect(sent.status, sent.body).toBe(403);
    }
  expect(await answers(g)).toEqual([]);
  expect(await unattended(g)).toBe(true);
});
