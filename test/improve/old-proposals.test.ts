// @module-tag data
/**
 * The proposals of an earlier version, kept as records beside a branch or a patch
 * (docs/improve.md, "Older proposals"): they are listed, shown and dismissed as before, and what
 * was merged or dismissed is not counted again. And who may run `ofs improve`.
 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HumanOnlyError, improveFactory } from "../../src/runtime/human.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import {
  cli,
  fakeDrivers,
  gitIn,
  personEnv,
  useTemp,
} from "../runtime/helpers.js";
import {
  NAME,
  setupIn,
  writeE2EFactory,
  writeOldProposal,
  type Setup,
} from "./propose-helpers.js";

const temp = useTemp("file");

async function proposed(options: Parameters<typeof setupIn>[1] = {}) {
  const s = await setupIn(temp, options);
  return { ...s, record: await writeOldProposal(s) };
}

const ofs = (
  s: Pick<Setup, "home">,
  args: string[],
  options: { env?: NodeJS.ProcessEnv; interactive?: boolean } = {},
) => cli(["improve", ...args, "--factory", NAME], { home: s.home, ...options });

async function report(s: Setup) {
  const r = await ofs(s, ["--report", "--json"]);
  expect(r.code, r.err).toBe(0);
  return JSON.parse(r.out);
}

describe.concurrent("an older proposal (AC10)", () => {
  it("is still listed and can be read", async () => {
    const p = await proposed();
    const { id } = p.record;
    const list = await ofs(p, ["list"]);
    expect(list.out).toMatch(new RegExp(`^${id}  open `));
    expect(list.out).toContain(`(branch ofs/improve-${id})`);
    const shown = await ofs(p, ["show", id]);
    expect(shown.code, shown.err).toBe(0);
    expect(shown.out).toContain(
      "Tell the implementer to write change.txt before finishing.",
    );
    expect(shown.out).toContain(`ofs improve compare ${id}`);
    const second = await ofs(p, ["--pattern", p.record.pattern.id]);
    expect(second.err).toContain(`ofs improve show ${id} says where it stands`);
    expect(shown.out).toContain(`ofs improve dismiss ${id}`);
    const json = await ofs(p, ["show", id, "--json"]);
    expect(JSON.parse(json.out)).toMatchObject({ id, current: "open" });
    const unknown = await ofs(p, ["show", "p-00000000-9"]);
    expect(unknown.code).toBe(2);
  });

  it("is not counted again once it is merged", async () => {
    const p = await proposed();
    const { id, pattern, git } = p.record;
    const before = await report(p);
    expect(before.excluded.used).toBe(0);
    expect(before.openProposals[pattern.id]).toEqual([id]);
    gitIn(p.repo ?? "", "merge", "-q", "--ff-only", git?.branch ?? "");
    expect((await ofs(p, ["list"])).out).toContain(`${id}  merged `);
    const after = await report(p);
    expect(after.excluded.used).toBe(3);
    expect(after.openProposals[pattern.id]).toBeUndefined();
    expect((await ofs(p, ["dismiss", id])).err).toContain(
      `proposal ${id} is merged, not open`,
    );
  });

  it("is not counted again once it is dismissed", async () => {
    const p = await proposed({ git: false });
    const { id } = p.record;
    const done = await ofs(p, ["dismiss", id, "--reason", "not now"]);
    expect(done.code, done.err).toBe(0);
    expect(done.out).toContain(
      `dismissed proposal ${id}; its 3 signals are not counted again`,
    );
    expect((await ofs(p, ["show", id])).out).toContain("dismissed: not now");
    expect((await report(p)).excluded.used).toBe(3);
    // Dismissing twice, or an unknown id, is a usage error.
    for (const again of [id, "p-00000000-9", "nonsense"])
      expect((await ofs(p, ["dismiss", again])).code, again).toBe(2);
  });
});

describe.concurrent("who may run ofs improve", () => {
  it("is a person at a terminal; the report, the list and one proposal are anybody's", async () => {
    const p = await proposed();
    const { id, pattern } = p.record;
    for (const env of [
      { OFS_AGENT_SESSION: "1" },
      { CLAUDECODE: "1" },
      { CODEX_THREAD_ID: "x" },
    ]) {
      const [name = ""] = Object.keys(env);
      const refused = await ofs(p, ["--pattern", pattern.id], { env });
      expect(refused.code, name).toBe(2);
      expect(refused.err).toContain("refusing to propose a factory change");
      expect(refused.err).toContain(`(${name} is set)`);
      const dismiss = await ofs(p, ["dismiss", id], { env });
      expect(dismiss.code, name).toBe(2);
      expect(dismiss.err).toContain("refusing to dismiss a factory proposal");
      for (const read of [["--report"], ["list"], ["show", id]])
        expect((await ofs(p, read, { env })).code, name).toBe(0);
    }
    const scripted = await ofs(p, ["dismiss", id], { interactive: false });
    expect(scripted.code).toBe(2);
    expect(scripted.err).toContain(
      "standard input is not an interactive terminal (in a script of your own, set OFS_HUMAN_NON_INTERACTIVE=1)",
    );
    const own = await ofs(p, ["dismiss", id], {
      interactive: false,
      env: { OFS_HUMAN_NON_INTERACTIVE: "1" },
    });
    expect(own.code, own.err).toBe(0);
    // The API refuses too, not only the CLI.
    const runtime = openRuntime({
      env: personEnv({ OFS_HOME: p.home, OFS_AGENT_SESSION: "1" }),
      driverFactory: fakeDrivers([]).factory,
    });
    try {
      expect(() => improveFactory(runtime, { factory: NAME })).toThrow(
        HumanOnlyError,
      );
    } finally {
      await runtime.close();
    }
  });

  it("creates nothing with the report and the list of a factory that never ran", async () => {
    const home = temp("home");
    const repo = temp("repo");
    gitIn(repo, "init", "-q", "-b", "main");
    const factory = writeE2EFactory(join(repo, "factory"));
    expect((await cli(["register", factory], { home })).code).toBe(0);
    const before = readdirSync(home).toSorted();
    const r = await ofs({ home }, ["--report"]);
    expect(r.code, r.err).toBe(0);
    expect(r.out).toContain("signals: 0 counted");
    expect((await ofs({ home }, ["list"])).out).toBe(
      `no proposals for ${NAME}\n`,
    );
    expect(readdirSync(home).toSorted()).toEqual(before);
    expect(existsSync(join(home, "factories"))).toBe(false);
  });
});
