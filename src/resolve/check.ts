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
import { diag } from "../load/codes.js";
import { isObject, isString, pointer } from "../load/json.js";
import { checkTurnSettings } from "../load/turn-settings.js";
import { checkProofSettings } from "../proof/validate.js";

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
  if (foremen.length === 0) {
    return [
      diag(
        "workers/no-foreman",
        "exactly one worker must declare `workerRole: foreman`; none does",
      ),
    ];
  }
  return foremen
    .slice(1)
    .map((w) =>
      diag(
        "workers/multiple-foremen",
        `exactly one worker may be the foreman; ${foremen[0]!.id} already is`,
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
  all: Map<string, StageInfo[]>,
  file: string,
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
    if (all.has(edge.to)) {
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
  while (queue.length > 0) {
    const name = queue.shift()!;
    if (name === "end") return true;
    if (seen.has(name)) continue;
    seen.add(name);
    const stage = scope.stages[name];
    if (stage) queue.push(...stage.to.map((e) => e.to));
  }
  return false;
}

/** Strongly connected components of the worker containment graph that form cycles. */
function containmentCycles(
  edges: { from: string; to: string; pointer: string }[],
): { workers: string[]; pointer: string }[] {
  const adj = new Map<string, string[]>();
  for (const e of edges) adj.set(e.from, [...(adj.get(e.from) ?? []), e.to]);
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const components: string[][] = [];
  let counter = 0;
  const visit = (v: string): void => {
    index.set(v, counter);
    low.set(v, counter);
    counter++;
    stack.push(v);
    onStack.add(v);
    for (const w of adj.get(v) ?? []) {
      if (!index.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v)!, index.get(w)!));
      }
    }
    if (low.get(v) === index.get(v)) {
      const component: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        component.push(w);
      } while (w !== v);
      components.push(component);
    }
  };
  for (const e of edges) if (!index.has(e.from)) visit(e.from);
  const cycles: { workers: string[]; pointer: string }[] = [];
  for (const component of components) {
    const members = new Set(component);
    const inner = edges.filter((e) => members.has(e.from) && members.has(e.to));
    if (inner.length === 0) continue; // single node without a self-loop
    cycles.push({ workers: [...component].sort(), pointer: inner[0]!.pointer });
  }
  return cycles.sort((a, b) => a.pointer.localeCompare(b.pointer));
}

function checkBlueprint(effective: EffectiveFactory): Diagnostic[] {
  const blueprint = effective.blueprint;
  if (!blueprint) return [];
  const file = effective.loaded.factory.file;
  const out: Diagnostic[] = [];
  const scopes: ScopeInfo[] = [];
  const stages: StageInfo[] = [];
  collect(blueprint.root, "/blueprint", 0, scopes, stages);

  const byName = new Map<string, StageInfo[]>();
  for (const s of stages)
    byName.set(s.stage.name, [...(byName.get(s.stage.name) ?? []), s]);

  // Root scope worker must be the foreman.
  const rootWorker = effective.workers[blueprint.root.worker];
  if (!rootWorker) {
    out.push(
      diag(
        "blueprint/unknown-worker",
        `no worker named ${JSON.stringify(blueprint.root.worker)}`,
        { file, pointer: "/blueprint/worker" },
      ),
    );
  } else if (rootWorker.role !== "foreman") {
    out.push(
      diag(
        "blueprint/root-not-foreman",
        `the root scope worker ${JSON.stringify(rootWorker.id)} must be the foreman (workerRole: foreman)`,
        { file, pointer: "/blueprint/worker" },
      ),
    );
  }

  const rootIsForeman = rootWorker?.role === "foreman";
  const containment: { from: string; to: string; pointer: string }[] = [];
  for (const { stage, pointer: at, owner } of stages) {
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
    const same = byName.get(name)!;
    if (same.length > 1 && same[0]!.pointer !== at) {
      out.push(
        diag(
          "blueprint/duplicate-stage-name",
          `stage name ${JSON.stringify(name)} is already used at ${same[0]!.pointer}; names are global across scopes`,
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
    // The root foreman must not be staffed inside a nested scope (nor drive one).
    const nested = owner.depth > 0 || stage.kind === "scope";
    if (nested && rootIsForeman && stage.worker === blueprint.root.worker) {
      const what =
        stage.kind === "scope"
          ? "drive the nested scope"
          : "staff a stage inside a nested scope";
      out.push(
        diag(
          "blueprint/foreman-in-nested-scope",
          `the root foreman ${JSON.stringify(stage.worker)} must not ${what}`,
          { file, pointer: pointer(at, "worker") },
        ),
      );
    } else if (stage.kind === "scope") {
      containment.push({
        from: owner.scope.worker,
        to: stage.worker,
        pointer: pointer(at, "worker"),
      });
    }
    out.push(
      ...checkEdges(stage.to, pointer(at, "to"), owner, false, byName, file),
    );
    stage.gates.forEach((gate) => {
      const xofs = gate.ext["x-ofs"];
      if (
        gate.when !== undefined &&
        isObject(xofs) &&
        xofs.openIf !== undefined
      ) {
        out.push(
          diag(
            "gate/openif-with-when",
            `gate ${JSON.stringify(gate.name)} opens either by \`when\` or by \`x-ofs.openIf\`, not both`,
            { file, pointer: pointer(at, "gates", gate.name) },
          ),
        );
      }
    });
  }

  for (const info of scopes) {
    out.push(
      ...checkEdges(
        info.scope.start,
        pointer(info.pointer, "start", "to"),
        info,
        true,
        byName,
        file,
      ),
    );
    if (!endReachable(info.scope)) {
      out.push(
        diag(
          "blueprint/end-unreachable",
          `\`end\` cannot be reached from \`start\` in scope ${JSON.stringify(info.scope.name)}`,
          { file, pointer: info.pointer },
        ),
      );
    }
  }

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
    const stage = automation.data.stage;
    if (isString(stage) && !names.has(stage)) {
      out.push(
        diag(
          "automations/unknown-stage",
          `no blueprint stage named ${JSON.stringify(stage)}`,
          { file: automation.file, pointer: "/stage" },
        ),
      );
    }
  }
  for (const scorer of Object.values(loaded.scorers)) {
    const list = scorer.data.stages;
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
    const stage = suite.suite.data.stage;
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
    ...checkProofSettings(effective),
    ...checkTurnSettings(effective),
  ];
}
