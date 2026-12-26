/** What the tests use of `tasks.mjs`; the scenarios use more of it. */
import type { Commands } from "./home.mjs";

type Factories = readonly { name: string }[];

export function listTasks(
  ofs: Commands,
  factories: Factories,
): Promise<{ id: string; status: string }[]>;
export function eventsOf(
  ofs: Commands,
  task: string,
): Promise<{ type: string }[]>;
export function verifyProblems(
  ofs: Commands,
  factories: Factories,
): Promise<string[]>;
