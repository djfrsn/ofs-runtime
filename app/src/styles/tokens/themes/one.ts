/**
 * One Light and One Dark, Atom's own themes, by GitHub: from `styles/colors.less` of
 * github.com/atom/one-light-syntax and github.com/atom/one-dark-syntax (read 2026-12-23), whose
 * values are written as hue, saturation and lightness and are here as the hex they come to. MIT
 * licence, copyright 2016 GitHub Inc. The palette has no pink: its red and its purple, half each;
 * its yellow is the lighter of its two oranges.
 */
import { mix } from "./colour.ts";
import type { Palette } from "./roles.ts";

export const ONE: Palette = {
  id: "one",
  source:
    "One Light and One Dark by GitHub (github.com/atom/one-dark-syntax, one-light-syntax), MIT licence.",
  light: {
    window: "#fafafa", // syntax-bg
    ink: "#383a42", // mono-1
    sub: "#696c77", // mono-2
    faint: "#a0a1a7", // mono-3
    accent: "#526fff", // syntax-accent
    red: "#e45649", // hue-5
    green: "#50a14f", // hue-4
    yellow: "#c18401", // hue-6-2
    blue: "#4078f2", // hue-2
    purple: "#a626a4", // hue-3
    orange: "#986801", // hue-6
    pink: mix("#e45649", "#a626a4", 0.5),
    teal: "#0184bc", // hue-1
  },
  dark: {
    window: "#282c34", // syntax-bg
    ink: "#abb2bf", // mono-1
    sub: "#828997", // mono-2
    faint: "#5c6370", // mono-3
    accent: "#528bff", // syntax-accent
    red: "#e06c75", // hue-5
    green: "#98c379", // hue-4
    yellow: "#e5c07b", // hue-6-2
    blue: "#61afef", // hue-2
    purple: "#c678dd", // hue-3
    orange: "#d19a66", // hue-6
    pink: mix("#e06c75", "#c678dd", 0.5),
    teal: "#56b6c2", // hue-1
  },
};
