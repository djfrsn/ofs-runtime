import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, vi } from "vitest";
import type {
  Edge,
  EffectiveFactory,
  EffectiveWorker,
  Gate,
  JsonObject,
  LeafStage,
  Scope,
  Stage,
} from "../../src/model/types.js";
import { isSimulatedCrash } from "../../src/exec/errors.js";
import type { OfsEvent } from "../../src/exec/events.js";
import type { Executor, RunOutcome } from "../../src/exec/executor.js";
import { answerGate, type GateAnswerInput } from "../../src/exec/gates.js";
import { Store } from "../../src/exec/store.js";

/**
 * The prompt of each completed turn, by the event's place in `events`, without the path of the
 * task's scratch folder: two runs of one scenario work in different homes, so their prompts differ
 * in that path, and with it in digest and size.
 */
export function promptsWithoutScratch(
  events: readonly OfsEvent[],
  store: Store,
): (string | undefined)[] {
  return events.map((e) =>
    e.type === "turn.completed"
      ? store
          .readText(e.payload.prompt)
          .replace(/scratch folder, `[^`]+`/, "scratch folder")
      : undefined,
  );
}

/** The temp `OFS_HOME` of the running test. */
interface TempHome {
  readonly home: string;
}

/**
 * Points `OFS_HOME` at a fresh temp directory for each test and removes it afterwards. Every store
 * the test opened is closed first, also one a failed assertion left open: Windows cannot delete
 * a state database that is still open.
 */
export function useTempHome(): TempHome {
  const state = { home: "" };
  let previous: string | undefined;
  const opened: Store[] = [];
  beforeEach(() => {
    previous = process.env["OFS_HOME"];
    state.home = mkdtempSync(join(tmpdir(), "ofs-exec-"));
    process.env["OFS_HOME"] = state.home;
    const open = Store.open.bind(Store);
    const openReadOnly = Store.openReadOnly.bind(Store);
    vi.spyOn(Store, "open").mockImplementation((...args) => {
      const store = open(...args);
      opened.push(store);
      return store;
    });
    vi.spyOn(Store, "openReadOnly").mockImplementation((...args) => {
      const store = openReadOnly(...args);
      opened.push(store);
      return store;
    });
  });
  afterEach(() => {
    vi.mocked(Store.open).mockRestore();
    vi.mocked(Store.openReadOnly).mockRestore();
    for (const store of opened.splice(0)) store.close();
    if (previous === undefined) delete process.env["OFS_HOME"];
    else process.env["OFS_HOME"] = previous;
    rmSync(state.home, { recursive: true, force: true });
  });
  return state;
}

// ---------------------------------------------------------------------------
// A compact way to write EffectiveFactory objects in tests
// ---------------------------------------------------------------------------

/** One entry of an edge list: its target, the `when` sentence, and `x-ofs` settings. */
export interface EdgeEntry {
  to: string;
  when?: string;
  x?: JsonObject;
}

/** An edge: a target alone, or a list whose entries may carry a sentence and `x-ofs` settings. */
type EdgeSpec = string | EdgeEntry[];

interface GateSpec {
  when?: string;
  prompt: string;
  outputs: string;
  x?: JsonObject;
}

export interface StageSpec {
  worker: string;
  prompt?: string;
  description?: string;
  inputs?: string;
  outputs?: string;
  to: EdgeSpec;
  gates?: Record<string, GateSpec>;
  /** `x-ofs` settings. */
  x?: JsonObject;
  /** A nested scope (driven by `worker`). */
  scope?: { start: EdgeSpec; stages: Record<string, StageSpec> };
}

export interface FactorySpec {
  name: string;
  root: string;
  workers: Record<string, { role?: string; prompt?: string }>;
  blueprint: {
    worker: string;
    start: EdgeSpec;
    stages: Record<string, StageSpec>;
  };
  /** `x-ofs` of factory.yaml. */
  x?: JsonObject;
  /** `x-ofs` of the blueprint object (`finally`). */
  blueprintX?: JsonObject;
}

function edges(spec: EdgeSpec): Edge[] {
  if (!Array.isArray(spec)) return [{ to: spec, ext: {} }];
  return spec.map((e) => {
    const edge: Edge = { to: e.to, ext: e.x ? { "x-ofs": e.x } : {} };
    if (e.when !== undefined) edge.when = e.when;
    return edge;
  });
}

function gates(spec: Record<string, GateSpec> | undefined): Gate[] {
  return Object.entries(spec ?? {}).map(([name, g]) => {
    const gate: Gate = {
      name,
      prompt: g.prompt,
      outputs: g.outputs,
      ext: g.x ? { "x-ofs": g.x } : {},
    };
    if (g.when !== undefined) gate.when = g.when;
    return gate;
  });
}

function scope(
  name: string,
  worker: string,
  start: EdgeSpec,
  specs: Record<string, StageSpec>,
): Scope {
  const stages: Record<string, Stage> = {};
  for (const [stageName, s] of Object.entries(specs)) {
    const base: Omit<LeafStage, "kind" | "prompt"> = {
      name: stageName,
      worker: s.worker,
      gates: gates(s.gates),
      to: edges(s.to),
      ext: s.x ? { "x-ofs": s.x } : {},
    };
    if (s.description !== undefined) base.description = s.description;
    if (s.inputs !== undefined) base.inputs = s.inputs;
    if (s.outputs !== undefined) base.outputs = s.outputs;
    stages[stageName] = s.scope
      ? {
          ...base,
          kind: "scope",
          scope: scope(stageName, s.worker, s.scope.start, s.scope.stages),
        }
      : {
          ...base,
          kind: "leaf",
          prompt: s.prompt ?? `Do the ${stageName} work.`,
        };
  }
  return { name, worker, start: edges(start), stages };
}

export function makeFactory(spec: FactorySpec): EffectiveFactory {
  const workers: Record<string, EffectiveWorker> = {};
  for (const [id, w] of Object.entries(spec.workers)) {
    workers[id] = {
      id,
      local: true,
      role: w.role ?? "custom",
      prompt: w.prompt ?? `SYSTEM PROMPT OF ${id.toUpperCase()}`,
      harness: { type: "fake", model: "fake-model-1" },
      secrets: [],
      mcpServers: {},
      requiredRepos: [],
      hooks: [],
      ext: {},
    };
  }
  const foreman =
    Object.entries(spec.workers).find(([, w]) => w.role === "foreman")?.[0] ??
    spec.blueprint.worker;
  return {
    root: spec.root,
    name: spec.name,
    repositories: [],
    codeForges: [],
    workers,
    foreman,
    blueprint: {
      root: scope(
        "root",
        spec.blueprint.worker,
        spec.blueprint.start,
        spec.blueprint.stages,
      ),
      ext: spec.blueprintX ? { "x-ofs": spec.blueprintX } : {},
    },
    ext: spec.x ? { "x-ofs": spec.x } : {},
    loaded: {
      root: spec.root,
      factory: { file: "factory.yaml", data: { name: spec.name } },
      workers: {},
      automations: {},
      runners: {},
      webhooks: {},
      scorers: {},
      benchmarks: {},
      skillFiles: [],
    },
    components: [],
  };
}

// ---------------------------------------------------------------------------
// Driving a task to the end
// ---------------------------------------------------------------------------

export interface ScriptedAnswer {
  gate: string;
  choice?: string;
  text?: string;
  by?: string;
  /** Answer as this delegate (`by` becomes `delegate`, docs/cli.md); without it, as `by` says. */
  delegate?: string;
  /** A whole list of criteria given with the answer (`ofs answer --criteria`). */
  criteria?: string[];
  /** How far the task runs from this answer on (`ofs answer --to`). */
  to?: string;
}

/**
 * Runs a task, answering each gate that opens with the next scripted answer (which must be for
 * that gate). `onCrash` returns a fresh executor after a simulated crash.
 */
export async function drive(
  executor: Executor,
  taskId: string,
  answers: ScriptedAnswer[],
  onCrash?: () => Executor,
): Promise<{ outcome: RunOutcome; executor: Executor }> {
  const queue = [...answers];
  let current = executor;
  for (let guard = 0; guard < 500; guard += 1) {
    let outcome: RunOutcome;
    try {
      outcome = await current.run(taskId);
    } catch (error) {
      if (onCrash && isSimulatedCrash(error)) {
        current = onCrash();
        continue;
      }
      throw error;
    }
    if (outcome.status !== "waiting_gate")
      return { outcome, executor: current };
    const gate = outcome.openGates[0];
    const next = queue.shift();
    if (!gate || !next)
      throw new Error(`no scripted answer for open gate ${gate?.gate ?? "?"}`);
    if (next.gate !== gate.gate)
      throw new Error(
        `expected gate ${next.gate} to be open, found ${gate.gate}`,
      );
    const input: GateAnswerInput = {
      channel: "cli",
    };
    if (next.choice !== undefined) input.choice = next.choice;
    if (next.text !== undefined) input.text = next.text;
    if (next.to !== undefined) input.to = next.to;
    if (next.criteria !== undefined)
      input.criteria = next.criteria.map((text, i) => ({
        id: `AC${i + 1}`,
        text,
      }));
    if (next.delegate !== undefined) {
      input.delegate = next.delegate;
      input.rule = { factory: "any", gate: next.gate };
    }
    answerGate(
      current.store,
      gate.id,
      input,
      next.delegate === undefined ? (next.by ?? "reviewer") : "delegate",
    );
  }
  throw new Error("task did not settle");
}
