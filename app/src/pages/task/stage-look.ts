/**
 * How a stage is drawn before its name: the rule of the Blueprint page, by the stage's name. A
 * factory's file will say it itself (an icon and a tint for each stage); this is the one place that
 * will read them.
 */
import type { StageLook } from "../../kit/stage-list.tsx";

const REVIEW: StageLook = { icon: "eye", hue: "triage" };

const LOOKS: readonly (readonly [RegExp, StageLook])[] = [
  [/triage/, { icon: "triage", hue: "triage" }],
  [/review/, REVIEW],
  [/spec|plan|design/, { icon: "spec", hue: "spec" }],
  [/implement|build|fix/, { icon: "implement", hue: "implement" }],
  [/security/, { icon: "security", hue: "security" }],
];

const ANY: StageLook = { icon: "stage", hue: "neutral" };

/**
 * A stage of a known kind has that kind's icon and hue, and any other the cube on a neutral tile.
 * One a review was recorded in is a review, whatever its name.
 */
export const stageLook = (name: string, reviewed = false): StageLook =>
  reviewed
    ? REVIEW
    : (LOOKS.find(([kind]) => kind.test(name.toLowerCase()))?.[1] ?? ANY);
