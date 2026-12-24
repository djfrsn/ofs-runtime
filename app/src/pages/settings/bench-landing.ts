/** The states of the Landing tab: what a factory's file can say, and that it says nothing. */
import type { LandingResponse } from "../../../../src/ui/server/api/landing-types.ts";
import type { PageState } from "../bench.ts";
import { DOCTOR_PATH, landingPath } from "./reads.ts";
import { SET_UP, SHOP } from "./seed.ts";
import {
  CUSTOM,
  FIX_UNWATCHED,
  LONG_LANDING,
  NOT_KNOWN,
  OWN_CHECK,
  QUEUE,
  REVERT,
  UNREAD,
  UNSAID,
} from "./seed-landing.ts";

const state = (
  name: string,
  landing: LandingResponse | undefined,
  at = "landing",
): PageState => ({
  name,
  at: `settings/${at}`,
  answers: new Map<string, object>([
    [DOCTOR_PATH, SET_UP],
    ...(landing === undefined
      ? []
      : ([[landingPath(SHOP.id), landing]] as const)),
  ]),
});

export const LANDING_STATES: readonly (readonly [string, PageState])[] = [
  ["landing", state("Landing", QUEUE)],
  ["landing-own-check", state("Landing, the factory's own check", OWN_CHECK)],
  [
    "landing-revert",
    state("Landing, both checks and revert first, with a tag", REVERT),
  ],
  ["landing-custom", state("Landing, a script of the team's own", CUSTOM)],
  [
    "landing-unwatched",
    state("Landing, fix forward and nothing that watches", FIX_UNWATCHED),
  ],
  ["landing-unsaid", state("Landing, a file that says none of it", UNSAID)],
  ["landing-not-known", state("Landing, set to what is not known", NOT_KNOWN)],
  ["landing-unread", state("Landing, a file that cannot be read", UNREAD)],
  ["landing-no-answer", state("Landing, the server does not say", undefined)],
  ["one-tag", state("One section: Commit tag", REVERT, "landing/tag")],
  ["long-text-landing", state("Landing, long text", LONG_LANDING)],
];
