/**
 * Checks of `x-ofs.readOnly`, a leaf stage whose turn may not change files (docs/execution.md,
 * docs/validation.md). The setting is held by the permission rules of the turn's kind and by the
 * guard by result, both of which need a turn: a stage that holds nested stages and a command stage
 * run none, so the setting there would be a silence rather than a rule.
 *
 * And the settings of the one such stage the runtime gives a task of its own: the stage that
 * proposes a task's acceptance criteria (docs/review.md), `x-ofs.proposeCriteria` on the stage
 * and `x-ofs.request.criteria: proposed` on the factory, with what `ofs validate` says of them.
 * They are here, with the checks every command that validates already loads, so that such a
 * command loads no module more for them; what the executor does with them is `exec/proposal.ts`.
 *
 * So are the settings of the stage that proposes an improvement (docs/improve.md),
 * `x-ofs.proposeChange`, which only `ofs improve` and a loop that watches the log start a task at, and of the stage that checks
 * a merged change (docs/review.md), `x-ofs.checkMerged`, which only `ofs qa check` does.
 */
import { z } from "zod";
import type {
  Diagnostic,
  EffectiveFactory,
  Gate,
  Json,
  JsonObject,
  Scope,
  Stage,
} from "../model/types.js";
import { diag } from "./codes.js";
import { isObject, pointer } from "./json.js";

const KEY = "x-ofs";

/** `x-ofs.readOnly` on one raw stage object. `stagePointer` points at the stage. */
export function checkStageReadOnly(
  stage: JsonObject,
  file: string,
  stagePointer: string,
): Diagnostic[] {
  const x = isObject(stage[KEY]) ? stage[KEY] : {};
  if (x["readOnly"] !== true) return [];
  const at = pointer(stagePointer, KEY, "readOnly");
  const out: Diagnostic[] = [];
  if (isObject(stage["stages"])) {
    out.push(
      diag(
        "x-ofs/read-only-on-scope-stage",
        "x-ofs.readOnly on a stage that holds nested stages: only a leaf stage runs a turn of its own, so nothing would be held back; declare it on a stage inside the scope",
        { file, pointer: at },
      ),
    );
  }
  if (x["run"] !== undefined) {
    out.push(
      diag(
        "x-ofs/read-only-with-run",
        "x-ofs.readOnly cannot be combined with x-ofs.run: a command stage runs no agent turn, and its command is the factory author's own, not an agent's",
        { file, pointer: at },
      ),
    );
  }
  return out;
}

/**
 * `x-ofs.readOnly` beside `x-ofs.review` or `x-ofs.deliver`, true or false: such a stage's turn is
 * held to its outputs by that setting (`readOnlyStage` in `exec/config.ts`). On the expanded graph,
 * so that a stage a shared blueprint supplies is reported too.
 */
export function checkReadOnlyEffect(
  effective: EffectiveFactory,
  file = "factory.yaml",
): Diagnostic[] {
  const out: Diagnostic[] = [];
  const walk = (scope: Scope, at: string): void => {
    for (const stage of Object.values(scope.stages)) {
      const stageAt = pointer(at, "stages", stage.name);
      if (stage.kind === "scope") {
        walk(stage.scope, stageAt);
        continue;
      }
      const x = xofs(stage.ext);
      const beside = ["review", "deliver"].find((key) => x[key]);
      if (x["readOnly"] === undefined || beside === undefined) continue;
      out.push(
        diag(
          "x-ofs/read-only-without-effect",
          `x-ofs.readOnly of stage ${JSON.stringify(stage.name)} has no effect next to x-ofs.${beside}: the turn of such a stage may not change files whatever readOnly says; remove it`,
          { file, pointer: pointer(stageAt, KEY, "readOnly") },
        ),
      );
    }
  };
  if (effective.blueprint) walk(effective.blueprint.root, "/blueprint");
  return out;
}

class ProposalConfigError extends Error {}

interface ProposalSettings {
  /** The gate of the stage that approves the list; absent with `approval: none`. */
  gate?: string;
  /** The answers of that gate that approve: `approve`, else the gate's first answer. */
  approve: string[];
}

const Texts = z.array(z.string());

