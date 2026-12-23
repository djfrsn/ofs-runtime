/**
 * GitHub, by GitHub: the base colours of Primer, its design system, from
 * `src/tokens/base/color/light/light.json5` and `dark/dark.json5` of github.com/primer/primitives
 * (read 2026-12-23). MIT licence, copyright 2018 GitHub Inc. The scales have no teal: their green
 * and their blue, half each.
 */
import { mix } from "./colour.ts";
import type { Palette } from "./roles.ts";

export const GITHUB: Palette = {
  id: "github",
  source:
    "GitHub's Primer colours by GitHub (github.com/primer/primitives), MIT licence.",
  light: {
    window: "#ffffff", // neutral 0
    sidebar: "#f6f8fa", // neutral 1
    canvas: "#eff2f5", // neutral 2
    hover: "#eff2f5",
    active: "#e0e6eb", // neutral 4
    line: "#d1d9e0", // neutral 6
    ink: "#1f2328", // neutral 13
    body: "#25292e", // neutral 12
    sub: "#59636e", // neutral 9
    faint: "#818b98", // neutral 8
    accent: "#0969da", // blue 5
    red: "#cf222e", // red 5
    green: "#1a7f37", // green 5
    yellow: "#bf8700", // yellow 4
    blue: "#0969da",
    purple: "#8250df", // purple 5
    orange: "#bc4c00", // orange 5
    pink: "#bf3989", // pink 5
    teal: mix("#1a7f37", "#0969da", 0.5),
  },
  dark: {
    window: "#0d1117", // neutral 1
    card: "#151b23", // neutral 2
    sidebar: "#010409", // neutral 0
    canvas: "#010409",
    hover: "#212830", // neutral 3
    active: "#2a313c", // neutral 5
    line: "#3d444d", // neutral 7
    ink: "#f0f6fc", // neutral 12
    body: "#d1d7e0", // neutral 11
    sub: "#9198a1", // neutral 9
    faint: "#656c76", // neutral 8
    accent: "#58a6ff", // blue 3
    red: "#ff7b72", // red 3
    green: "#3fb950", // green 3
    yellow: "#d29922", // yellow 3
    blue: "#58a6ff",
    purple: "#be8fff", // purple 3
    orange: "#f0883e", // orange 3
    pink: "#f778ba", // pink 3
    teal: mix("#3fb950", "#58a6ff", 0.5),
  },
};
