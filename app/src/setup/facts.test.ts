/** What the last step's checks say of a machine, from what the server gave. */
import { expect, test } from "vitest";
import { checksLine, checksOf } from "./facts.ts";
import type { Factory, Machine } from "./reads.ts";

const agent = (
  type: string,
  program: boolean,
  setUp: boolean,
  chosen: boolean,
) => ({
  type,
  program,
  setUp,
  chosen,
});

const machine = (agents: Machine["agents"], usable: boolean): Machine => ({
  config: "ok",
  runtime: { version: "0.0.0", home: "OFS_HOME" },
  runner: { alive: true, pid: 7 },
  harness: {
    type: "claude-code",
    source: "detected",
    by: "CLAUDECODE",
    usable,
  },
  agents,
  roles: [],
  factories: [],
});

const FACTORY: Factory = {
  factory: { id: "shop-1", name: "shop" },
  diagnostics: [],
  readiness: {
    canRun: true,
    unmappedRoles: [],
    missingAdapters: [],
    missingCheckouts: [],
    other: [],
  },
};

const labels = (m: Machine) =>
  checksOf(m, FACTORY).map(({ state, label }) => `${state}: ${label}`);

test("a machine with one agent set up passes every check", () => {
  const checks = checksOf(
    machine(
      [
        agent("claude-code", true, true, true),
        agent("codex", false, false, false),
      ],
      true,
    ),
    FACTORY,
  );
  expect(checks.every(({ state }) => state === "ok")).toBe(true);
  expect(checksLine(checks)).toBe("6 checks · all pass");
  expect(checks.at(-1)).toEqual({
    state: "ok",
    label: "State home",
    detail: "$OFS_HOME",
  });
});

test("a machine where no agent is installed says so, and ticks nothing about agents", () => {
  const said = labels(
    machine(
      [
        agent("claude-code", false, false, true),
        agent("codex", false, false, false),
      ],
      false,
    ),
  );
  expect(said).toContain("warn: Agent claude-code cannot be used");
  expect(said).toContain("warn: No agent is set up");
  expect(said).not.toContain("ok: Agents set up");
});

test("an agent that is set up but not the chosen one is enough for the tick", () => {
  expect(
    labels(
      machine(
        [
          agent("claude-code", true, false, false),
          agent("codex", true, true, false),
        ],
        true,
      ),
    ),
  ).toContain("ok: Agents set up");
});