/** The list of texts `value` is; none when it is anything else. */
function strings(value: Json | undefined): string[] {
  return Texts.safeParse(value).data ?? [];
}

/**
 * The stage's `x-ofs.proposeCriteria`: `{ gate, approve? }` or `{ approval: none }`. Throws when
 * it names no usable gate and does not say `approval: none`, so a setting that cannot be read is
 * never taken as "no approval needed".
 */
export function proposalSettings(stage: Stage): ProposalSettings | undefined {
  const x = stage.ext["x-ofs"];
  const value = isObject(x) ? x["proposeCriteria"] : undefined;
  if (value === undefined || value === null) return undefined;
  const where = `stage ${stage.name}: x-ofs.proposeCriteria`;
  if (!isObject(value)) throw new ProposalConfigError(`${where} is a mapping`);
  if (value["gate"] === undefined) {
    if (value["approval"] === "none") return { approve: [] };
    throw new ProposalConfigError(`${where} needs a gate, or approval: none`);
  }
  return gatedSettings(stage, value, where);
}

/** The settings of a proposing stage that names its approving gate; throws when it is not usable. */
function gatedSettings(
  stage: Stage,
  value: JsonObject,
  where: string,
): ProposalSettings {
  const gate = stage.gates.find((g) => g.name === value["gate"]);
  const gx = gate?.ext[KEY];
  const x = isObject(gx) ? gx : {};
  const answers = strings(x["answers"]);
  const conditional = x["openIf"] !== undefined || !!gate?.when?.trim();
  if (gate === undefined || answers.length === 0 || conditional)
    throw new ProposalConfigError(
      `${where}.gate must be a gate of the stage that always opens (no \`when\`, no x-ofs.openIf) and has x-ofs.answers`,
    );
  const approve =
    value["approve"] === undefined
      ? answers.slice(0, 1)
      : strings(value["approve"]);
  if (approve.length === 0 || approve.some((a) => !answers.includes(a)))
    throw new ProposalConfigError(
      `${where}.approve must list answers of gate ${gate.name} (${answers.join(", ")})`,
    );
  return { gate: gate.name, approve };
}

/** Whether the stage sets `x-ofs.proposeCriteria` at all, readable or not. */
export function proposesCriteria(stage: Stage): boolean {
  const value = xofs(stage.ext)["proposeCriteria"];
  return value !== undefined && value !== null;
}

/**
 * The stage a request without criteria starts at: the stage of the root scope that proposes
 * them, in a factory that says `x-ofs.request.criteria: proposed`. Undefined in any other.
 */
export function proposingStage(
  factory: Pick<EffectiveFactory, "ext" | "blueprint">,
): string | undefined {
  const x = factory.ext["x-ofs"];
  const request = isObject(x) ? x["request"] : undefined;
  if (!isObject(request) || request["criteria"] !== "proposed")
    return undefined;
  return Object.values(factory.blueprint?.root.stages ?? {}).find(
    (stage) => proposalSettings(stage) !== undefined,
  )?.name;
}

function xofs(ext: Stage["ext"]): Stage["ext"] {
  const x = ext["x-ofs"];
  return isObject(x) ? x : {};
}

/** The answers of the gate that approves a proposed change, in the order they are declared. */
const CHANGE_ANSWERS = ["approve", "send-back", "reject"] as const;

/** The gate of `x-ofs.proposeChange` on a stage that proposes an improvement; else undefined. */
export function changeGate(stage: Stage): string | undefined {
  const value = xofs(stage.ext)["proposeChange"];
  const gate = isObject(value) ? value["gate"] : undefined;
  return strings([gate ?? null])[0];
}

/** Whether the stage checks a change after it was merged (`x-ofs.checkMerged: true`). */
export const checksMerged = (stage: Stage): boolean =>
  xofs(stage.ext)["checkMerged"] === true;

/** Whether the runtime gives the stage a task of its own that makes no change: its turn changes no file. */
export const writesNothing = (stage: Stage): boolean =>
  proposesCriteria(stage) ||
  changeGate(stage) !== undefined ||
  checksMerged(stage);

/**
 * Whether only a person answers the gate: it says `x-ofs.answeredBy: person`, or it is that of a
 * proposed improvement, which need not say so (docs/improve.md).
 */
