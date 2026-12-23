/**
 * Harbor: this project's own second theme, as the design's board of the Appearance settings draws
 * it. The board gives five colours for each mode (the ground of the sidebar, the card, the line,
 * the text and the accent); the rest is made from them, and the hues of the states are the
 * default theme's, which the board does not change.
 */
import { mix } from "./colour.ts";
import type { Palette } from "./roles.ts";

export const HARBOR: Palette = {
  id: "harbor",
  source: "Harbor is this project's own; nothing of it is another's.",
  light: {
    window: mix("#ffffff", "#f2f5f8", 0.25),
    card: "#ffffff",
    sidebar: "#f2f5f8",
    line: "#dce3ea",
    ink: "#0f1b2a",
    accent: "#1f5fbf",
    red: "#c22f2f",
    green: "#16a34a",
    yellow: "#f2c033",
    blue: "#1f5fbf",
    purple: "#8b5cf6",
    orange: "#e8842c",
    pink: "#e0559a",
    teal: "#388a8a",
  },
  dark: {
    window: mix("#0e141b", "#16202a", 0.4),
    card: "#16202a",
    sidebar: "#0e141b",
    line: "#2b3a49",
    ink: "#e8eef5",
    accent: "#79a8f0",
    red: "#f37171",
    green: "#3fbf6e",
    yellow: "#f2c033",
    blue: "#79a8f0",
    purple: "#a685f7",
    orange: "#f29a4f",
    pink: "#ef78b2",
    teal: "#8fcaca",
  },
};
