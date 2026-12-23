/**
 * Tokyo Night, by Enkia: Tokyo Night for dark and Tokyo Night Light for light, from the README
 * and the two theme files of github.com/tokyo-night/tokyo-night-vscode-theme (read 2026-12-23).
 * MIT licence, copyright 2018-present Enkia. The palette has no pink: its red and its purple, half
 * each.
 */
import { mix } from "./colour.ts";
import type { Palette } from "./roles.ts";

export const TOKYO_NIGHT: Palette = {
  id: "tokyo-night",
  source:
    "Tokyo Night by Enkia (github.com/tokyo-night/tokyo-night-vscode-theme), MIT licence.",
  light: {
    window: "#e6e7ed", // the editor's ground
    sidebar: "#d6d8df",
    canvas: "#d6d8df",
    hover: "#dcdee3", // the line the cursor is on
    line: "#c1c2c7",
    ink: "#343b58",
    body: "#40434f",
    sub: "#6c6e75", // comments
    faint: "#9da0ab", // line numbers
    accent: "#2959aa",
    red: "#8c4351",
    green: "#385f0d",
    yellow: "#8f5e15",
    blue: "#2959aa",
    purple: "#5a3e8e",
    orange: "#965027",
    pink: mix("#8c4351", "#5a3e8e", 0.5),
    teal: "#33635c",
  },
  dark: {
    window: "#1a1b26", // the editor's ground
    card: "#1e202e", // the line the cursor is on
    sidebar: "#16161e",
    canvas: "#14141b", // a field's ground
    hover: "#202330", // the chosen row of a list
    line: "#2b2b3b",
    ink: "#c0caf5",
    body: "#a9b1d6",
    sub: "#787c99",
    faint: "#565f89", // comments
    accent: "#7aa2f7",
    red: "#f7768e",
    green: "#9ece6a",
    yellow: "#e0af68",
    blue: "#7aa2f7",
    purple: "#bb9af7",
    orange: "#ff9e64",
    pink: mix("#f7768e", "#bb9af7", 0.5),
    teal: "#73daca",
  },
};