export const personsGate = (stage: Stage, gate: Gate): boolean =>
  xofs(gate.ext)["answeredBy"] === "person" || changeGate(stage) === gate.name;

type Blueprint = Pick<EffectiveFactory, "blueprint">;

const rootStage = ({ blueprint }: Blueprint, is: (stage: Stage) => boolean) =>
  Object.values(blueprint?.root.stages ?? {}).find(is);

/** The stage of the root scope that proposes an improvement, where only `ofs improve` and a loop that watches the log start. */
export const changeStage = (factory: Blueprint): Stage | undefined =>
  rootStage(factory, (stage) => changeGate(stage) !== undefined);

/** The stage of the root scope that checks merged changes, where only `ofs qa check` starts. */
export const mergedCheckStage = (factory: Blueprint): Stage | undefined =>
  rootStage(factory, checksMerged);

/** What is wrong with the setting on one stage of the root scope; undefined when nothing is. */
function stageProblem(stage: Stage): string | undefined {
  if (stage.kind !== "leaf" || xofs(stage.ext)["run"] !== undefined)
    return `x-ofs.proposeCriteria is for a leaf stage an agent works; ${JSON.stringify(stage.name)} runs no turn of its own`;
  try {
    proposalSettings(stage);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** What `ofs validate` reports of the setting: the stage and the factory's request belong together. */
export function checkProposalSettings(
  effective: EffectiveFactory,
  file = "factory.yaml",
): Diagnostic[] {
  const root = Object.values(effective.blueprint?.root.stages ?? {});
  const nested = root.flatMap((stage) =>
    stage.kind === "scope" ? Object.values(stage.scope.stages) : [],
  );
  const proposing = root.filter(proposesCriteria);
  const request = xofs(effective.ext)["request"];
  const asked = isObject(request) && request["criteria"] === "proposed";
  const problems = proposing.flatMap((stage) => {
    const at = pointer("/blueprint", "stages", stage.name, "x-ofs");
    const problem = stageProblem(stage);
    return problem === undefined ? [] : [{ problem, at }];
  });
  const at = "/x-ofs/request/criteria";
  if (nested.some(proposesCriteria))
    problems.push({
      at: "/blueprint",
      problem:
        "x-ofs.proposeCriteria is for a stage of the root scope: a task without criteria starts there",
    });
  if (asked && proposing.length !== 1)
    problems.push({
      at,
      problem: `x-ofs.request.criteria: proposed needs exactly one stage of the root scope that sets x-ofs.proposeCriteria; ${proposing.length} do`,
    });
  if (!asked && proposing.length > 0)
    problems.push({
      at,
      problem: `stage ${JSON.stringify(proposing[0]?.name)} sets x-ofs.proposeCriteria, and only a factory that says x-ofs.request.criteria: proposed starts a task there`,
    });
  return problems.map((p) =>
    diag("x-ofs/invalid-propose-criteria", p.problem, { file, pointer: p.at }),
  );
}

/** Whether the edges say what the answers mean: `send-back` to the stage itself, any other to `end`. */
function answersLead(stage: Stage, gate: string): boolean {
  const [back, on, ...more] = stage.to;
  const when = back === undefined ? undefined : xofs(back.ext)["when"];
  return (
    more.length === 0 &&
    back?.to === stage.name &&
    isObject(when) &&
    when["gate"] === gate &&
    when["equals"] === "send-back" &&
    on?.to === "end" &&
    xofs(on.ext)["when"] === undefined
  );
}

/** What is wrong with a stage that proposes a change; undefined when nothing is. */
function changeProblem(stage: Stage, name: string): string | undefined {
  const x = xofs(stage.ext);
  if (stage.kind !== "leaf" || x["run"] !== undefined)
    return "is for a leaf stage an agent works";
  if (x["session"] === "fresh")
    return "needs the worker's own conversation, so that a proposal that is sent back is answered by the agent that wrote it: remove x-ofs.session: fresh";
  const [gate] = stage.gates;
  const gx = gate === undefined ? {} : xofs(gate.ext);
  if (
    stage.gates.length !== 1 ||
    gate?.name !== name ||
    gx["openIf"] !== undefined ||
    !!gate.when?.trim() ||
    strings(gx["answers"]).join() !== CHANGE_ANSWERS.join()
  )
    return `needs its gate to be the stage's only one, to open always (no \`when\`, no x-ofs.openIf) and to have x-ofs.answers: [${CHANGE_ANSWERS.join(", ")}]`;
  if (!answersLead(stage, name))
    return `needs exactly two edges: one to the stage itself with x-ofs.when: { gate: ${name}, equals: send-back }, then one to end`;
  return undefined;
}

/** Every stage of the scope and of the scopes in it. */
function everyStage(scope: Scope): Stage[] {
  return Object.values(scope.stages).flatMap((stage) =>
    stage.kind === "scope" ? [stage, ...everyStage(stage.scope)] : [stage],
  );
}

/** The keys of `x-ofs` a stage that checks merged changes may have beside the setting itself. */
const CHECK_KEYS = [
  "maxAttempts",
  "maxVisits",
  "turn",
  "session",
  "ui",
  "group",
];

/** What is wrong with a stage that checks merged changes; undefined when nothing is. */
function mergedCheckProblem(stage: Stage): string | undefined {
  const x = xofs(stage.ext);
  if (stage.kind !== "leaf" || x["run"] !== undefined)
    return "is for a leaf stage an agent works";
  const other = Object.keys(x).filter(
    (key) => key !== "checkMerged" && !CHECK_KEYS.includes(key),
  );
  if (other.length > 0)
    return `does not go with x-ofs.${other.join(", x-ofs.")}: the runtime gives the stage what it returns, and it changes no file`;
  if (stage.gates.length > 0)
    return "is for a stage without gates: a check waits for nobody";
  const [on, ...more] = stage.to;
  if (on?.to !== "end" || more.length > 0)
    return "needs exactly one edge, to end";
  return undefined;
}

/** A stage the runtime gives a task of its own: its setting, and the one command that starts there. */
interface OwnStage {
  setting: string;
  has: (stage: Stage) => boolean;
  problem: (stage: Stage) => string | undefined;
  command: string;
  code: "x-ofs/invalid-propose-change" | "x-ofs/invalid-check-merged";
}

const OWN_STAGES: readonly OwnStage[] = [
  {
    setting: "proposeChange",
    has: (stage) => changeGate(stage) !== undefined,
    problem: (stage) => changeProblem(stage, changeGate(stage) ?? ""),
    command: "ofs improve",
    code: "x-ofs/invalid-propose-change",
  },
  {
    setting: "checkMerged",
    has: checksMerged,
    problem: mergedCheckProblem,
    command: "ofs qa check",
    code: "x-ofs/invalid-check-merged",
  },
];

/**
 * What `ofs validate` reports of `x-ofs.proposeChange` and `x-ofs.checkMerged`: each on one stage
 * of the root scope at most, that no other task can reach, whose edges do what its result says.
 */
export const checkOwnStages = (
  effective: EffectiveFactory,
  file = "factory.yaml",
): Diagnostic[] =>
  OWN_STAGES.flatMap((own) => ownStageProblems(own, effective, file));

function ownStageProblems(
  { setting, has, problem, command, code }: OwnStage,
  effective: EffectiveFactory,
  file: string,
): Diagnostic[] {
  const root = effective.blueprint?.root;
  if (root === undefined) return [];
  const set = everyStage(root).filter(has);
  const problems = set.flatMap((stage): string[] => {
    if (root.stages[stage.name] !== stage)
      return ["is for a stage of the root scope"];
    const own = problem(stage);
    const others = Object.values(root.stages).filter((s) => s !== stage);
    const reached = [...root.start, ...others.flatMap((s) => s.to)].some(
      (edge) => edge.to === stage.name,
    );
    const entered = reached
      ? `must be entered by nothing but ${command}: remove the edge that leads to the stage`
      : undefined;
    return [own, entered].filter((p) => p !== undefined);
  });
  if (set.length > 1)
    problems.push(`is on ${set.length} stages: one is the most`);
  return problems.map((said) =>
    diag(
      code,
      `x-ofs.${setting} (stage ${set.map((s) => s.name).join(", ")}) ${said}`,
      { file, pointer: "/blueprint" },
    ),
  );
}
