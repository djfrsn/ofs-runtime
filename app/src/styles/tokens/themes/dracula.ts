/**
 * Dracula, by the Dracula Theme project: the Dracula Classic palette for dark and Alucard Classic,
 * its light counterpart, from the README of github.com/dracula/dracula-theme and the
 * specification at draculatheme.com/spec (read 2026-12-23). MIT licence, copyright 2023 Dracula
 * Theme. The palette has no blue: what runs takes its cyan, and the accent is its purple.
 */
import { mix } from "./colour.ts";
import type { Palette } from "./roles.ts";

export const DRACULA: Palette = {
  id: "dracula",
  source:
    "Dracula and Alucard by Dracula Theme (github.com/dracula/dracula-theme), MIT licence.",
  light: {
    window: "#fffbeb", // Background
    sidebar: "#ece9df", // Background Lighter
    canvas: "#dedccf", // Background Light
    active: "#cfcfde", // Selection
    ink: "#1f1f1f", // Foreground
    sub: "#6c664b", // Comment
    accent: "#644ac9", // Purple
    red: "#cb3a2a",
    green: "#14710a",
    yellow: "#846e15",
    blue: "#036a96", // Cyan
    purple: "#644ac9",
    orange: "#a34d14",
    pink: "#a3144d",
    teal: mix("#036a96", "#14710a", 0.5),
  },
  dark: {
    window: "#282a36", // Background
    card: "#343746", // Background Light
    sidebar: "#21222c", // Background Dark
    canvas: "#191a21", // Background Darker
    hover: "#424450", // Background Lighter
    active: "#44475a", // Selection
    ink: "#f8f8f2", // Foreground
    faint: "#6272a4", // Comment
    accent: "#bd93f9", // Purple
    red: "#ff5555",
    green: "#50fa7b",
    yellow: "#f1fa8c",
    blue: "#8be9fd", // Cyan
    purple: "#bd93f9",
    orange: "#ffb86c",
    pink: "#ff79c6",
    teal: mix("#8be9fd", "#50fa7b", 0.5),
  },
};
