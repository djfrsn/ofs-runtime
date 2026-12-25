/**
 * Post-expansion checks (§5.2–5.8) on an `EffectiveFactory`. Kept separate from the
 * pre-resolve file checks so the resolver can run them on expanded graphs.
 */
import type {
  Diagnostic,
  Edge,
  EffectiveFactory,
  Scope,
  Stage,
} from "../model/types.js";
import { checkAutonomySettings } from "../autonomy/check.js";
import { diag } from "../load/codes.js";
import { isString, pointer } from "../load/json.js";
import { checkTurnSettings } from "../load/turn-settings.js";
import { pollOf } from "../load/rules/automations.js";
import { allowed, landedProblems, watchOf } from "../load/rules/watch.js";
import { checkStageChecks, checkVisitLimits } from "../load/xofs.js";
import { checkCheckpoints } from "../load/xofs-checkpoints.js";
import { checkDelivery } from "../load/xofs-deliver.js";
import { checkEdgeConditions } from "../load/xofs-edge.js";
import { checkGates } from "../load/xofs-edge-gate.js";
import { checkFinallyEnvStages } from "../load/xofs-finally.js";
import { checkRunEnvStages } from "../load/xofs-run.js";
import { checkProofSettings } from "../proof/validate.js";
import {
  checkOwnStages,
  checkProposalSettings,
  checkReadOnlyEffect,
} from "../load/xofs-read-only.js";

const RESERVED = new Set(["start", "end", "foreman"]);

interface ScopeInfo {
  scope: Scope;
  /** Pointer of the object holding `start`/`stages` (`/blueprint` or the scope stage). */
  pointer: string;
  depth: number;
}

interface StageInfo {
  stage: Stage;
  pointer: string;
  owner: ScopeInfo;
}

/** A scope stage: the worker of the scope that holds it contains the worker that drives it. */
interface ContainmentEdge {
  from: string;
  to: string;
  pointer: string;
}

function collect(
  scope: Scope,
  at: string,
  depth: number,
  scopes: ScopeInfo[],
  stages: StageInfo[],
): void {
  const info: ScopeInfo = { scope, pointer: at, depth };
  scopes.push(info);
  for (const stage of Object.values(scope.stages)) {
    const stageAt = pointer(at, "stages", stage.name);
    stages.push({ stage, pointer: stageAt, owner: info });
    if (stage.kind === "scope")
      collect(stage.scope, stageAt, depth + 1, scopes, stages);
  }
}

/** Pointer of edge `index` of a `to` list: scalar edges have no `when`, list entries always do. */
function edgePointer(base: string, edge: Edge, index: number): string {
  return edge.when === undefined ? base : pointer(base, index, "stage");
}

function checkWorkers(effective: EffectiveFactory): Diagnostic[] {
  const ids = Object.keys(effective.workers);
  if (ids.length === 0)
    return [
      diag(
        "workers/none",
        "the factory has no worker; add workers/<name>/worker.md",
      ),
    ];
  const foremen = Object.values(effective.workers).filter(
    (w) => w.role === "foreman",
  );
  const [foreman, ...others] = foremen;
  if (foreman === undefined) {
    return [
      diag(
        "workers/no-foreman",
        "exactly one worker must declare `workerRole: foreman`; none does",
      ),
    ];
  }
  return others.map((w) =>
    diag(
      "workers/multiple-foremen",
      `exactly one worker may be the foreman; ${foreman.id} already is`,
      w.local
        ? { file: `workers/${w.id}/worker.md`, pointer: "/workerRole" }
        : {},
    ),
  );
}

