/**
 * Rule cases: `x-ofs.ui`, the icon and the tint of a stage or a gate in the control room's
 * Blueprint (docs/architecture.md).
 */
import { F, CODE, CHECK, type Case } from "./support.js";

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
];
