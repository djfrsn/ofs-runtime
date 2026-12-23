/**
 * What a factory's author may choose for a stage, a scope or a gate of the Blueprint: an icon and
 * a tint, by name (`x-ofs.ui`, docs/architecture.md). This is the one list: the validator checks a
 * factory's files against it, the control room's server sends only names that are in it, and the
 * page draws them. It has no import, so that the page's code may hold it.
 */

/** The icons, each named after what it shows. */
export const STAGE_ICONS = [
  "cube",
  "sun",
  "flower",
  "atom",
  "shield",
  "eye",
  "hand",
  "check",
  "lock",
  "search",
  "branch",
  "factory",
  "robot",
  "bolt",
  "pin",
  "chart",
  "trophy",
  "trend",
  "code",
  "tray",
  "plug",
  "send",
  "map",
  "play",
] as const;

/** The tints: the six of a tile, and none. A tint tells stages apart and says nothing by itself. */
export const STAGE_TINTS = [
  "teal",
  "sand",
  "plum",
  "slate",
  "blue",
  "rose",
  "neutral",
] as const;

export type StageIcon = (typeof STAGE_ICONS)[number];
export type StageTint = (typeof STAGE_TINTS)[number];

export const stageIconOf = (name: unknown): StageIcon | undefined =>
  STAGE_ICONS.find((icon) => icon === name);

export const stageTintOf = (name: unknown): StageTint | undefined =>
  STAGE_TINTS.find((tint) => tint === name);
