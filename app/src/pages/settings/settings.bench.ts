/** The states of the Settings page, each at `/workbench/shell?state=settings/<id>`. */
import type { DoctorResponse } from "../../../../src/ui/server/api/doctor-types.ts";
import { madeUpContributions, PLUGINS } from "../../contributions/seed.ts";
import type { PageBench, PageState } from "../bench.ts";
import { LANDING_STATES } from "./bench-landing.ts";
import { DOCTOR_PATH, improvePath } from "./reads.ts";
import {
  CONFIG_INVALID,
  FROM_BRANCH,
  IMPROVE,
  LONG_TEXT,
  NOTHING_SET_UP,
  RUNNER_OFF,
  SET_UP,
  SHOP,
  WITH_CUSTOM,
} from "./seed.ts";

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
    ...more,
  ]),
  ...(place !== "" && { at: `settings/${place}` }),
});

const CUSTOM = [["/api/themes", WITH_CUSTOM]] as const;

export const BENCH: PageBench = new Map([
  ["machine", state("Machine", SET_UP)],
  ["machine-runner-off", state("Machine, the runner not running", RUNNER_OFF)],
  ["machine-branch", state("Machine, read from a branch", FROM_BRANCH)],
  ["agents", state("Agents", SET_UP, "agents")],
  ["agents-nothing", state("Agents, nothing set up", NOTHING_SET_UP, "agents")],
  ["gates", state("Gates and autonomy", SET_UP, "gates")],
  [
    "gates-no-delegate",
    state("Gates and autonomy, no delegate", NOTHING_SET_UP, "gates"),
  ],
  ...LANDING_STATES,
  ["integrations", state("Integrations", SET_UP, "integrations")],
  [
    "integrations-plugins",
    state(
      "Integrations, plugins in every state",
      SET_UP,
      "integrations",
      madeUpContributions(SHOP.id),
    ),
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
  ["app", state("App", SET_UP, "app")],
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
  ["long-text", state("Long text", LONG_TEXT)],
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
