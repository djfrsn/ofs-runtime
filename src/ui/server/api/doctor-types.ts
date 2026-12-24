/**
 * The answer of `GET /api/doctor` (`doctor.ts`): what the machine config, the names of the
 * environment's variables and the files of the runtime's home say about this machine. The schema
 * is strict and the handler parses its own answer through it, so nothing reaches the page that is
 * not named here: no value of a variable, no credential, and no folder of this machine. The
 * checks of `ofs doctor` are its one free text, which `../doctor-text.ts` clears of them.
 */
import { z } from "zod";

/** The name of a variable of the environment. Never its value. */
const variable = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/);

const credential = z
  .object({
    /** The variable passed to the agent; without one the agent's own sign-in is used. */
    used: variable.optional(),
    /** `used` is a key billed by use, not a subscription. */
    metered: z.boolean(),
    /** Variables that are set and removed before the agent starts. */
    notPassed: z.array(variable),
  })
  .strict();

/**
 * The default model of each kind of role on an agent; one left out is the agent's own default.
 * When a variable names the model of all of them, its name stands for them: `by`.
 */
const models = z
  .object({
    by: variable.optional(),
    implementer: z.string().optional(),
    reviewer: z.string().optional(),
    other: z.string().optional(),
  })
  .strict();

const agent = z
  .object({
    /** The adapter's name: `claude-code`, `codex`, `opencode`, or one the config adds. */
    type: z.string(),
    /** Its program is on this machine. Whether it is signed in only a probe can say (`checks`). */
    program: z.boolean(),
    /** Workers that name no agent run on it. */
    chosen: z.boolean(),
    /** A variable says it is set up, its program is here and it has a model. */
    setUp: z.boolean(),
    /** Of a built-in agent only. */
    credential: credential.optional(),
    models: models.optional(),
  })
  .strict();

const target = z
  .object({
    adapter: z.string(),
    /** Left out: the agent's own default, or the model the variable `modelBy` names. */
    model: z.string().optional(),
    modelBy: variable.optional(),
    reasoningLevel: z.string().optional(),
  })
  .strict();

const role = target
  .extend({
    role: z.string(),
    /** `config`: the machine config maps it. `default`: nobody mapped it. */
    from: z.enum(["config", "default"]),
    /** The model of a high-risk review. */
    escalation: z
      .object({ adapter: z.string().optional(), model: z.string() })
      .strict()
      .optional(),
    /** More reviewers, of which a review uses the most independent one. */
    candidates: z.array(target).optional(),
  })
  .strict();

const delegate = z
  .object({
    name: z.string(),
    gates: z.array(
      z
        .object({
          factory: z.string(),
          gate: z.string(),
          stage: z.string().optional(),
          answers: z.array(z.string()).optional(),
        })
        .strict(),
    ),
    /** The factories whose changed files it may accept for a task. */
    accept: z.array(z.string()),
    /** The commands it may run for the tasks of a factory (`--as`), one entry for each rule. */
    commands: z.array(
      z.object({ factory: z.string(), commands: z.array(z.string()) }).strict(),
    ),
  })
  .strict();

/**
 * Where a registered factory's folder is, without a folder of this machine: under the runtime's
 * home, in the checkout of a repository the config maps, or elsewhere, which is all that is said.
 */
const folder = z.discriminatedUnion("in", [
  z.object({ in: z.literal("home"), path: z.string() }).strict(),
  z
    .object({
      in: z.literal("repository"),
      /** `owner/name`, or `forge:owner/name`, as the config maps it. */
      repository: z.string(),
      /** From the checkout's root; empty when the factory is the root. */
      path: z.string(),
    })
    .strict(),
  z.object({ in: z.literal("elsewhere") }).strict(),
]);

const factory = z
  .object({
    id: z.string(),
    name: z.string(),
    /** What new tasks read its files from: a branch, or without one the working tree. */
    branch: z.string().optional(),
    folder,
    /** Its own share of the tasks at once, when the config gives it one. */
    limit: z.number().optional(),
  })
  .strict();

/** What the machine is set up as. */
export const machineSetUp = z
  .object({
    now: z.string(),
    /** `invalid`: `config.yaml` cannot be used; `ofs doctor` says why. The lists are then empty. */
    config: z.enum(["ok", "invalid"]),
    runtime: z
      .object({
        version: z.string(),
        /** Whether `OFS_HOME` chose the runtime's home. The folder itself is never named. */
        home: z.enum(["OFS_HOME", "default"]),
      })
      .strict(),
    runner: z
      .object({
        alive: z.boolean(),
        pid: z.number().optional(),
        startedAt: z.string().optional(),
        /** Tasks that run now. */
        slotsUsed: z.number(),
      })
      .strict(),
    /** How the agent of workers that name none was chosen; `by` is a variable's name. */
    harness: z
      .object({
        type: z.string(),
        source: z.enum(["configured", "env", "detected", "default"]),
        by: variable.optional(),
        usable: z.boolean(),
      })
      .strict()
      .optional(),
    agents: z.array(agent),
    roles: z.array(role),
    /** What a role nobody mapped runs on, other than the two above. */
    otherRoles: target.optional(),
    limits: z.object({ parallelRuns: z.number() }).strict().optional(),
    delegates: z.array(delegate),
    factories: z.array(factory),
  })
  .strict();

/** One check of `ofs doctor`. */
const check = z
  .object({
    name: z.string(),
    state: z.enum(["ok", "warn", "fail"]),
    /** What it found, on one line. */
    message: z.string(),
    /** What to do about it, when the doctor says so. */
    fix: z.string().optional(),
  })
  .strict();

export const doctorAnswer = machineSetUp
  .extend({
    checks: z.array(check),
    /** `?probe=1` was given: the checks that sign in or ask a host were run too. */
    probed: z.boolean(),
    /** When the checks were made: they are kept for a short time. The rest is as of `now`. */
    checkedAt: z.string(),
    /** How many entries of this answer's lists were left out to keep it small, when any was. */
    leftOut: z.number().optional(),
  })
  .strict();

/** What the machine is set up as: the answer without the checks. */
export type DoctorResponse = z.infer<typeof machineSetUp>;
export type DoctorCheckView = z.infer<typeof check>;