function checkEdges(
  edges: Edge[],
  base: string,
  info: ScopeInfo,
  isStart: boolean,
  { byName, file }: BlueprintIndex,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  edges.forEach((edge, i) => {
    const at = edgePointer(base, edge, i);
    if (edge.to === "end") {
      if (isStart)
        out.push(
          diag(
            "blueprint/start-to-end",
            "start.to must target a stage of this scope, never `end`",
            { file, pointer: at },
          ),
        );
      return;
    }
    if (edge.to in info.scope.stages) return;
    if (byName.has(edge.to)) {
      out.push(
        diag(
          "blueprint/target-not-sibling",
          `stage ${JSON.stringify(edge.to)} is not in this scope; edges may only target sibling stages${isStart ? "" : " or `end`"}`,
          { file, pointer: at },
        ),
      );
    } else {
      out.push(
        diag(
          "blueprint/unknown-target",
          `no stage named ${JSON.stringify(edge.to)}`,
          { file, pointer: at },
        ),
      );
    }
  });
  return out;
}

function endReachable(scope: Scope): boolean {
  const seen = new Set<string>();
  const queue = scope.start.map((e) => e.to);
  for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
    if (name === "end") return true;
    if (seen.has(name)) continue;
    seen.add(name);
    const stage = scope.stages[name];
    if (stage) queue.push(...stage.to.map((e) => e.to));
  }
  return false;
}

/** Tarjan's numbering of a visited worker: its visit order and the lowest one it reaches. */
interface TarjanNumbers {
  index: number;
  low: number;
}

/** Strongly connected components of the worker containment graph that form cycles. */
function containmentCycles(
  edges: ContainmentEdge[],
): { workers: string[]; pointer: string }[] {
  const adj = new Map<string, string[]>();
  for (const e of edges) adj.set(e.from, [...(adj.get(e.from) ?? []), e.to]);
  const visited = new Map<string, TarjanNumbers>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const components: string[][] = [];
  let counter = 0;
  const visit = (v: string): TarjanNumbers => {
    const node: TarjanNumbers = { index: counter, low: counter };
    visited.set(v, node);
    counter++;
    stack.push(v);
    onStack.add(v);
    for (const w of adj.get(v) ?? []) {
      const seen = visited.get(w);
      if (seen === undefined) {
        node.low = Math.min(node.low, visit(w).low);
      } else if (onStack.has(w)) {
        node.low = Math.min(node.low, seen.index);
      }
    }
    if (node.low === node.index) {
      const component: string[] = [];
      for (let w = stack.pop(); w !== undefined; w = stack.pop()) {
        onStack.delete(w);
        component.push(w);
        if (w === v) break;
      }
      components.push(component);
    }
    return node;
  };
  for (const e of edges) if (!visited.has(e.from)) visit(e.from);
  const cycles: { workers: string[]; pointer: string }[] = [];
  for (const component of components) {
    const members = new Set(component);
    const first = edges.find((e) => members.has(e.from) && members.has(e.to));
    if (first === undefined) continue; // single node without a self-loop
    cycles.push({
      workers: component.toSorted(),
      pointer: first.pointer,
    });
  }
  return cycles.toSorted((a, b) => a.pointer.localeCompare(b.pointer));
}

/** What the checks of one blueprint share: where it is, and its stages by name. */
interface BlueprintIndex {
  file: string;
  /** Every stage of the blueprint by name, in collection order. */
  byName: Map<string, StageInfo[]>;
  /** Where each stage name is first used. */
  firstUse: Map<string, string>;
}

function indexStages(stages: StageInfo[], file: string): BlueprintIndex {
  const byName = new Map<string, StageInfo[]>();
  const firstUse = new Map<string, string>();
  for (const s of stages) {
    byName.set(s.stage.name, [...(byName.get(s.stage.name) ?? []), s]);
    if (!firstUse.has(s.stage.name)) firstUse.set(s.stage.name, s.pointer);
  }
  return { file, byName, firstUse };
}

