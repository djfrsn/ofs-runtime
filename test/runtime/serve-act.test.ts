// @module-tag protection
/**
 * `ofs start --serve`: a gate answered through the control room's acting route, while the runner
 * runs beside the server. The answer is the person's, the runner takes the task on at once, and
 * the server's own process runs nothing of it. With `--read-only` the same request is refused.
 * The agent is the fake one.
 */
import { request } from "node:http";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  ACT_TOKEN_HEADER,
  ANSWER_PATH,
  Answered,
  Session,
  SESSION_PATH,
} from "../../src/app/act.js";
import { logOf } from "../review/helpers.js";
import { http } from "../ui/helpers.js";
import { fakeDrivers, parseJson } from "./helpers.js";
import { interrupt, queued, start } from "./serve-helpers.js";

const PERSON = { OFS_ACTOR: "sam" };

const Task = z.object({
  task: z.object({
    status: z.string(),
    openGates: z.array(z.object({ id: z.string() })),
  }),
});

const taskOf = async (port: number, task: string) =>
  parseJson(Task, (await http(port, `/api/task/${task}`)).body).task;

/** Waits until the task is as `is` says. */
async function until(
  port: number,
  task: string,
  is: (task: z.infer<typeof Task>["task"]) => boolean,
) {
  for (;;) {
    const now = await taskOf(port, task);
    if (is(now)) return now;
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** An answer as the page sends it. */
function answer(
  port: number,
  token: string,
  body: unknown,
): Promise<{ status: number; body: string }> {
  return new Promise((done, reject) => {
    const req = request(
      {
        host: "127.0.0.1",
        port,
        path: ANSWER_PATH,
        method: "POST",
        headers: {
          Origin: `http://127.0.0.1:${port}`,
          "Content-Type": "application/json",
          [ACT_TOKEN_HEADER]: token,
        },
      },
      (res) => {
        let text = "";
        res.on("data", (chunk: Buffer) => (text += chunk.toString("utf8")));
        res.on("end", () => done({ status: res.statusCode ?? 0, body: text }));
      },
    );
    req.on("error", reject);
    req.end(JSON.stringify(body));
  });
}

const session = async (port: number) =>
  parseJson(Session, (await http(port, SESSION_PATH)).body);

describe("ofs start --serve: answering a gate from the page", () => {
  it("records the person's answer, and the runner takes the task on", async () => {
    const { home, task } = await queued();
    const started = start(["--serve", "--port", "0"], home, {
      env: PERSON,
      driverFactory: fakeDrivers().factory,
    });
    const port = await started.port();
    const waiting = await until(port, task, (t) => t.openGates.length > 0);
    const [gate] = waiting.openGates;
    const { acts, token = "" } = await session(port);
    expect(acts).toEqual({ kind: "person", name: "sam" });

    const sent = await answer(port, token, {
      gate: gate?.id,
      choice: "approve",
      text: "Go on.",
    });
    expect(sent.status, sent.body).toBe(200);
    // A runner is alive: the page need not say that the task waits for one.
    expect(parseJson(Answered, sent.body).runnerAlive).toBe(true);
    await until(port, task, (t) => t.status === "completed");
    expect(await interrupt(started), started.err).toBe(0);

    const log = await logOf(home, task);
    expect(log.find((e) => e.type === "gate.answered")?.payload).toMatchObject({
      choice: "approve",
      text: "Go on.",
      by: "human",
      channel: "control-room",
      interactive: false,
      actor: { kind: "person", name: "sam", via: "control-room" },
    });
  });

  it("with --read-only says so when it starts, and refuses the answer", async () => {
    const { home, task } = await queued();
    const started = start(["--serve", "--port", "0", "--read-only"], home, {
      env: PERSON,
      driverFactory: fakeDrivers().factory,
    });
    const port = await started.port();
    expect(started.out).toMatch(/control room: \S+ \(read-only\)\n/);
    const waiting = await until(port, task, (t) => t.openGates.length > 0);
    expect((await session(port)).acts.kind).toBe("none");
    const sent = await answer(port, "", {
      gate: waiting.openGates[0]?.id,
      choice: "approve",
    });
    expect(sent.status).toBe(403);
    expect(sent.body).toContain("--read-only");
    expect((await taskOf(port, task)).status).toBe("waiting_gate");
    expect(await interrupt(started), started.err).toBe(0);
  });
});
