/**
 * The icon and the hue of each thing of a blueprint. The factory's file may choose them by name
 * (`x-ofs.ui`, the list in `src/app/stage-looks.ts`); each key by itself: what the file leaves
 * out, or names wrongly, is chosen as before, by what the thing is and by a stage's name.
 */
import {
  type StageIcon,
  type StageTint,
  stageIconOf,
  stageTintOf,
} from "../../../../src/app/stage-looks.ts";
import type { Hue } from "../../kit/diagram.tsx";
import type { IconName } from "../../kit/icon.tsx";
import type { DrawnNode } from "./layout/geometry.ts";
import type { BlueprintData, StageData } from "./reads.ts";

export interface Look {
  readonly icon: IconName;
  readonly hue: Hue;
}

/** The kit's drawing of each icon a factory may name. */
export const ICON_OF = {
  cube: "stage",
  sun: "triage",
  flower: "spec",
  atom: "implement",
  shield: "security",
  eye: "review",
  hand: "gate",
  check: "check",
  lock: "lock",
  search: "search",
  branch: "branch",
  factory: "factory",
  robot: "worker",
  bolt: "automations",
  pin: "scorers",
  chart: "metrics",
  trophy: "benchmarks",
  trend: "improvement",
  code: "code",
  tray: "inbox",
  plug: "plugin",
  send: "transition",
  map: "map",
  play: "tasks",
} as const satisfies Record<StageIcon, IconName>;

const NEUTRAL: Look = { icon: "stage", hue: "neutral" };
const GATE: Look = { icon: "gate", hue: "gate" };

/** The design's stages by name; a hue tells kinds of stage apart and says nothing by itself. */
const BY_NAME: readonly (readonly [RegExp, Look])[] = [
  [/triage/, { icon: "triage", hue: "triage" }],
  [/review/, { icon: "review", hue: "triage" }],
  [/spec|plan|design/, { icon: "spec", hue: "spec" }],
  [/implement|build|fix/, { icon: "implement", hue: "implement" }],
  [/security/, { icon: "security", hue: "security" }],
];

/** What the file chose, over what the thing would have without it. */
interface Chosen {
  readonly icon?: string | undefined;
  readonly tint?: string | undefined;
}

function chosenOver(usual: Look, chosen: Chosen): Look {
  const icon = stageIconOf(chosen.icon);
  return {
    icon: icon === undefined ? usual.icon : ICON_OF[icon],
    hue: hueOf(stageTintOf(chosen.tint)) ?? usual.hue,
  };
}

/** The kit's hue of a tint: the six are a tile's, named as their tokens are. */
function hueOf(tint: StageTint | undefined): Hue | undefined {
  if (tint === undefined || tint === "neutral") return tint;
  return `tile-${tint}`;
}

function usualOf(stage: StageData): Look {
  if (stage.kind === "scope") return { icon: "blueprint", hue: "neutral" };
  if (stage.review !== undefined) return { icon: "review", hue: "triage" };
  const name = stage.name.toLowerCase();
  return BY_NAME.find(([word]) => word.test(name))?.[1] ?? NEUTRAL;
}

export const lookOfStage = (stage: StageData | undefined): Look =>
  stage === undefined ? NEUTRAL : chosenOver(usualOf(stage), stage);

export const lookOfGate = (gate: Chosen | undefined): Look =>
  chosenOver(GATE, gate ?? {});

export function lookOf(
  node: Pick<DrawnNode, "kind" | "stage" | "gate">,
  blueprint: BlueprintData,
): Look {
  const stage = blueprint.stages.find((s) => s.name === node.stage);
  switch (node.kind) {
    case "start":
      return { icon: "start", hue: "neutral" };
    case "end":
      return { icon: "end", hue: "ok" };
    case "gate":
      return lookOfGate(stage?.gates.find((g) => g.name === node.gate));
    default:
      return lookOfStage(stage);
  }
}

/** The names of a stage's icon and tint, and whether its file chose them: the panel's row. */
interface LookWords {
  readonly name: string;
  readonly from: string;
}

export function lookWords(stage: StageData): LookWords {
  const icon = stageIconOf(stage.icon);
  const tint = stageTintOf(stage.tint);
  if (icon === undefined && tint === undefined)
    return { name: "Not chosen", from: "By what the stage is and its name" };
  const name = [icon, tint].filter((word) => word !== undefined).join(" · ");
  return { name, from: "Chosen in the factory's file" };
}
