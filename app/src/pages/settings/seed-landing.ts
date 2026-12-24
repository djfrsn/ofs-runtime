/** Made-up answers of the landing route for the Landing tab, one for each state. Every name is made up. */
import type { LandingResponse } from "../../../../src/ui/server/api/landing-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import { UNBROKEN } from "../../kit/samples.ts";
import { SHOP } from "./seed.ts";

const ON = { automation: "self-healing", on: true };

/** A file that says none of it. */
export const UNSAID: LandingResponse = {
  now: minutesAgo(0),
  factory: SHOP,
  repositories: ["shop-web", "shop-api", "shop-docs"],
  defaultTag: "ofs-task",
};

export const QUEUE: LandingResponse = {
  ...UNSAID,
  base: "main",
  lands: { by: "queue", line: 42 },
  early: { wait: false, line: 71 },
  red: { does: "ask", script: "land/strategy.mjs", line: 96, watch: ON },
};

export const OWN_CHECK: LandingResponse = {
  ...QUEUE,
  lands: { by: "direct", line: 42 },
};

export const REVERT: LandingResponse = {
  ...OWN_CHECK,
  early: { wait: true, line: 58 },
  red: {
    does: "revert",
    script: "land/strategy.revert-first.mjs",
    line: 96,
    watch: ON,
  },
  tag: { tag: "shop-task", line: 12 },
};

/** The two ways of landing the design does not draw, on a branch of another name. */
export const CUSTOM: LandingResponse = {
  ...REVERT,
  base: "trunk",
  lands: { by: "merge", line: 42 },
  red: {
    does: "custom",
    script: "land/on-red-main.mjs",
    line: 96,
    watch: ON,
  },
};

export const FIX_UNWATCHED: LandingResponse = {
  ...REVERT,
  lands: { by: "person", line: 42 },
  red: {
    does: "fix",
    script: "land/strategy.fix-first.mjs",
    line: 96,
    watch: { ...ON, on: false },
  },
};

/** Each is set, to something that is not known here. */
export const NOT_KNOWN: LandingResponse = {
  ...UNSAID,
  lands: { line: 42 },
  red: { script: "away.mjs" },
  tag: { line: 12 },
};

export const UNREAD: LandingResponse = {
  ...UNSAID,
  repositories: [],
  problem: "factory.yaml cannot be read",
};

export const LONG_LANDING: LandingResponse = {
  ...CUSTOM,
  repositories: [UNBROKEN, UNBROKEN],
  base: UNBROKEN,
  red: {
    does: "custom",
    script: `land/${UNBROKEN}.mjs`,
    line: 100_096,
    watch: { automation: UNBROKEN, on: false },
  },
  tag: { tag: UNBROKEN, line: 12 },
};
