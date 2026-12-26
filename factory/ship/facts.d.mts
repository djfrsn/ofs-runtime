import type { PlanChange } from "./planned.mjs";

/** An event of a task's log, as far as this reads it. */
export interface LogEvent {
  id?: string;
  type: string;
  time: string;
  stage?: string;
  payload: Record<string, unknown>;
}

/** What the task's branch changed, as git has it. */
export interface Change {
  head: string;
  /** Nothing is uncommitted in the worktree. */
  clean: boolean;
  files: string[];
  /** Those of `files` that are guards. */
  guarded: string[];
  /** What it does to a test, in words. */
  weaker: string[];
}

export type FactName =
  | "review"
  | "findings"
  | "criteria"
  | "guards"
  | "tests"
  | "returns"
  | "starter"
  | "size";

export interface Facts {
  /** Whether a person has to be asked. */
  asks: boolean;
  /** The first fact that does not hold, in a few words. */
  why: string | null;
  facts: { fact: FactName; holds: boolean; why?: string }[];
  /** How many findings the review has. */
  findings: number;
  commit: string | null;
  fileCount: number;
  files: string[];
}

interface Task {
  id: string;
  updatedAt: string;
  ticket?: string;
  name?: string;
}

/** A change that landed without an answer. */
export interface Landed extends Facts {
  at: string;
  task: string;
  ticket: string | null;
  name: string | null;
  landed?: string;
}

export const MOST_FILES: number;
export const GUARDED_FOLDERS: readonly string[];
export const GUARDED_FILES: readonly string[];

export function isGuarded(path: string): boolean;

/** What the change of one test file weakens; undefined for nothing. */
export function weakens(diff: string, fresh: boolean): string | undefined;

export function factsOf(
  log: readonly LogEvent[],
  change: Change,
  /** The task's id and, for one the queue started, the history of its entry there. */
  planned?: { id?: string; history?: readonly PlanChange[] | undefined },
): Facts;

export function listOf(
  tasks: readonly Task[],
  readLog: (id: string) => readonly LogEvent[],
  from: number,
): Landed[];

export function listText(landed: readonly Landed[], days: number): string;
