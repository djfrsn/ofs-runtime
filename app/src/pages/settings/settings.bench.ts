/** The states of the Settings page, each at `/workbench/shell?state=settings/<id>`. */
import type { DoctorResponse } from "../../../../src/ui/server/api/doctor-types.ts";
import { madeUpContributions, PLUGINS } from "../../contributions/seed.ts";
import type { PageBench, PageState } from "../bench.ts";
import { LANDING_STATES } from "./bench-landing.ts";
import { DOCTOR_PATH, improvePath, sourcePath, tasksPath } from "./reads.ts";
import {
  CHANGES_COUNT,
  CHANGES_SLOTS,
  CHANGES_SOURCE,
  CHECKOUT,
  DELEGATE,
  ON_BRANCH,
  PERSON,
  REFUSES,
  STARTS,
  UNREAD,
} from "./seed-acting.ts";
import {
  CONFIG_INVALID,
  FROM_BRANCH,
  IMPROVE,
  LONG_SLOTS,
  LONG_TEXT,
  NOTHING_SET_UP,
  OWN_SLOTS,
  RUNNER_OFF,
  SET_UP,
  SHOP,
  SLOTS,
  UNREAD_SLOTS,
  WITH_CUSTOM,
} from "./seed.ts";
import { SLOTS_PATH } from "./slots-read.ts";

const state = (
  name: string,
  doctor: DoctorResponse,
  place = "",
  more: readonly (readonly [string, object])[] = [],
): PageState => ({
  name,
  answers: new Map<string, object>([
    [DOCTOR_PATH, doctor],
    [improvePath(SHOP.id), IMPROVE],
    ["/api/session", PERSON],
    [
      SLOTS_PATH,
      doctor.config === "ok" ? SLOTS : { now: doctor.now, factories: [] },
    ],
    [sourcePath(SHOP.id), CHECKOUT],
    [tasksPath(SHOP.id), { now: doctor.now, tasks: [] }],
    ...more,
  ]),
  ...(place !== "" && { at: `settings/${place}` }),
});

/** In a browser where the experimental features are switched on. */
const withExperimental = (page: PageState): PageState => ({
  ...page,
  experimental: true,
});

const FROM_MAIN = [[sourcePath(SHOP.id), ON_BRANCH]] as const;
const NOTICES = "integrations/notifications";
const CUSTOM = [["/api/themes", WITH_CUSTOM]] as const;

export const BENCH: PageBench = new Map([
  ["machine", { ...state("Machine", SET_UP), act: CHANGES_COUNT }],
  [
    "machine-source",
    {
      ...state("Machine, the source can be changed", SET_UP),
      act: CHANGES_SOURCE,
    },
  ],
  [
    "machine-refused",
    { ...state("Machine, a change is refused", SET_UP), act: REFUSES },
  ],
  [
    "machine-delegate",
    state("Machine, for a delegate", SET_UP, "", [["/api/session", DELEGATE]]),
  ],
  [
    "machine-slots",
    {
      ...state("Machine, each factory has its own slots", SET_UP, "", [
        [SLOTS_PATH, OWN_SLOTS],
      ]),
      act: CHANGES_SLOTS,
    },
  ],
  [
    "machine-slots-unread",
    state("Machine, a queue that cannot be read", SET_UP, "", [
      [SLOTS_PATH, UNREAD_SLOTS],
    ]),
  ],
  ["machine-runner-off", state("Machine, the runner not running", RUNNER_OFF)],
  [
    "machine-branch",
    state("Machine, read from a branch", FROM_BRANCH, "", FROM_MAIN),
  ],
  [
    "machine-branch-unread",
    state("Machine, a branch that cannot be read", FROM_BRANCH, "", [
      [sourcePath(SHOP.id), UNREAD],
    ]),
  ],
  ["agents", state("Agents", SET_UP, "agents", [[tasksPath(SHOP.id), STARTS]])],
  ["agents-nothing", state("Agents, nothing set up", NOTHING_SET_UP, "agents")],
  ["gates", state("Gates and autonomy", SET_UP, "gates")],
  [
    "gates-experimental",
    withExperimental(
      state(
        "Gates and autonomy, the experimental features on",
        SET_UP,
        "gates",
      ),
    ),
  ],
  [
    "gates-no-delegate",
    state("Gates and autonomy, no delegate", NOTHING_SET_UP, "gates"),
  ],
  ...LANDING_STATES,
  ["integrations", state("Integrations", SET_UP, "integrations")],
  [
    "integrations-plugins",
    {
      ...state(
        "Integrations, plugins in every state",
        SET_UP,
        "integrations",
        madeUpContributions(SHOP.id),
      ),
      act: { status: 200, says: { changed: true } },
    },
  ],
  [
    "integrations-no-plugin",
    state(
      "Integrations, plugins of the machine and none enabled here",
      SET_UP,
      "integrations",
      madeUpContributions(SHOP.id, {
        plugins: PLUGINS.filter(({ enabled }) => enabled === undefined),
      }),
    ),
  ],
  [
    "notices-on",
    {
      ...state("Notifications, on", SET_UP, NOTICES),
      kept: new Map([["ofs-app-notices", "on"]]),
      notices: { before: "granted" },
    },
  ],
  [
    "notices-denied",
    {
      ...state("Notifications, the browser refuses", SET_UP, NOTICES),
      notices: { before: "default", answer: "denied" },
    },
  ],
  [
    "notices-none",
    {
      ...state("Notifications, a browser without them", SET_UP, NOTICES),
      notices: { before: "none" },
    },
  ],
  ["app", state("App", SET_UP, "app")],
  [
    "app-experimental",
    withExperimental(state("App, the experimental features on", SET_UP, "app")),
  ],
  ["app-custom", state("App, a theme of the person's", SET_UP, "app", CUSTOM)],
  [
    "one-appearance",
    state("One section: Appearance", SET_UP, "app/appearance"),
  ],
  [
    "one-sessions",
    state("One section: Agent sessions", SET_UP, "agents/sessions"),
  ],
  ["one-ci", state("One section: CI", SET_UP, "integrations/ci")],
  [
    "config-invalid",
    state("A machine config that cannot be used", CONFIG_INVALID),
  ],
  [
    "config-invalid-agents",
    state(
      "Agents, a machine config that cannot be used",
      CONFIG_INVALID,
      "agents",
    ),
  ],
  ["long-text", state("Long text", LONG_TEXT, "", [[SLOTS_PATH, LONG_SLOTS]])],
  ["long-text-agents", state("Agents, long text", LONG_TEXT, "agents")],
  [
    "long-text-gates",
    state("Gates and autonomy, long text", LONG_TEXT, "gates"),
  ],
  ["no-such-part", state("A part the settings do not have", SET_UP, "nowhere")],
  [
    "cannot-be-read",
    {
      name: "An answer that cannot be read",
      answers: new Map([[DOCTOR_PATH, {}]]),
    },
  ],
  ["loading", { name: "Loading", server: "not yet" }],
  ["unavailable", { name: "Unavailable", server: "no" }],
]);
