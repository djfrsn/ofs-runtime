/**
 * Catppuccin, by the Catppuccin project: Latte for light and Mocha for dark, from `palette.json`
 * of github.com/catppuccin/palette (read 2026-12-23). MIT licence, copyright 2021 Catppuccin.
 */
import type { Palette } from "./roles.ts";

export const CATPPUCCIN: Palette = {
  id: "catppuccin",
  source:
    "Catppuccin Latte and Mocha by Catppuccin (github.com/catppuccin/palette), MIT licence.",
  light: {
    window: "#eff1f5", // base
    sidebar: "#e6e9ef", // mantle
    canvas: "#dce0e8", // crust
    active: "#ccd0da", // surface0
    line: "#ccd0da",
    ink: "#4c4f69", // text
    body: "#5c5f77", // subtext1
    sub: "#6c6f85", // subtext0
    faint: "#9ca0b0", // overlay0
    accent: "#1e66f5", // blue
    red: "#d20f39",
    green: "#40a02b",
    yellow: "#df8e1d",
    blue: "#1e66f5",
    purple: "#8839ef", // mauve
    orange: "#fe640b", // peach
    pink: "#ea76cb",
    teal: "#179299",
  },
  dark: {
    window: "#1e1e2e", // base
    sidebar: "#181825", // mantle
    canvas: "#11111b", // crust
    hover: "#313244", // surface0
    active: "#45475a", // surface1
    line: "#45475a",
    ink: "#cdd6f4", // text
    body: "#bac2de", // subtext1
    sub: "#a6adc8", // subtext0
    faint: "#6c7086", // overlay0
    accent: "#89b4fa", // blue
    red: "#f38ba8",
    green: "#a6e3a1",
    yellow: "#f9e2af",
    blue: "#89b4fa",
    purple: "#cba6f7", // mauve
    orange: "#fab387", // peach
    pink: "#f5c2e7",
    teal: "#94e2d5",
  },
};
