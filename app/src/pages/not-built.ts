/** Where else to find what a page will show. Read only while the page is not in `registry.ts`. */
import type { PageId } from "../shell/address.ts";

interface Today {
  readonly next: string;
  /** The command that opens it, where there is one. */
  readonly command: string | undefined;
}

const IN_TERMINAL: Today = {
  next: "The runtime's commands, which read the same data, are listed in your terminal.",
  command: "ofs --help",
};

export const NOT_BUILT = {
  dashboard: IN_TERMINAL,
  inbox: IN_TERMINAL,
  tasks: IN_TERMINAL,
  "all-tasks": IN_TERMINAL,
  blueprint: IN_TERMINAL,
  workers: IN_TERMINAL,
  automations: {
    next: "The poll triggers of a factory are listed in your terminal.",
    command: "ofs triggers",
  },
  metrics: IN_TERMINAL,
  benchmarks: IN_TERMINAL,
  scorers: IN_TERMINAL,
  improvement: IN_TERMINAL,
  definition: {
    next: "The definition of a factory is in its files.",
    command: undefined,
  },
  settings: {
    next: "The settings of a factory are in its files.",
    command: undefined,
  },
  "new-task": {
    next: "A task is started in your terminal.",
    command: 'ofs run "<request>"',
  },
} satisfies Record<PageId, Today>;
