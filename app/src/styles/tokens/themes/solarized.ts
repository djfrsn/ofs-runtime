/**
 * Solarized, by Ethan Schoonover: its sixteen colours, from the table of values in the README of
 * github.com/altercation/solarized (read 2026-12-23). MIT licence, copyright 2011 Ethan
 * Schoonover. Light is its light background (base3, base2) with the dark tones as text; dark is
 * the reverse. The text here is a tone stronger than the scheme's own (its body text, base00 on
 * base3 and base0 on base03, is under 4.5:1): the strongest is base03, running text base02, and
 * what is said in passing base01; base3, base2 and base1 in dark.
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
