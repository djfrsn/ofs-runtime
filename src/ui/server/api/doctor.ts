/**
 *   GET /api/doctor           what this machine is set up as: the runtime, its runner, the agents
 *                             and the credential each would use, the roles, the limits, the
 *                             delegates and the registered factories; and the checks of
 *                             `ofs doctor` that reach nothing outside this machine
 *   GET /api/doctor?probe=1   the same, with the checks that sign in or ask a host
 *
 * The checks are made by `../doctor-read.ts`, which keeps them for a short time. The rest is read
 * on every request and starts no process: it reads the machine config, the names of the
 * environment's variables with those of the home's env file, whether each agent's program is on
 * this machine, and `runtime.db` read-only. The answer never holds a variable's value or a folder
 * of this machine: it is built field by field and parsed through its own strict schema
 * (`doctor-types.ts`).
 */
import type { IncomingMessage } from "node:http";
import { isAbsolute, relative, sep } from "node:path";
import { withEnvFile } from "../../../exec/home.js";
import { locateAdapter, resolveAdapters } from "../../../harness/adapters.js";
import {
  credentialFacts,
  defaultRole,
  harnessProblem,
  modelVariable,
} from "../../../harness/env.js";
import type {
  MachineConfig,
  RegisteredFactory,
} from "../../../registry/config.js";
import type { UiContext } from "../context.js";
import { bounded, doctorChecks } from "../doctor-read.js";
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";
import { doctorAnswer, type DoctorResponse } from "./doctor-types.js";
import { runtimeVersion } from "./frame.js";

type Agent = DoctorResponse["agents"][number];
type Role = DoctorResponse["roles"][number];
type Target = NonNullable<DoctorResponse["otherRoles"]>;
type Folder = DoctorResponse["factories"][number]["folder"];

/** `inner` from `outer` with forward slashes, when it is `outer` or under it. */
function within(outer: string, inner: string): string | undefined {
  const path = relative(outer, inner);
  if (path.startsWith("..") || isAbsolute(path)) return undefined;
  return path.split(sep).join("/");
}

/** An adapter and a model as a role has them; an empty model is the agent's own default. */
function targetOf(of: {
  adapter: string;
  model: string;
  reasoningLevel?: string | undefined;
}): Target {
  const target: Target = { adapter: of.adapter };
  if (of.model !== "") target.model = of.model;
  if (of.reasoningLevel !== undefined)
    target.reasoningLevel = of.reasoningLevel;
  return target;
}

/** The variable that names the model of every role on an agent, when it is set: its name. */
function modelBy(type: string, env: NodeJS.ProcessEnv): string | undefined {
  const name = modelVariable(type);
  return (env[name] ?? "").trim() === "" ? undefined : name;
}

/** What a role nobody mapped runs on. A model that a variable names is not said: its name is. */
function defaultTarget(
  config: MachineConfig,
  role: string,
  env: NodeJS.ProcessEnv,
): Target {
  const author = config.roles?.["implementer"]?.adapter ?? config.harness.type;
  const chosen = defaultRole(config.harness, role, author);
  const by = modelBy(chosen.adapter, env);
  if (by === undefined) return targetOf(chosen);
  return { adapter: chosen.adapter, modelBy: by };
}

function agentsOf(config: MachineConfig, env: NodeJS.ProcessEnv): Agent[] {
  const { adapters } = resolveAdapters(config.adapters);
  const { harness } = config;
  return Object.entries(adapters)
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([type, adapter]) => {
      const agent: Agent = {
        type,
        program: locateAdapter(adapter, env).found,
        chosen: type === harness.type,
        setUp: harness.setUp.includes(type),
      };
      const credential = credentialFacts(type, adapter, env);
      if (credential !== undefined) agent.credential = credential;
      const models = harness.models[type];
      const by = modelBy(type, env);
      if (by !== undefined) agent.models = { by };
      else if (models !== undefined)
        agent.models = Object.fromEntries(
          Object.entries(models).filter(([, model]) => model !== ""),
        );
      return agent;
    });
}

/** The roles the config maps, then the two every factory has when nobody mapped them. */
function rolesOf(config: MachineConfig, env: NodeJS.ProcessEnv): Role[] {
  const mapped = Object.entries(config.roles ?? {})
    // `worker` is the older name of `implementer`, which the config holds under both.
    .filter(
      ([name]) =>
        name !== "worker" || config.roles?.["implementer"] === undefined,
    )
    .map(([name, mapping]): Role => {
      const role: Role = { role: name, from: "config", ...targetOf(mapping) };
      const { escalation, candidates } = mapping;
      if (escalation !== undefined) {
        role.escalation = { model: escalation.model };
        if (escalation.adapter !== undefined)
          role.escalation.adapter = escalation.adapter;
      }
      if (candidates !== undefined) role.candidates = candidates.map(targetOf);
      return role;
    });
  const defaults = ["implementer", "reviewer"]
    .filter((name) => mapped.every(({ role }) => role !== name))
    .map(
      (name): Role => ({
        role: name,
        from: "default",
        ...defaultTarget(config, name, env),
      }),
    );
  return [...mapped, ...defaults].toSorted((a, b) =>
    a.role.localeCompare(b.role),
  );
}

