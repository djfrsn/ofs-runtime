/**
 * The icon and the hue of a stage, where a worker's stages are listed: what the factory's file
 * chose by name (`x-ofs.ui`, the list in `src/app/stage-looks.ts`), else by what the stage is and
 * by its name, as the Blueprint draws it.
 */
import {
  type StageIcon,
  stageIconOf,
  stageTintOf,
} from "../../../../src/app/stage-looks.ts";
import type { Hue } from "../../kit/diagram.tsx";
import type { IconName } from "../../kit/icon.tsx";
import type { StageData } from "./reads.ts";

interface Look {
  readonly icon: IconName;
  readonly hue: Hue;
}

/** The kit's drawing of each icon a factory may name. */
const ICON_OF = {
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

const BY_NAME: readonly (readonly [RegExp, Look])[] = [
  [/triage/, { icon: "triage", hue: "triage" }],
  [/review/, { icon: "review", hue: "triage" }],
  [/spec|plan|design/, { icon: "spec", hue: "spec" }],
  [/implement|build|fix/, { icon: "implement", hue: "implement" }],
  [/security/, { icon: "security", hue: "security" }],
];

function usualOf(stage: StageData): Look {
  if (stage.kind === "scope") return { icon: "blueprint", hue: "neutral" };
  if (stage.review !== undefined) return { icon: "review", hue: "triage" };
  const name = stage.name.toLowerCase();
  return BY_NAME.find(([word]) => word.test(name))?.[1] ?? NEUTRAL;
}

export function lookOfStage(stage: StageData | undefined): Look {
  if (stage === undefined) return NEUTRAL;
  const usual = usualOf(stage);
  const icon = stageIconOf(stage.icon);
  const tint = stageTintOf(stage.tint);
  return {
    icon: icon === undefined ? usual.icon : ICON_OF[icon],
    hue:
      tint === undefined
        ? usual.hue
        : tint === "neutral"
          ? tint
          : `tile-${tint}`,
  };
}
