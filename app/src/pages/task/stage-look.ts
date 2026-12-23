/**
 * How a stage is drawn before its name: the rule of the Blueprint page, by the stage's name. A
 * factory's file will say it itself (an icon and a tint for each stage); this is the one place that
 * will read them.
 */
import type { StageLook } from "../../kit/stage-list.tsx";

const LOOKS: readonly (readonly [RegExp, StageLook])[] = [
  [/triage/, { icon: "triage", hue: "triage" }],
  [/review/, { icon: "triage", hue: "triage" }],
  [/spec|plan|design/, { icon: "spec", hue: "spec" }],
  [/implement|build|fix/, { icon: "implement", hue: "implement" }],
  [/security/, { icon: "security", hue: "security" }],
];

const ANY: StageLook = { icon: "stage", hue: "neutral" };

/** A stage of a known kind has that kind's icon and hue, and any other the cube on a neutral tile. */
export const stageLook = (name: string): StageLook =>
  LOOKS.find(([kind]) => kind.test(name.toLowerCase()))?.[1] ?? ANY;
