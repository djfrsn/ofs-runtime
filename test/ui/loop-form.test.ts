/** What the form of a new loop can offer (`src/ui/server/api/loop-form.ts`). */
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { readConfig, updateConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import type { LoopFormResponse } from "../../src/ui/server/api/loop-form-types.js";
import {
  closeBeforeRemoval,
  personEnv,
  present,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";
import { http, json, PAGE_ROOT, startUiServer } from "./helpers.js";

const temp = useTemp();
const SCORER = `---
name: Quality
stages: [implement]
labels:
  - { value: good, score: 1 }
  - { value: bad, score: 0 }
passingScore: 0.5
samplingRate: 100
model: judge
---
Judge it.
`;

async function served(example?: string) {
  const dir = writeFactory(temp("factory"), {
    name: "loop-factory",
    repositories: [],
  });
  if (example !== undefined)
    cpSync(join(process.cwd(), "examples", example), dir, { recursive: true });
  mkdirSync(join(dir, "scorers", "quality"), { recursive: true });
  writeFileSync(join(dir, "scorers", "quality", "scorer.md"), SCORER);
  const env = personEnv({ OFS_HOME: temp("home") });
  await registerFactory(dir, { env });
  const home = new ReadHome({ env });
  const server = await startUiServer({
    home,
    port: 0,
    webRoot: PAGE_ROOT,
    now: () => Date.parse("2026-03-04T10:00:00Z"),
    offsetMinutes: () => 330,
  });
  closeBeforeRemoval(async () => {
    await server.close();
    home.close();
  });
  const { id } = present(readConfig(env).factories[0], "the factory");
  const path = `/api/factory/${id}/loop-form`;
  const read = () => json<LoopFormResponse>(server.port, path);
  return { dir, env, read, port: server.port };
}

it("gives the machine's zone, the stages and the scorers", async () => {
  const { read, port } = await served();
  const answer = await read();
  expect(answer).toEqual({
    now: "2026-03-04T10:00:00.000Z",
    zone: { name: expect.any(String), offsetMinutes: 330 },
    stages: [
      { name: "implement", starts: true },
      { name: "report", starts: true },
    ],
    scorers: [{ name: "quality", stages: ["implement"] }],
  });
  expect(answer.zone.name).not.toBe("");
  expect((await http(port, "/api/factory/none/loop-form")).status).toBe(404);
});

it("names the stage that proposes, which no other task may start at", async () => {
  const answer = await (await served("propose-factory")).read();
  expect(answer.problem).toBeUndefined();
  expect(answer.proposing).toBe("propose");
  expect(answer.stages).toEqual([
    { name: "implement", starts: true },
    { name: "propose", starts: false },
  ]);
});

it("says why no file is written: the files do not validate, or are read from a branch", async () => {
  const { dir, env, read } = await served();
  mkdirSync(join(dir, "automations", "broken"), { recursive: true });
  const broken = join(dir, "automations", "broken", "automation.md");
  writeFileSync(broken, "no frontmatter");
  expect(await read()).toMatchObject({
    stages: [],
    problem: expect.stringContaining("do not validate"),
  });
  updateConfig(env, (config) => {
    for (const entry of config.factories) entry.source = { branch: "main" };
  });
  expect((await read()).problem).toContain("read from the branch main");
});
