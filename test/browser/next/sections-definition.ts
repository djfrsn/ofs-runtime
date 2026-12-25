/**
 * What the workbench must draw of the Factory definition page and of the parts made for it, in a
 * file of its own, which `sections.ts` finds.
 */
import type { DrawnSection } from "./sections.js";

const PARTS: DrawnSection = {
  id: "file-view",
  surfaces: ["window", "card"],
  states: [
    "Chips: where from, valid, when read",
    "Chips: errors, long names",
    "A YAML file open",
    "A Markdown file open, folders closed",
    "A file under the pointer",
    "A long line and a marked line",
    "Long lines that wrap",
    "A file that is not shown",
    "The note under the files",
    "Findings and what was found",
  ],
};

/** `definition.test.ts` has what is drawn there. */
const PAGE: DrawnSection = {
  id: "definition",
  surfaces: ["window"],
  states: [
    "The files of a factory",
    "A worker's file open",
    "A file in a folder that is closed at first",
    "A warning",
    "Files that are behind the remote branch",
    "An error and a warning",
    "A file the server does not show",
    "An address that names a file that is not listed",
    "A factory without files",
    "A factory whose folder cannot be read",
    "Long names",
    "The server has not answered yet",
    "The server does not answer",
  ],
};

export const SECTIONS: DrawnSection[] = [PARTS, PAGE];
