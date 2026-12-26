/**
 * Made-up answers for what the Settings page changes: who acts, where the factory is read from,
 * the tasks agent sessions started, and what the server says of a change. Every name is made up.
 */
import { OPEN_CONFIG } from "../../../../src/app/act-settings.ts";
import type { DoctorResponse } from "../../../../src/ui/server/api/doctor-types.ts";
import type { FactorySourceResponse } from "../../../../src/ui/server/api/factory-source-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import type { MadeUpAct } from "../bench.ts";
import { DOCTOR_PATH } from "./reads.ts";
import { FROM_BRANCH, OWN_SLOTS, SET_UP, SHOP } from "./seed.ts";
import { SLOTS_PATH } from "./slots-read.ts";

const MAY = { may: true };

export const PERSON = {
  acts: { kind: "person", name: "sam" },
  start: MAY,
  token: "made-up",
};

export const DELEGATE = {
  acts: { kind: "delegate", name: "release-desk-bot" },
  start: MAY,
  token: "made-up",
};

const read = {
  now: minutesAgo(0),
  factory: SHOP,
};

export const CHECKOUT: FactorySourceResponse = {
  ...read,
  source: "checkout",
  branch: "try-new-prompts",
  commit: "4be1f09c7d2a4be1f09c7d2a4be1f09c7d2a4be1",
  uncommitted: true,
  turn: {
    stallSeconds: 1800,
    stallSet: false,
    stages: [{ stage: "fix-tests", stallSeconds: 300, maxSeconds: 600 }],
  },
};

export const ON_BRANCH: FactorySourceResponse = {
  ...read,
  source: "branch",
  branch: "origin/main",
  commit: "91c0de55aa0391c0de55aa0391c0de55aa0391c0",
  turn: { stallSeconds: 900, stallSet: true, maxSeconds: 5400, stages: [] },
};

export const UNREAD: FactorySourceResponse = {
  ...read,
  source: "branch",
  branch: "origin/main",
  problem: "factory.yaml cannot be read on the branch origin/main",
};

const agent = (name: string, via: string, kind = "agent") => ({
  kind: "manual",
  by: { kind, name, via },
});

/** Seven tasks agents started, one a person did and one an automation did. */
export const STARTS = {
  now: minutesAgo(0),
  tasks: [
    ["checkout-limits", 24, agent("agent", "mcp")],
    ["by-hand", 30, agent("sam", "control-room", "person")],
    ["search-index", 95, agent("release-desk-bot", "cli", "delegate")],
    ["nightly", 200, { kind: "trigger", automation: "nightly", key: "n-1" }],
    ["gift-message", 60 * 5, agent("agent", "mcp")],
    ["tax-rounding", 60 * 26, agent("agent", "mcp")],
    ["empty-cart", 60 * 50, agent("agent", "cli")],
    ["old-one", 60 * 80, agent("agent", "mcp")],
    ["older-one", 60 * 90, agent("agent", "mcp")],
  ].map(([name, age, startedBy], at) => ({
    id: `t-start${at}`,
    ...(at !== 4 && { name }),
    title: `Do the work of ${String(name)}`,
    createdAt: minutesAgo(Number(age)),
    startedBy,
  })),
};

const THREE_AT_ONCE: DoctorResponse = {
  ...SET_UP,
  limits: { parallelRuns: 3 },
};

const changes = (doctor: DoctorResponse): MadeUpAct => ({
  status: 200,
  says: { changed: true },
  after: { task: "", answers: new Map([[DOCTOR_PATH, doctor]]) },
});

/** The server changes how many tasks run at once: three from then on. */
export const CHANGES_COUNT = changes(THREE_AT_ONCE);
/** The server changes where the factory is read from: a branch from then on. */
export const CHANGES_SOURCE = changes(FROM_BRANCH);

/** The server changes the slots of the first factory: three from then on, and one more in all. */
export const CHANGES_SLOTS: MadeUpAct = {
  status: 200,
  says: { version: 5, change: 5, summary: "done", moved: [], notes: [] },
  after: {
    task: "",
    answers: new Map([
      [
        SLOTS_PATH,
        {
          ...OWN_SLOTS,
          factories: OWN_SLOTS.factories.map((one) =>
            one.id === SHOP.id ? { ...one, slots: 3, version: 5 } : one,
          ),
          total: 7,
        },
      ],
    ]),
  },
};

export const REFUSES: MadeUpAct = {
  status: 422,
  says: {
    error:
      "config.yaml is written in a form in which the runtime cannot change this one setting and keep the rest as it is (an alias, for example); change it by hand",
    command: OPEN_CONFIG,
  },
};
