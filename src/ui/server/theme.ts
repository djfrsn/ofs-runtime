/**
 * A person's own theme file (`ofs ui --theme <file.css>`): one CSS file, read from disk on every
 * request, so an edit shows on the next reload. The path comes from the command line only; no
 * request names a file. What may stand in it is checked by `src/app/server/theme.ts`.
 */
import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readFileSync,
} from "node:fs";

/** The largest theme file served. */
export const THEME_MAX_BYTES = 256 * 1024;

/** The label of the person's theme when its first line names none. */
const CUSTOM_LABEL = "Custom";

/** `/* theme: <label> *\/` on the first line names the theme in the switcher. */
const LABEL_LINE = /^\/\*\s*theme:\s*([^*\s][^*\r\n]{0,39}?)\s*\*\//;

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