/** The root scope worker must exist and be the foreman. */
function checkRootWorker(
  effective: EffectiveFactory,
  rootWorkerId: string,
  file: string,
): Diagnostic[] {
  const rootWorker = effective.workers[rootWorkerId];
  if (!rootWorker) {
    return [
      diag(
        "blueprint/unknown-worker",
        `no worker named ${JSON.stringify(rootWorkerId)}`,
        { file, pointer: "/blueprint/worker" },
      ),
    ];
  }
  if (rootWorker.role !== "foreman") {
    return [
      diag(
        "blueprint/root-not-foreman",
        `the root scope worker ${JSON.stringify(rootWorker.id)} must be the foreman (workerRole: foreman)`,
        { file, pointer: "/blueprint/worker" },
      ),
    ];
  }
  return [];
}

/** The checks of one stage's name and worker. */
function checkStageNameAndWorker(
  { stage, pointer: at }: StageInfo,
  effective: EffectiveFactory,
  index: BlueprintIndex,
): Diagnostic[] {
  const { file } = index;
  const out: Diagnostic[] = [];
  const name = stage.name;
  if (name.trim() === "" || name.includes("/") || RESERVED.has(name)) {
    out.push(
      diag(
        "blueprint/invalid-stage-name",
        `stage name ${JSON.stringify(name)} must be non-empty, contain no "/", and not be start, end or foreman`,
        { file, pointer: at },
      ),
    );
  }
  // Every stage has its own pointer, so a stage that is not the first use of its name
  // repeats it.
  const first = index.firstUse.get(name);
  if (first !== at) {
    out.push(
      diag(
        "blueprint/duplicate-stage-name",
        `stage name ${JSON.stringify(name)} is already used at ${first}; names are global across scopes`,
        { file, pointer: at },
      ),
    );
  }
  if (!(stage.worker in effective.workers)) {
    out.push(
      diag(
        "blueprint/unknown-worker",
        `no worker named ${JSON.stringify(stage.worker)}`,
        { file, pointer: pointer(at, "worker") },
      ),
    );
  }
  return out;
}

/**
 * The root foreman must not be staffed inside a nested scope (nor drive one). A scope
 * stage that passes adds its containment edge to `containment`.
 */
function checkForemanPlacement(
  { stage, pointer: at, owner }: StageInfo,
  rootForeman: string | undefined,
  file: string,
  containment: ContainmentEdge[],
): Diagnostic[] {
  const nested = owner.depth > 0 || stage.kind === "scope";
  if (nested && stage.worker === rootForeman) {
    const what =
      stage.kind === "scope"
        ? "drive the nested scope"
        : "staff a stage inside a nested scope";
    return [
      diag(
        "blueprint/foreman-in-nested-scope",
        `the root foreman ${JSON.stringify(stage.worker)} must not ${what}`,
        { file, pointer: pointer(at, "worker") },
      ),
    ];
  }
  if (stage.kind === "scope") {
    containment.push({
      from: owner.scope.worker,
      to: stage.worker,
      pointer: pointer(at, "worker"),
    });
  }
  return [];
}

/** Each scope's `start` edges, and whether `end` can be reached from them. */
function checkScopeEntries(
  scopes: ScopeInfo[],
  index: BlueprintIndex,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const info of scopes) {
    out.push(
      ...checkEdges(
        info.scope.start,
        pointer(info.pointer, "start", "to"),
        info,
        true,
        index,
      ),
    );
    if (!endReachable(info.scope)) {
      out.push(
        diag(
          "blueprint/end-unreachable",
          `\`end\` cannot be reached from \`start\` in scope ${JSON.stringify(info.scope.name)}`,
          { file: index.file, pointer: info.pointer },
        ),
      );
    }
  }
  return out;
}

