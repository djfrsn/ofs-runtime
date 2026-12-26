import type { Found } from "./findings.mjs";

/** An event of a task's log, as far as this reads it. */
export interface LogEvent {
  id?: string;
  type: string;
  time: string;
  stage?: string;
  payload: Record<string, unknown>;
}

interface Task {
  id: string;
  status: string;
  updatedAt: string;
  request: string;
  ticket?: string;
  trigger?: { automation: string; key: string };
}

interface Round {
  /** `open`: neither delivered again nor ended yet. */
  until: "delivery" | "end" | "open";
  minutes: number | null;
  costUsd: number | null;
}

/** What is copied from the logs of one failure. */
export interface Item {
  id: string;
  caught: "landing" | "main";
  at: string;
  task: string | null;
  ticket: string | null;
  commit: string | null;
  failed: string[];
  output: string;
  ran: string[] | "not recorded";
  round: Round;
  /** Of a repair of main. */
  repair?: string;
  flaky?: boolean;
  result?: string;
  /** The command that shows the files of the change. */
  stat?: string;
}

/** What the model adds. */
export interface Answer {
  id: string;
  cause: string;
  earlier: string;
  belongs: string;
}

export type Finding = Omit<Item, "stat"> & Answer;

type ReadLog = (id: string) => readonly LogEvent[];

interface Listed {
  total: number;
  causes: { cause: string; count: number; findings: Finding[] }[];
}

/** The test commands of the implementer's last turn before the event at `before`. */
export function ranBefore(
  log: readonly LogEvent[],
  before: number,
): string[] | "not recorded";

/** From the event at `from` to the next delivery, or the task's end without one. */
export function roundOf(log: readonly LogEvent[], from: number): Round;

/** The tests or the check that the reason of a broken landing names. */
export function failedIn(reason: string): string[];

/** The items in a request of this automation. */
export function itemsOf(request: string): Item[];

/** The next batch as an item, or why there is none. */
export function batchOf(
  tasks: readonly Task[],
  readLog: ReadLog,
  at: { now: number; since: number; found?: Found },
): {
  why?: string;
  item?: {
    key: string;
    ticket: string;
    title: string;
    request: string;
    criteria: string[];
  };
};

/** What is wrong with the answers: each item is to have exactly one. */
export function wrongWith(
  items: readonly Item[],
  answers: readonly Answer[],
): string[];

/** One finding for each item. */
export function findingsOf(
  items: readonly Item[],
  answers: readonly Answer[],
): Finding[];

/** The findings since `from`, grouped by cause, the most frequent first. */
export function listOf(
  tasks: readonly Task[],
  readLog: ReadLog,
  from: number,
): Listed;

export function listText(found: Listed, days: number): string;
