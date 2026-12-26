/**
 * Made-up answers for a released version that waits in the Inbox: who the page acts as, its tasks
 * with what to try, and what the server does with the answer. Every name and number is made up.
 */
import {
  type Refused,
  type Session,
  SESSION_PATH,
} from "../../../../src/app/act.ts";
import type { VersionActed } from "../../../../src/app/act-version.ts";
import type { WaitingVersionView } from "../../../../src/ui/server/api/version-types.ts";
import { madeUpId, minutesAgo } from "../../data/made-up.ts";
import { LONG, UNBROKEN } from "../../kit/samples.ts";
import type { MadeUpAct, PageState } from "../bench.ts";
import { FACTORY, MANY, OPEN, pagesOf } from "./seed.ts";

const TASKS: WaitingVersionView["tasks"] = [
  {
    id: madeUpId("export", 1),
    name: "Export notes as a file",
    title: "Export notes",
    try: "Open an exported note from a link",
  },
  {
    id: madeUpId("palette", 2),
    name: "Search in the palette",
    title: "Search in the palette",
    try: "Search #draft in the palette",
  },
  {
    id: madeUpId("editor", 3),
    name: "Long files in the editor",
    title: "Long files",
    try: "Edit line 200, check the preview",
  },
  {
    id: madeUpId("notify", 4),
    name: "Choose the notifications",
    title: "Choose the notifications",
    try: "Settings, Notifications",
  },
];

const VERSION: WaitingVersionView = {
  factory: FACTORY,
  version: "1.4.0",
  commit: "3f1c0a9d2b44".padEnd(40, "0"),
  at: minutesAgo(120),
  repository: "example/storefront",
  state: "Tested",
  tasks: TASKS,
};

const LONG_VERSION: WaitingVersionView = {
  ...VERSION,
  version: `2026.03-${UNBROKEN}`,
  tasks: TASKS.map((task, at) =>
    at === 0
      ? { ...task, name: LONG, try: LONG, ticket: "X-export" }
      : at === 1
        ? { id: task.id, title: UNBROKEN }
        : task,
  ),
};

const PERSON: Session = {
  acts: { kind: "person", name: "sam" },
  token: "made-up",
};

const READ_ONLY: Session = {
  acts: {
    kind: "none",
    reason:
      "this control room was started with --read-only: it changes nothing. Run the command in a terminal on this machine",
  },
};

const WRONG = TASKS[1]?.id ?? "";

interface Waits {
  readonly at?: string;
  readonly versions?: readonly WaitingVersionView[];
  readonly gates?: typeof OPEN;
  readonly session?: Session;
  readonly act?: MadeUpAct;
}

const state = (name: string, waits: Waits = {}): PageState => {
  const { at = "inbox/1.4.0", session = PERSON, act } = waits;
  const { versions = [VERSION], gates = OPEN } = waits;
  return {
    name,
    at,
    answers: new Map<string, object>([
      ...pagesOf({}, MANY, {
        open: gates,
        ...(versions.length > 0 && { versions: [...versions] }),
      }),
      [SESSION_PATH, session],
    ]),
    ...(act !== undefined && { act }),
  };
};

const taken = (reopened: number, runnerAlive: boolean): MadeUpAct => ({
  status: 200,
  says: {
    done: TASKS.length - reopened,
    reopened,
    runnerAlive,
  } satisfies VersionActed,
  after: {
    task: WRONG,
    answers: new Map<string, object>(pagesOf({}, MANY)),
  },
});

const REFUSED: Refused = {
  error: `task ${WRONG} does not wait in version 1.4.0 any more: something else was said of it, or it is not in that version. Nothing was recorded; look at what waits now with ofs done`,
  command: `ofs done 1.4.0 --factory ${FACTORY.id}`,
};

export const VERSION_STATES: readonly (readonly [string, PageState])[] = [
  ["version-waits", state("A version that waits", { at: "inbox" })],
  ["version-only", state("Only a version waits", { at: "inbox", gates: [] })],
  ["version", state("A version", { act: taken(0, true) })],
  [
    "version-no-runner",
    state("A version: no runner alive", { act: taken(1, false) }),
  ],
  ["version-read-only", state("A version: read only", { session: READ_ONLY })],
  [
    "version-sent",
    state("A version: sent, not yet answered", { act: { status: "never" } }),
  ],
  [
    "version-refused",
    state("A version: the server refuses", {
      act: { status: 409, says: REFUSED },
    }),
  ],
  [
    "version-gone",
    state("A version that does not wait", { at: "inbox/1.3.0" }),
  ],
  [
    "version-long",
    state("A version: long text", {
      at: `inbox/${LONG_VERSION.version}`,
      versions: [LONG_VERSION],
    }),
  ],
];
