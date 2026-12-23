/**
 * Gruvbox, by Pavel Pertsev: its dark and its light mode, from `colors/gruvbox.vim` of
 * github.com/morhetz/gruvbox (read 2026-12-23). MIT/X11 licence, as its README says. Dark takes
 * the bright hues and light the faded ones, as the scheme does. The palette has no pink: its red
 * and its purple, half each.
 */
import { mix } from "./colour.ts";
import type { Palette } from "./roles.ts";

export const GRUVBOX: Palette = {
  id: "gruvbox",
  source:
    "Gruvbox by Pavel Pertsev (github.com/morhetz/gruvbox), MIT/X11 licence.",
  light: {
    window: "#fbf1c7", // light0
    card: "#f9f5d7", // light0_hard
    sidebar: "#f2e5bc", // light0_soft
    canvas: "#ebdbb2", // light1
    active: "#d5c4a1", // light2
    line: "#d5c4a1",
    ink: "#282828", // dark0
    body: "#3c3836", // dark1
    sub: "#665c54", // dark3
    faint: "#a89984", // light4
    accent: "#076678", // faded_blue
    red: "#9d0006",
    green: "#79740e",
    yellow: "#b57614",
    blue: "#076678",
    purple: "#8f3f71",
    orange: "#af3a03",
    pink: mix("#9d0006", "#8f3f71", 0.5),
    teal: "#427b58", // faded_aqua
  },
  dark: {
    window: "#282828", // dark0
    card: "#32302f", // dark0_soft
    sidebar: "#1d2021", // dark0_hard
    canvas: "#1d2021",
    hover: "#3c3836", // dark1
    active: "#504945", // dark2
    line: "#504945",
    ink: "#fbf1c7", // light0
    body: "#ebdbb2", // light1
    sub: "#a89984", // light4
    faint: "#7c6f64", // dark4
    accent: "#83a598", // bright_blue
    red: "#fb4934",
    green: "#b8bb26",
    yellow: "#fabd2f",
    blue: "#83a598",
    purple: "#d3869b",
    orange: "#fe8019",
    pink: mix("#fb4934", "#d3869b", 0.5),
    teal: "#8ec07c", // bright_aqua
  },
};
