/**
 * What the workbench must draw of the Workers page and of the parts made for it, in a file of its
 * own, which `sections.ts` finds.
 */
import type { DrawnSection } from "./sections.js";

const PARTS: DrawnSection = {
  id: "worker-parts",
  surfaces: ["window", "card"],
  states: [
    "Facts over a table",
    "A table of workers",
    "A table of workers, hover",
    "A table of workers, long text",
    "A table of tasks",
    "Two kinds told apart",
    "The cards of a worker",
    "Tasks of a worker",
  ],
};

const HEAD: DrawnSection = {
  id: "worker-head",
  surfaces: ["window"],
  states: [
    "The head of a list, its sentence as a lead",
    "The head of a worker",
    "The head of a worker, long text",
    "The views of a worker, under its head",
  ],
};

const ICON: DrawnSection = {
  id: "worker-icon",
  surfaces: ["window", "card"],
  states: [
    "The icons of the set, by name",
    "The sizes, alone: the worker's name is what is heard",
  ],
};

/** `workers.test.ts` has what is drawn there. */
const PAGE: DrawnSection = {
  id: "workers",
  surfaces: ["window"],
  states: [
    "The workers of a factory",
    "A factory without a worker",
    "A factory whose files do not load",
    "Long names",
    "The server has not answered yet",
    "The server does not answer",
    "One worker",
    "One worker, its file",
    "One worker, its tasks",
    "A worker whose file has a warning",
    "A worker none of whose turns reported a cost",
    "A shared worker, which has no file here",
    "A worker on no stage, whose file is not shown",
    "One worker, long names",
    "A worker the factory does not have",
    "One worker, the server has not answered yet",
  ],
};

export const SECTIONS: DrawnSection[] = [PARTS, HEAD, ICON, PAGE];
