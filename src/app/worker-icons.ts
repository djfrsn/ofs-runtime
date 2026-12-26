/**
 * The icons a worker may have in the control room, by name (`x-ofs.ui` of a `worker.md`,
 * docs/architecture.md), and the one that goes with each role. This is the one list: the validator
 * checks a factory's files against it, the control room's server sends only names that are in it,
 * and the page draws them (`app/src/kit/worker-icons/<name>.svg`). It has no import, so that the
 * page's code may hold it.
 */
export const WORKER_ICONS = [
  "foreman",
  "lifecycle",
  "researcher",
  "planner",
  "designer",
  "implementer",
  "reviewer",
  "tester",
  "debugger",
  "security",
  "writer",
  "release",
  "triage",
  "analyst",
  "optimizer",
  "oncall",
  "worker",
] as const;

export type WorkerIconName = (typeof WORKER_ICONS)[number];

/** The robot: the icon of a worker with no other. */
export const ROBOT: WorkerIconName = "worker";

/** The roles whose icon has another name than the role. */
const ICON_OF_ROLE = new Map<string, WorkerIconName>([
  ["implement", "implementer"],
  ["review", "reviewer"],
  ["spec", "planner"],
  ["qa", "tester"],
  ["reporter", "writer"],
]);

export const workerIconNamed = (name: unknown): WorkerIconName | undefined =>
  WORKER_ICONS.find((icon) => icon === name);

export const iconOfRole = (role: string): WorkerIconName | undefined =>
  ICON_OF_ROLE.get(role) ?? workerIconNamed(role);
