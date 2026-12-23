/**
 * Rosé Pine, by the Rosé Pine project: Dawn for light and the main variant for dark, from
 * `palette.json` of github.com/rose-pine/palette (read 2026-12-23). MIT licence, copyright
 * mvllow. The palette has no green, no blue and no orange of those names: what is done takes its
 * foam, what runs its pine, and its rose stands where an orange does. Its love is both the red
 * and the pink.
 */
import type { Palette } from "./roles.ts";

export const ROSE_PINE: Palette = {
  id: "rose-pine",
  source:
    "Rosé Pine by the Rosé Pine project (github.com/rose-pine/palette), MIT licence.",
  light: {
    window: "#faf4ed", // base
    card: "#fffaf3", // surface
    sidebar: "#f2e9e1", // overlay
    canvas: "#f2e9e1",
    ink: "#464261", // text
    sub: "#797593", // subtle
    faint: "#9893a5", // muted
    accent: "#907aa9", // iris
    red: "#b4637a", // love
    green: "#56949f", // foam
    yellow: "#ea9d34", // gold
    blue: "#286983", // pine
    purple: "#907aa9",
    orange: "#d7827e", // rose
    pink: "#b4637a",
    teal: "#56949f",
  },
  dark: {
    window: "#191724", // base
    card: "#1f1d2e", // surface
    sidebar: "#191724",
    hover: "#26233a", // overlay
    ink: "#e0def4", // text
    sub: "#908caa", // subtle
    faint: "#6e6a86", // muted
    accent: "#c4a7e7", // iris
    red: "#eb6f92", // love
    green: "#9ccfd8", // foam
    yellow: "#f6c177", // gold
    blue: "#31748f", // pine
    purple: "#c4a7e7",
    orange: "#ebbcba", // rose
    pink: "#eb6f92",
    teal: "#9ccfd8",
  },
};