function checkBlueprint(effective: EffectiveFactory): Diagnostic[] {
  const blueprint = effective.blueprint;
  if (!blueprint) return [];
  const file = effective.loaded.factory.file;
  const scopes: ScopeInfo[] = [];
  const stages: StageInfo[] = [];
  collect(blueprint.root, "/blueprint", 0, scopes, stages);
  const index = indexStages(stages, file);

  const out = checkRootWorker(effective, blueprint.root.worker, file);
  const rootForeman =
    effective.workers[blueprint.root.worker]?.role === "foreman"
      ? blueprint.root.worker
      : undefined;
  const containment: ContainmentEdge[] = [];
  for (const info of stages) {
    out.push(
      ...checkStageNameAndWorker(info, effective, index),
      ...checkForemanPlacement(info, rootForeman, file, containment),
      ...checkEdges(
        info.stage.to,
        pointer(info.pointer, "to"),
        info.owner,
        false,
        index,
      ),
      ...checkGates(info.stage, info.pointer, file),
    );
  }
  out.push(...checkScopeEntries(scopes, index));

  for (const cycle of containmentCycles(containment)) {
    out.push(
      diag(
        "blueprint/containment-cycle",
        `worker containment across nested scopes is cyclic (${cycle.workers.join(", ")}); a worker cannot contain a scope staffed by itself`,
        { file, pointer: cycle.pointer },
      ),
    );
  }
  return out;
}

/** Stage references of automations, scorers and suites against the expanded graph. */
function checkStageReferences(effective: EffectiveFactory): Diagnostic[] {
  if (!effective.blueprint) return [];
  const names = new Set<string>();
  const walk = (scope: Scope): void => {
    for (const stage of Object.values(scope.stages)) {
      names.add(stage.name);
      if (stage.kind === "scope") walk(stage.scope);
    }
  };
  walk(effective.blueprint.root);
  const out: Diagnostic[] = [];
  const { loaded } = effective;
  for (const automation of Object.values(loaded.automations)) {
    const stage = automation.data["stage"];
    if (isString(stage) && !names.has(stage)) {
      out.push(
        diag(
          "automations/unknown-stage",
          `no blueprint stage named ${JSON.stringify(stage)}`,
          { file: automation.file, pointer: "/stage" },
        ),
      );
    }
    const poll = pollOf(automation.data) ?? {};
    out.push(...landedProblems(poll, automation.file, effective));
    const at = watchOf(poll)?.at;
    if (at !== undefined && !names.has(at))
      out.push(
        diag(
          "automations/watch-unknown-stage",
          `no blueprint stage named ${JSON.stringify(at)}; ${allowed([...names], "the blueprint has none")}`,
          { file: automation.file, pointer: "/x-ofs/poll/watch/at" },
        ),
      );
  }
  for (const scorer of Object.values(loaded.scorers)) {
    const list = scorer.data["stages"];
    if (!Array.isArray(list)) continue;
    list.forEach((stage, i) => {
      if (isString(stage) && !names.has(stage)) {
        out.push(
          diag(
            "scorers/unknown-stage",
            `no blueprint stage named ${JSON.stringify(stage)}`,
            { file: scorer.file, pointer: pointer("/stages", i) },
          ),
        );
      }
    });
  }
  for (const suite of Object.values(loaded.benchmarks)) {
    const stage = suite.suite.data["stage"];
    if (isString(stage) && !names.has(stage)) {
      out.push(
        diag(
          "benchmarks/unknown-stage",
          `no blueprint stage named ${JSON.stringify(stage)}`,
          { file: suite.suite.file, pointer: "/stage" },
        ),
      );
    }
  }
  return out;
}

export function checkEffective(effective: EffectiveFactory): Diagnostic[] {
  return [
    ...checkWorkers(effective),
    ...checkBlueprint(effective),
    ...checkStageReferences(effective),
    ...checkStageChecks(effective),
    ...checkVisitLimits(effective),
    ...checkCheckpoints(effective),
    ...checkEdgeConditions(effective),
    ...checkDelivery(effective),
    ...checkRunEnvStages(effective),
    ...checkFinallyEnvStages(effective),
    ...checkProofSettings(effective),
    ...checkProposalSettings(effective),
    ...checkOwnStages(effective),
    ...checkReadOnlyEffect(effective),
    ...checkTurnSettings(effective),
    ...checkAutonomySettings(effective),
  ];
}
