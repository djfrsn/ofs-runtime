import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import {
  type CheckedTask,
  VersionCheck,
  WaitingVersions,
} from "./version-check.tsx";

const task = (
  id: string,
  text: string,
  line: string | undefined,
  more: Partial<CheckedTask> = {},
): CheckedTask => ({
  id,
  text,
  try: line,
  to: { kind: "inside", path: `/storefront/tasks/${id}` },
  wrong: false,
  note: "",
  // No draft of the workbench outlives it: each state has a name of its own.
  keep: `workbench:${id}`,
  ...more,
});

const TASKS = [
  task("t-1", "Export notes as a file", "Open an exported note from a link"),
  task("t-2", "Search in the palette", "Search #draft in the palette"),
  task("t-3", "Long files in the editor", "Edit line 200, check the preview"),
  task("t-4", "Choose the notifications", "Settings, Notifications"),
];

const wrong = (at: number, more: Partial<CheckedTask>) =>
  TASKS.map((one, index) =>
    index === at
      ? { ...one, wrong: true, keep: `workbench:wrong-${at}`, ...more }
      : one,
  );

/** Each state has a version of its own: a page has no two regions of one name. */
const drawn =
  (
    version: string,
    tasks: readonly CheckedTask[],
    button = `Mark ${version} done`,
  ) =>
  () => (
    <VersionCheck
      version={version}
      state="Tested"
      tasks={tasks}
      onWrong={() => undefined}
      onNote={() => undefined}
    >
      <Button look="primary">{button}</Button>
    </VersionCheck>
  );

const waits = (version: string) => () => (
  <WaitingVersions
    label="Versions that wait"
    now="2026-03-08T15:00:00.000Z"
    versions={[
      {
        id: "v-1",
        version,
        to: { kind: "inside", path: "/storefront/inbox/1.4.0" },
        tasks: 4,
        at: "2026-03-08T13:00:00.000Z",
      },
    ]}
  />
);

const STATES: readonly BenchState[] = [
  { name: "Rest", draw: drawn("1.4.0", TASKS) },
  {
    name: "Hover",
    force: "hover",
    draw: drawn("1.4.1", TASKS.slice(0, 1)),
  },
  {
    name: "Focus",
    force: "focus",
    draw: drawn("1.4.2", TASKS.slice(0, 1)),
  },
  {
    name: "Something is wrong",
    draw: drawn(
      "1.4.3",
      wrong(1, { note: "It finds the word draft too" }),
      "Mark 3 done, reopen 1",
    ),
  },
  {
    name: "A note that says nothing",
    draw: drawn(
      "1.4.4",
      wrong(1, { error: "Say what is wrong. The worker reads it." }),
      "Mark 3 done, reopen 1",
    ),
  },
  {
    name: "Long text",
    draw: drawn("1.4.5", [
      task("t-5", LONG, LONG, { ticket: "NOTES-41" }),
      task("t-6", UNBROKEN, UNBROKEN),
      task("t-7", "Nothing to go by", undefined, { standIn: true }),
    ]),
  },
  { name: "Waiting", draw: waits("1.4.0") },
  { name: "Waiting, hover", force: "hover", draw: waits("1.4.0") },
  { name: "Waiting, focus", force: "focus", draw: waits("1.4.0") },
  { name: "Waiting, long text", draw: waits(UNBROKEN) },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "version-check",
    title: "VersionCheck",
    states: STATES,
    on: ["window"],
  },
];
