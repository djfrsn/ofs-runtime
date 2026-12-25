/**
 * A ticket that was here before (docs/cli.md, `ofs run --ticket`): the answer to a start names the
 * completed task of the same ticket, when it ended and where its work went. Nothing is refused.
 * The MCP tool and the page's start go through the same function and carry the same.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { git } from "../helpers/delivery.js";
import { START_PATH, Started } from "../../src/app/act.js";
import { room } from "../app/act-helpers.js";
import { connect } from "../mcp/helpers.js";
import * as sync from "./deliver-sync-setup.js";
import {
  cli,
  gateIdFrom,
  parseJson,
  taskIdFrom,
  useTemp,
  type CliRun,
} from "./helpers.js";
import { KEY, scratchHome, startKeyed } from "./ticket-helpers.js";

const temp = useTemp();

const Result = z.looseObject({
  task: z.looseObject({ id: z.string(), status: z.string() }),
  earlier: z
    .object({
      task: z.string(),
      completedAt: z.string(),
      pullRequest: z.object({ number: z.number(), url: z.string() }).optional(),
      commit: z.string().optional(),
      text: z.string(),
    })
    .optional(),
});

/** Said on standard error, so standard output still begins with the new task. */
const earlierLines = (run: CliRun) => {
  expect(run.out).not.toContain("was here before");
  return run.err.split("\n").filter((line) => line.includes("was here before"));
};

/** A task of `KEY` that ran to its end in the factory that delivers. */
async function completed(files: (visit: number) => Record<string, string>) {
  const s = await sync.setup(temp, { files });
  const start = async (...args: string[]) => {
    const run = await cli(["run", "Again.", "--detach", ...args], s.opts);
    expect(run.code, run.out + run.err).toBe(0);
    return run;
  };
  const first = await cli(["run", "Add it.", "--ticket", KEY], s.opts);
  expect(first.code, first.out + first.err).toBe(0);
  expect(earlierLines(first)).toEqual([]);
  const id = taskIdFrom(first.out);
  const at = sync
    .logOf(s, id)
    .findLast((event) => event.type === "task.completed")?.time;
  return { s, start, id, at };
}

describe("ofs run --ticket for a ticket that was here before", () => {
  it("creates the task and names the completed one, its time and its pull request", async () => {
    const { start, id, at } = await completed(sync.FEATURE);
    const url = "https://github.com/example/demo-app/pull/9";
    const text = `ticket ${KEY} was here before: task ${id} completed at ${at} (pull request #9 ${url})`;
    const again = await start("--ticket", KEY);
    expect(earlierLines(again)).toEqual([text]);
    expect(again.out).toContain("queued ");

    const asJson = parseJson(
      Result,
      (await start("--ticket", KEY, "--json")).out,
    );
    expect(asJson.task.status).toBe("queued");
    expect(asJson.earlier).toEqual({
      task: id,
      completedAt: at,
      pullRequest: { number: 9, url },
      text,
    });

    // Without the ticket, and with another one, the answer is as it was.
    for (const args of [[], ["--ticket", "X-other"]]) {
      expect(earlierLines(await start(...args))).toEqual([]);
      const other = parseJson(Result, (await start(...args, "--json")).out);
      expect(other).not.toHaveProperty("earlier");
    }
  });

  it("names the commit of a task that had nothing to deliver", async () => {
    const { s, start, id } = await completed(() => ({}));
    const main = git(s.remote, "rev-parse", "main");
    const again = parseJson(
      Result,
      (await start("--ticket", KEY, "--json")).out,
    );
    expect(again.earlier).toMatchObject({ task: id, commit: main });
    expect(again.earlier?.text).toContain(`(commit ${main.slice(0, 12)})`);
  });

  it("says nothing of a task that has not completed, and then says it to an agent and to the page too", async () => {
    const s = await scratchHome(temp, "open");
    // Waits at its gate.
    const id = await startKeyed(s, "the slice", KEY);
    const start = ["run", "the slice", "--factory", s.factory];
    const again = await s.run([...start, "--ticket", KEY, "--detach"]);
    expect(again.code, again.err).toBe(0);
    expect(earlierLines(again)).toEqual([]);

    const gate = gateIdFrom((await s.run(["show", id])).out);
    const answered = await s.run(["answer", gate, "approve"]);
    expect(answered.code, answered.out + answered.err).toBe(0);
    const says = `ticket ${KEY} was here before: task ${id} completed at `;

    const body = { factory: s.factory, request: "the slice", ticket: KEY };
    const mcp = await connect({ home: s.home, spawnPid: process.pid });
    try {
      expect(
        (await mcp.call("start_task", { ...body, name: "Slice" })).json,
      ).toMatchObject({
        earlier: { task: id, text: expect.stringContaining(says) },
      });
    } finally {
      await mcp.close();
    }
    const sent = await (await room(s.home)).act(START_PATH, body);
    expect(sent.status, sent.body).toBe(200);
    expect(parseJson(Started, sent.body).earlier).toContain(says);
  });
});
