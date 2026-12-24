/**
 * A person's own theme for the classic page (`ofs ui --classic --theme <file.css>`): one CSS file, served at the fixed path
 * `/theme.css` and read from disk on every request, so an edit shows on the next reload. The
 * path comes from the command line only; no request names a file. Without a theme the route
 * serves an empty stylesheet, so the page can always link it.
 *
 * The file is served under the page's own policy: the browser blocks `@import` and `url()` to
 * any other origin, so it is not parsed here.
 */
import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readFileSync,
} from "node:fs";
import type { BuiltInThemeId, ThemesResponse } from "./api-types.js";

/** The largest theme file served. */
export const THEME_MAX_BYTES = 256 * 1024;

/** The label of the person's theme when its first line names none. */
const CUSTOM_LABEL = "Custom";

/** `/* theme: <label> *\/` on the first line names the theme in the switcher. */
const LABEL_LINE = /^\/\*\s*theme:\s*([^*\s][^*\r\n]{0,39}?)\s*\*\//;

/** The label of each built-in theme; the compiler holds this to `BuiltInThemeId`. */
const BUILT_IN_LABELS = {
  default: "Default",
  terminal: "Terminal",
  soft: "Soft",
} satisfies Record<BuiltInThemeId, string>;

/** The built-in themes in the switcher's order (a test holds it to the page's own list). */
export const BUILT_IN_THEME_IDS: readonly BuiltInThemeId[] = [
  "default",
  "terminal",
  "soft",
];

/**
 * The theme file's bytes, or an error that says why it cannot be served, naming the file as
 * `name` (a response names no path; the command line names the one it was given). Opened without
 * blocking (a FIFO would otherwise stall the server) and checked on the open descriptor, so the
 * file checked is the file read.
 */
export function readThemeFile(path: string, name: string): Buffer {
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  } catch {
    throw new Error(`${name} cannot be read`);
  }
  try {
    const info = fstatSync(fd);
    if (!info.isFile()) throw new Error(`${name} is not a regular file`);
    if (info.size > THEME_MAX_BYTES)
      throw new Error(
        `${name} is larger than ${THEME_MAX_BYTES / 1024} KiB (${info.size} bytes)`,
      );
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** The label the file's first line gives, or "Custom". */
export function themeLabel(css: string): string {
  return LABEL_LINE.exec(css)?.[1] ?? CUSTOM_LABEL;
}

/** The themes to offer: the built-in ones, and the person's own as the default when given. */
export function themesResponse(themeFile: string | undefined): ThemesResponse {
  const themes = BUILT_IN_THEME_IDS.map((id) => ({
    id,
    label: BUILT_IN_LABELS[id],
  }));
  if (themeFile === undefined) return { themes, default: "default" };
  let label = CUSTOM_LABEL;
  try {
    label = themeLabel(readThemeFile(themeFile, "theme").toString("utf8"));
  } catch {
    // The stylesheet route says why; the switcher still offers the theme.
  }
  return { themes: [...themes, { id: "custom", label }], default: "custom" };
}
