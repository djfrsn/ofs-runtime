/**
 * Nord, by Sven Greb: its sixteen colours, from `src/nord.css` of github.com/nordtheme/nord (read
 * 2026-12-23). MIT licence, copyright 2016-present Sven Greb. Dark is Polar Night under Snow Storm
 * text. Light is put together here from the same sixteen, Snow Storm under Polar Night text: the
 * project publishes no light variant of its own. The palette has no pink: its red is both.
 */
import type { Palette } from "./roles.ts";

export const NORD: Palette = {
  id: "nord",
  source: "Nord by Sven Greb (github.com/nordtheme/nord), MIT licence.",
  light: {
    window: "#eceff4", // nord6
    sidebar: "#e5e9f0", // nord5
    canvas: "#d8dee9", // nord4
    line: "#d8dee9",
    ink: "#2e3440", // nord0
    body: "#3b4252", // nord1
    sub: "#4c566a", // nord3
    accent: "#5e81ac", // nord10
    red: "#bf616a", // nord11
    green: "#a3be8c", // nord14
    yellow: "#ebcb8b", // nord13
    blue: "#5e81ac",
    purple: "#b48ead", // nord15
    orange: "#d08770", // nord12
    pink: "#bf616a",
    teal: "#8fbcbb", // nord7
  },
  dark: {
    window: "#2e3440", // nord0
    hover: "#3b4252", // nord1
    active: "#434c5e", // nord2
    line: "#4c566a",
    ink: "#eceff4", // nord6
    body: "#e5e9f0", // nord5
    sub: "#d8dee9", // nord4
    accent: "#88c0d0", // nord8
    red: "#bf616a",
    green: "#a3be8c",
    yellow: "#ebcb8b",
    blue: "#81a1c1", // nord9
    purple: "#b48ead",
    orange: "#d08770",
    pink: "#bf616a",
    teal: "#8fbcbb",
  },
};
