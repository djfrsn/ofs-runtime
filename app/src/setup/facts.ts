/**
 * What the first-run pages say, worked out from what the server gave: the checks of the last
 * step, the picture of a blueprint, and the words for an agent. Nothing here is asked for and
 * nothing is made up: a fact the server does not give has no line.
 */
import type {
  CheckItem,
  FlowStage,
  PictureLine,
} from "../kit/wizard-parts.tsx";
import type { Agent, Blueprint, Factory, Machine } from "./reads.ts";
import { stageName } from "../kit/stage-words.ts";

const count = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** What is so of one agent on this machine, as far as can be known without opening a session. */
function agentWords({ program, chosen, setUp }: Agent): string {
  if (!program) return chosen ? "chosen, but not installed" : "not installed";
  if (chosen) return "runs the workers that name no agent";
  return setUp ? "set up" : "installed, not set up";
}

export const agentLines = (machine: Machine): PictureLine[] =>
  machine.agents.map((agent) => ({
    name: agent.type,
    text: agentWords(agent),
    state: agent.program && (agent.chosen || agent.setUp) ? "ok" : "off",
  }));

/** How the agent of workers that name none was chosen, in a few words. */
function chosenBy(harness: NonNullable<Machine["harness"]>): string {
  switch (harness.source) {
    case "configured":
      return "set in the machine config";
    case "env":
      return `named by ${harness.by ?? "a variable"}`;
    case "detected":
      return `${harness.by ?? "a variable"} is set`;
    case "default":
      return "the default";
  }
}

const ok = (label: string, detail: string): CheckItem => ({
  state: "ok",
  label,
  detail,
});
const warn = (label: string, detail: string): CheckItem => ({
  state: "warn",
  label,
  detail,
});

/** The checks of this machine for one factory, in the order of the design. */
export function checksOf(machine: Machine, factory: Factory): CheckItem[] {
  const { runner, harness, agents, runtime } = machine;
  const { readiness, diagnostics } = factory;
  const errors = diagnostics.filter(({ severity }) => severity === "error");
  const chosen = agents.find((agent) => agent.chosen);
  const missing = readiness.missingCheckouts.length;
  const others = agents
    .map(({ type, program, setUp, chosen: is }) =>
      !program
        ? `${type} not installed`
        : is || setUp
          ? `${type} ✓`
          : `${type} not set up`,
    )
    .join(" · ");
  return [
    runner.alive
      ? ok(
          "Runner started",
          runner.pid === undefined ? "alive" : `pid ${runner.pid}`,
        )
      : warn("Runner not running", "ofs start"),
    harness === undefined || chosen === undefined
      ? warn("No agent is chosen", "ofs doctor")
      : chosen.program && harness.usable
        ? ok(`Agent ${harness.type} found`, chosenBy(harness))
        : warn(`Agent ${harness.type} cannot be used`, "ofs doctor"),
    errors.length === 0
      ? ok(
          "factory.yaml valid",
          diagnostics.length === 0
            ? "no warnings"
            : count(diagnostics.length, "warning", "warnings"),
        )
      : warn(
          "factory.yaml does not validate",
          count(errors.length, "error", "errors"),
        ),
    missing === 0
      ? ok("Repositories have a checkout", "git worktrees per task")
      : warn(
          "A repository has no checkout",
          readiness.missingCheckouts.map((one) => one.repository).join(", "),
        ),
    ...readiness.unmappedRoles.map(({ role, workers }) =>
      warn(`Role ${role} has no agent`, workers.join(", ")),
    ),
    ...readiness.missingAdapters.map(({ adapter, workers }) =>
      warn(`Agent ${adapter} is not on this machine`, workers.join(", ")),
    ),
    ...(readiness.renamed === undefined
      ? []
      : [
          warn(
            "The factory was renamed",
            `register it again: ${readiness.renamed.nowNamed}`,
          ),
        ]),
    ...readiness.other.map((message) => warn("The machine config", message)),
    agents.some((one) => one.program && (one.chosen || one.setUp))
      ? ok("Agents set up", others)
      : warn("No agent is set up", others),
    ok(
      "State home",
      runtime.home === "OFS_HOME" ? "$OFS_HOME" : "~/.ofs (default)",
    ),
  ];
}

/** One line over the checks: how many there are and what needs attention first. */
export function checksLine(checks: readonly CheckItem[]): string {
  const open = checks.filter(({ state }) => state === "warn");
  const all = count(checks.length, "check", "checks");
  if (open.length === 0) return `${all} · all pass`;
  const first = open[0]?.label ?? "";
  return `${all} · ${open.length} ${open.length === 1 ? "needs" : "need"} attention: ${first}`;
}

/** The stages of a blueprint as the picture draws them: those of its outer scope, groups nested. */
export function flowOf(blueprint: Blueprint): FlowStage[] {
  const { scopes, stages } = blueprint;
  const outer = scopes.toSorted((a, b) => a.depth - b.depth)[0];
  const seen = new Set<string>();
  const inScope = (names: readonly string[]): FlowStage[] =>
    names.flatMap((name) => {
      const stage = stages.find((one) => one.name === name);
      if (stage === undefined || seen.has(name)) return [];
      seen.add(name);
      const gates = stage.gates.map((gate) => gate.name);
      const scope =
        stage.kind === "scope"
          ? scopes.find((one) => one !== outer && one.name === name)
          : undefined;
      return scope === undefined
        ? [{ name: shortName(name), known: name, gates }]
        : [
            {
              name: shortName(name),
              known: name,
              gates,
              group: { worker: scope.worker, stages: inScope(scope.stages) },
            },
          ];
    });
  return outer === undefined ? [] : inScope(outer.stages);
}

/** A nested stage is named by its path; the picture shows its own name. */
const shortName = (name: string) => stageName(name.split("/").at(-1) ?? name);

/** How large a blueprint is, in the words of the card that names it. */
export function sizeOf({ scopes, stages }: Blueprint): string {
  const leaves = stages.filter(({ kind }) => kind === "leaf").length;
  const edges =
    stages.reduce((sum, stage) => sum + stage.to.length, 0) +
    scopes.reduce((sum, scope) => sum + scope.start.length, 0);
  const gates = stages.reduce((sum, stage) => sum + stage.gates.length, 0);
  return [
    count(leaves, "stage", "stages"),
    count(edges, "transition", "transitions"),
    count(gates, "gate", "gates"),
  ].join(" · ");
}

/** The workers a blueprint names, each once, in the order they first work. */
export const workersOf = ({ scopes, stages }: Blueprint): string[] => [
  ...new Set([
    ...scopes.map((scope) => scope.worker),
    ...stages.map((stage) => stage.worker),
  ]),
];

/** The models the roles run on, as one line: `implementer opus · reviewer sonnet`. */
export const modelsOf = (machine: Machine): string =>
  machine.roles
    .map(({ role, model }) => `${role} ${model ?? "the agent's default"}`)
    .join(" · ");