function folderOf(
  entry: RegisteredFactory,
  config: MachineConfig,
  home: string,
): Folder {
  const inHome = within(home, entry.path);
  if (inHome !== undefined) return { in: "home", path: inHome };
  for (const [repository, checkout] of Object.entries(config.checkouts)) {
    const path = within(checkout, entry.path);
    if (path !== undefined) return { in: "repository", repository, path };
  }
  return { in: "elsewhere" };
}

function factoriesOf(config: MachineConfig, home: string) {
  return config.factories.map((entry) => {
    const factory: DoctorResponse["factories"][number] = {
      id: entry.id,
      name: entry.name,
      folder: folderOf(entry, config, home),
    };
    if (entry.source !== undefined) factory.branch = entry.source.branch;
    const limit =
      config.limits.factories[entry.id] ?? config.limits.factories[entry.name];
    if (limit !== undefined) factory.limit = limit;
    return factory;
  });
}

function delegatesOf(config: MachineConfig): DoctorResponse["delegates"] {
  return Object.entries(config.delegates ?? {}).map(([name, delegate]) => ({
    name,
    gates: (delegate.gates ?? []).map(({ factory, gate, stage, answers }) => ({
      factory,
      gate,
      ...(stage !== undefined && { stage }),
      ...(answers !== undefined && { answers: [...answers] }),
    })),
    accept: (delegate.accept ?? []).map(({ factory }) => factory),
    commands: (delegate.commands ?? []).map(({ factory, commands }) => ({
      factory,
      commands: [...commands],
    })),
  }));
}

/** The runner as `runtime.db` has it; a home nothing ran on has none. */
function runnerOf(ctx: UiContext): DoctorResponse["runner"] {
  const { slots, runtimeProcess } = ctx.home.machine();
  const runner: DoctorResponse["runner"] = {
    alive: runtimeProcess?.alive ?? false,
    slotsUsed: slots.length,
  };
  if (runtimeProcess?.alive === true) {
    runner.pid = runtimeProcess.pid;
    runner.startedAt = new Date(runtimeProcess.startedAt).toISOString();
  }
  return runner;
}

/** What this machine is set up as. */
function setUp(ctx: UiContext): DoctorResponse {
  const { env } = ctx.home;
  const answer: DoctorResponse = {
    now: ctx.nowIso(),
    config: "invalid",
    runtime: {
      version: runtimeVersion(),
      home: (env["OFS_HOME"] ?? "").trim() === "" ? "default" : "OFS_HOME",
    },
    runner: { alive: false, slotsUsed: 0 },
    agents: [],
    roles: [],
    delegates: [],
    factories: [],
  };
  let config: MachineConfig;
  try {
    config = ctx.home.config();
  } catch {
    // What is wrong with the file may quote its lines: `ofs doctor` says it, this answer does not.
    return answer;
  }
  const { harness } = config;
  const known = Object.keys(resolveAdapters(config.adapters).adapters);
  answer.config = "ok";
  answer.runner = runnerOf(ctx);
  answer.harness = {
    type: harness.type,
    source: harness.source,
    usable: harnessProblem(harness, known) === undefined,
  };
  if (harness.by !== undefined) answer.harness.by = harness.by;
  // As the config was read: with the names of the home's env file under the environment's.
  const named = withEnvFile(env);
  answer.agents = agentsOf(config, named);
  answer.roles = rolesOf(config, named);
  answer.otherRoles = defaultTarget(config, "foreman", named);
  answer.limits = { parallelRuns: config.limits.parallelRuns };
  answer.delegates = delegatesOf(config);
  answer.factories = factoriesOf(config, ctx.home.home);
  return answer;
}

/**
 * Refuses a probe that a page of another site made the browser ask for: it could not read the
 * answer, but the agents would be started. A program sends no such header.
 */
function refuseOtherSites(req: IncomingMessage): void {
  const site = req.headers["sec-fetch-site"];
  if (site !== undefined && site !== "same-origin" && site !== "none")
    throw new HttpError(403, "forbidden: a probe from another site's page");
}

async function doctor(ctx: UiContext, probed: boolean) {
  const { checks, leftOut, checkedAt } = await doctorChecks(ctx, probed);
  const machine = bounded(setUp(ctx));
  const answer = { ...machine.setUp, checks, probed, checkedAt };
  const left = leftOut + machine.leftOut;
  return doctorAnswer.parse(left === 0 ? answer : { ...answer, leftOut: left });
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/doctor$/,
    handle: ({ ctx, url, res }) => {
      const probed = url.searchParams.get("probe") === "1";
      if (probed) refuseOtherSites(res.req);
      return doctor(ctx, probed);
    },
  },
];
