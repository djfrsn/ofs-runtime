/**
 * Rule cases: `x-ofs.ui`, the icon and the tint of a stage or a gate in the control room's
 * Blueprint (docs/architecture.md).
 */
import { F, CODE, CHECK, IMPL, type Case } from "./support.js";

export const UI_CASES: Case[] = [
  {
    name: "ui: an icon and a tint of the list",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CODE, "x-ofs", "ui"], { icon: "code", tint: "blue" }),
    expect: [],
  },
  {
    name: "ui: an icon the control room does not have",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "ui"], { icon: "rocket" }),
    expect: [["x-ofs/unknown-icon", F]],
  },
  {
    name: "ui: a tint the control room does not have",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "ui"], { tint: "mauve" }),
    expect: [["x-ofs/unknown-tint", F]],
  },
  {
    name: "ui: an unknown key",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "ui"], { colour: "red" }),
    expect: [["schema/unknown-property", F]],
  },
  {
    name: "ui: on a gate, a tint the control room does not have",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CHECK, "gates", "signoff", "x-ofs", "ui"], {
        icon: "check",
        tint: "mauve",
      }),
    expect: [["x-ofs/unknown-tint", F]],
  },
  {
    name: "ui: not a mapping",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "ui"], "map"),
    expect: [["schema/type", F]],
  },
  {
    name: "ui: on a worker, an icon of its own list and a picture in its folder",
    base: "full",
    mutate: (f) =>
      f
        .set(IMPL, ["x-ofs", "ui"], { icon: "./icon.svg" })
        .write("workers/implementer/icon.svg", "<svg/>")
        .set("workers/reviewer/worker.md", ["x-ofs", "ui"], { icon: "writer" }),
    expect: [],
  },
  {
    name: "ui: on a worker, a stage's icon is none of the list",
    base: "full",
    mutate: (f) => f.set(IMPL, ["x-ofs", "ui"], { icon: "cube" }),
    expect: [["x-ofs/unknown-icon", IMPL]],
  },
  {
    name: "ui: a worker has no tint",
    base: "full",
    mutate: (f) => f.set(IMPL, ["x-ofs", "ui"], { tint: "teal" }),
    expect: [["schema/unknown-property", IMPL]],
  },
];

/** `x-ofs.group`, the name of the group a stage is drawn in. */
export const GROUP_CASES: Case[] = [
  {
    name: "group: a name",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "group"], "Build the change"),
    expect: [],
  },
  {
    name: "group: an empty name",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "group"], " "),
    expect: [["schema/pattern", F]],
  },
  {
    name: "group: not a name",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "group"], ["Build"]),
    expect: [["schema/type", F]],
  },
  {
    name: "group: on a gate, which is in its stage's",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CHECK, "gates", "signoff", "x-ofs", "group"], "Build"),
    expect: [["schema/unknown-property", F]],
  },
];
