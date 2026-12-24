/** Where else to find what a page will show. Read only while the page is not in `registry.ts`. */
import type { PageId } from "../shell/address.ts";

interface Today {
  readonly next: string;
  /** The command that opens it, where there is one. */
  readonly command: string | undefined;
}

const present = (name: string): Today => ({
  next: `The classic page has it in ${name}.`,
  command: "ofs ui --classic",
});

export const NOT_BUILT = {
  dashboard: present("Overview, its first page"),
  inbox: present("Inbox"),
  tasks: present("Tasks"),
  "all-tasks": present("Tasks"),
  blueprint: present("Map"),
  workers: present("Map, under Workers"),
  automations: {
    next: "The poll triggers of a factory are listed in your terminal.",
    command: "ofs triggers",
  },
  metrics: present("Numbers"),
  benchmarks: present("Measure"),
  scorers: present("Measure"),
  improvement: present("Improve"),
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
