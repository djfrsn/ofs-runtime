/**
 * Running an automation now from the control room (docs/ui.md, "Acting from the page"):
 * `POST /api/act/automation/run` keeps what `ofs triggers run` would, as whoever started the
 * server, and runs nothing of it.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Refused } from "../../src/app/act.js";
import {
  AUTOMATION_RUN_PATH,
  AutomationAsked,
} from "../../src/app/act-automation.js";
import { Store } from "../../src/exec/store.js";
import { registerFactory } from "../../src/registry/registry.js";
import { personEnv, useTemp, writeFactory } from "../runtime/helpers.js";
import { room } from "./act-helpers.js";

const temp = useTemp();
const NAME = "asked-factory";

async function home() {
  const dir = temp("asked-home");
  const files = writeFactory(temp("asked"), { name: NAME, repositories: [] });
  const folder = join(files, "automations", "tidy");
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, "automation.md"),
    "---\nenabled: false\ntriggers:\n  - provider: github\n    event: push\n---\nTidy the shelves.\n",
  );
  await registerFactory(files, { env: personEnv({ OFS_HOME: dir }) });
  const asks = () => {
    const store = Store.open(
      { name: NAME, root: files },
      { env: { OFS_HOME: dir } },
    );
    try {
      return store.automations.asks();
    } finally {
      store.close();
    }
  };
  return { home: dir, asks };
}

describe("running an automation from the page", () => {
  it("keeps the request as the person who asked, says no runner is on, and keeps one for two (AC5, AC6)", async () => {
    const h = await home();
    const r = await room(h.home);
    const body = { factory: NAME, automation: "tidy" };
    const sent = await r.act(AUTOMATION_RUN_PATH, body);
    expect(sent.status, sent.body).toBe(200);
    expect(AutomationAsked.parse(JSON.parse(sent.body))).toMatchObject({
      does: "task",
      kept: true,
      runnerAlive: false,
    });
    expect(h.asks()).toEqual([
      expect.objectContaining({
        automation: "tidy",
        actor: { kind: "person", name: "sam", via: "control-room" },
      }),
    ]);
    const again = await r.act(AUTOMATION_RUN_PATH, body);
    expect(AutomationAsked.parse(JSON.parse(again.body)).kept).toBe(false);
    expect(h.asks()).toHaveLength(1);
  });

  it("refuses an automation the factory does not have with the command, and a factory that is none", async () => {
    const h = await home();
    const r = await room(h.home);
    const none = await r.act(AUTOMATION_RUN_PATH, {
      factory: NAME,
      automation: "nope",
    });
    expect(none.status).toBe(422);
    const refused = Refused.parse(JSON.parse(none.body));
    expect(refused.error).toContain("nope is no automation of asked-factory");
    expect(refused.command).toBe(
      "ofs triggers run nope --factory asked-factory",
    );
    const elsewhere = await r.act(AUTOMATION_RUN_PATH, {
      factory: "nowhere",
      automation: "tidy",
    });
    expect(elsewhere.status).toBe(404);
    expect(h.asks()).toEqual([]);
  });
});
