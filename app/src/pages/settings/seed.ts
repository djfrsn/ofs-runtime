/** Made-up answers of the server for the Settings page, one for each state. Every name is made up. */
import type { DoctorResponse } from "../../../../src/ui/server/api/doctor-types.ts";
import type { SlotsResponse } from "../../../../src/ui/server/api/slots-types.ts";
import { madeUpId, minutesAgo } from "../../data/made-up.ts";
import { UNBROKEN } from "../../kit/samples.ts";

/** The factory the made-up server opens a page of. */
export const SHOP = { id: madeUpId("storefront", 0), name: "storefront" };
const DOCS = { id: madeUpId("docs-site", 1), name: "docs-site" };
const TRAIN = { id: madeUpId("release-train", 2), name: "release-train" };

const AGENTS: DoctorResponse["agents"] = [
  {
    type: "claude-code",
    program: true,
    chosen: true,
    setUp: true,
    credential: {
      used: "CLAUDE_CODE_OAUTH_TOKEN",
      metered: false,
      notPassed: ["ANTHROPIC_API_KEY"],
    },
    models: {
      implementer: "claude-opus-5-6",
      reviewer: "claude-sonnet-5-5",
      other: "claude-sonnet-5-5",
    },
  },
  {
    type: "codex",
    program: true,
    chosen: false,
    setUp: true,
    credential: { used: "CODEX_API_KEY", metered: true, notPassed: [] },
    models: { by: "OFS_CODEX_MODEL" },
  },
  {
    type: "opencode",
    program: false,
    chosen: false,
    setUp: false,
    credential: { metered: false, notPassed: [] },
  },
];

export const SET_UP: DoctorResponse = {
  now: minutesAgo(0),
  config: "ok",
  runtime: { version: "0.2.5", home: "default" },
  runner: {
    alive: true,
    pid: 48_213,
    startedAt: minutesAgo(192),
    slotsUsed: 2,
  },
  harness: {
    type: "claude-code",
    source: "detected",
    by: "CLAUDE_CODE_OAUTH_TOKEN",
    usable: true,
  },
  agents: AGENTS,
  roles: [
    {
      role: "implementer",
      from: "config",
      adapter: "claude-code",
      model: "claude-opus-5-6",
    },
    {
      role: "reviewer",
      from: "config",
      adapter: "codex",
      model: "model-review",
      reasoningLevel: "high",
      escalation: { model: "model-review-max" },
      candidates: [{ adapter: "claude-code", model: "claude-sonnet-5-5" }],
    },
  ],
  otherRoles: { adapter: "claude-code", model: "claude-sonnet-5-5" },
  limits: { parallelRuns: 2 },
  delegates: [
    {
      name: "release-desk-bot",
      gates: [{ factory: "storefront", gate: "ship", answers: ["approve"] }],
      accept: ["storefront"],
      commands: [{ factory: "storefront", commands: ["retry", "say"] }],
    },
  ],
  factories: [
    { ...SHOP, folder: { in: "home", path: "storefront/factory" } },
    {
      ...DOCS,
      branch: "origin/main",
      folder: {
        in: "repository",
        repository: "example-org/docs-site",
        path: "factory",
      },
      limit: 1,
    },
    { ...TRAIN, folder: { in: "elsewhere" } },
  ],
};

export const RUNNER_OFF: DoctorResponse = {
  ...SET_UP,
  runtime: { version: "0.2.5", home: "OFS_HOME" },
  runner: { alive: false, slotsUsed: 0 },
};

/** The factory of the page is read from a branch. */
export const FROM_BRANCH: DoctorResponse = {
  ...SET_UP,
  factories: SET_UP.factories.map((factory) =>
    factory.id === SHOP.id
      ? {
          ...SHOP,
          branch: "origin/main",
          folder: {
            in: "repository",
            repository: "example-org/storefront",
            path: "",
          },
        }
      : factory,
  ),
};

/** A new machine: nothing found set up, no role mapped, no delegate. */
export const NOTHING_SET_UP: DoctorResponse = {
  ...SET_UP,
  runner: { alive: false, slotsUsed: 0 },
  harness: { type: "claude-code", source: "default", usable: false },
  agents: AGENTS.map((agent) => ({
    type: agent.type,
    program: false,
    chosen: agent.chosen,
    setUp: false,
    credential: { metered: false, notPassed: [] },
  })),
  roles: [
    { role: "implementer", from: "default", adapter: "claude-code" },
    { role: "reviewer", from: "default", adapter: "claude-code" },
  ],
  otherRoles: { adapter: "claude-code" },
  delegates: [],
  factories: [{ ...SHOP, folder: { in: "elsewhere" } }],
};

export const CONFIG_INVALID: DoctorResponse = {
  now: minutesAgo(0),
  config: "invalid",
  runtime: { version: "0.2.5", home: "default" },
  runner: { alive: false, slotsUsed: 0 },
  agents: [],
  roles: [],
  delegates: [],
  factories: [],
};

export const LONG_TEXT: DoctorResponse = {
  ...SET_UP,
  agents: [
    ...AGENTS,
    { type: UNBROKEN, program: true, chosen: false, setUp: false },
  ],
  roles: [
    {
      role: UNBROKEN,
      from: "config",
      adapter: UNBROKEN,
      model: UNBROKEN,
      reasoningLevel: "high",
    },
  ],
  delegates: [
    {
      name: UNBROKEN,
      gates: [{ factory: UNBROKEN, gate: UNBROKEN, stage: UNBROKEN }],
      accept: [UNBROKEN],
      commands: [{ factory: UNBROKEN, commands: ["retry", "cancel"] }],
    },
  ],
  factories: [
    { ...SHOP, folder: { in: "home", path: `${UNBROKEN}/${UNBROKEN}` } },
    {
      id: madeUpId("long", 3),
      name: UNBROKEN,
      branch: UNBROKEN,
      folder: { in: "repository", repository: UNBROKEN, path: UNBROKEN },
    },
  ],
};

/** One factory has a number of slots of its own, and two share what the machine's config says. */
export const SLOTS: SlotsResponse = {
  now: minutesAgo(0),
  factories: [
    { ...SHOP, running: 1, slots: 2, own: false, reserved: 0, version: 4 },
    { ...DOCS, running: 0, slots: 1, own: false, reserved: 0, version: 0 },
    { ...TRAIN, running: 1, slots: 3, own: true, reserved: 1, version: 9 },
  ],
  total: 5,
};

/** The queue of one cannot be read. */
export const UNREAD_SLOTS: SlotsResponse = {
  ...SLOTS,
  factories: SLOTS.factories.slice(0, 2),
  unreadable: [TRAIN],
};

/** Each has its own, so none shares what the machine's config says. */
export const OWN_SLOTS: SlotsResponse = {
  ...SLOTS,
  factories: SLOTS.factories.map((one) => ({ ...one, own: true })),
  total: 6,
};

export const LONG_SLOTS: SlotsResponse = {
  ...SLOTS,
  factories: [
    ...SLOTS.factories,
    {
      id: madeUpId("long", 3),
      name: UNBROKEN,
      running: 11,
      slots: 12,
      own: false,
      reserved: 0,
      version: 1,
    },
  ],
  total: 15,
};

/** `/api/themes` of a server that was given a file of the person's colours. */
export const WITH_CUSTOM = {
  themes: [
    { id: "default", label: "Default" },
    { id: "custom", label: "Harvest" },
  ],
  default: "custom",
};

/** `/api/improve` as far as the page reads it. */
export const IMPROVE = {
  settings: { minSignals: 3, minTasks: 2 },
  proposals: [],
};
