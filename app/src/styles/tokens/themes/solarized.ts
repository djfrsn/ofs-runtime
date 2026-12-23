/**
 * Solarized, by Ethan Schoonover: its sixteen colours, from the table of values in the README of
 * github.com/altercation/solarized (read 2026-12-23). MIT licence, copyright 2011 Ethan
 * Schoonover. Light is its light background (base3, base2) with the dark content tones; dark is
 * the reverse.
 */
import type { Palette } from "./roles.ts";

export const SOLARIZED: Palette = {
  id: "solarized",
  source:
    "Solarized by Ethan Schoonover (github.com/altercation/solarized), MIT licence.",
  light: {
    window: "#fdf6e3", // base3
    sidebar: "#eee8d5", // base2
    canvas: "#eee8d5",
    ink: "#002b36", // base03
    body: "#073642", // base02
    sub: "#586e75", // base01
    faint: "#93a1a1", // base1
    accent: "#268bd2",
    red: "#dc322f",
    green: "#859900",
    yellow: "#b58900",
    blue: "#268bd2",
    purple: "#6c71c4", // violet
    orange: "#cb4b16",
    pink: "#d33682", // magenta
    teal: "#2aa198", // cyan
  },
  dark: {
    window: "#002b36", // base03
    card: "#073642", // base02
    sidebar: "#002b36",
    ink: "#fdf6e3", // base3
    body: "#eee8d5", // base2
    sub: "#93a1a1", // base1
    faint: "#586e75", // base01
    accent: "#268bd2",
    red: "#dc322f",
    green: "#859900",
    yellow: "#b58900",
    blue: "#268bd2",
    purple: "#6c71c4",
    orange: "#cb4b16",
    pink: "#d33682",
    teal: "#2aa198",
  },
};
