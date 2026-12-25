/**
 * The answers of `GET /api/bench-trial` and of the reads under it (`bench-trial.ts`): one trial of a
 * benchmark run, from the files it keeps. Types only: the page reads them too.
 */
import type { FactoryRefView } from "../api-types.js";

/** One check of the trial's exam. */
interface TrialCheckView {
  name: string;
  passed: boolean;
  timedOut: boolean;
  exitCode: number | null;
  durationMs: number | null;
  /** The last lines it wrote; empty when it wrote none. */
  tail: string;
}

/** A file the agent changed. */
export interface TrialFileView {
  /** The folder of its repository in the trial's copy. */
  repository: string;
  path: string;
  from?: string;
  change: "changed" | "added" | "removed" | "renamed";
  added: number;
  removed: number;
  binary: boolean;
}

/** One turn of the agent. Its texts and its calls are asked for one by one. */
export interface TrialTurnView {
  /** 1-based. */
  n: number;
  kind: string;
  stage?: string;
  worker?: string;
  harness?: string;
  model?: string;
  startedAt?: string;
  endedAt?: string;
  /** The first words of its reply. */
  said?: string;
  /** How long each text is, in characters; absent when there is none. */
  prompt?: number;
  /** What a new session was given of the earlier turns. */
  earlier?: number;
  reply?: number;
  calls: number;
  costUsd?: number;
  stopReason?: string;
  /** What it ended with in place of a reply. */
  error?: string;
}

/** What the trial kept of its agent's work. */
export interface TrialKeptView {
  files: TrialFileView[];
  /** Files over the most that are listed. */
  moreFiles: number;
  /** Repositories whose change cannot be read here, each with the reason. */
  unread: Array<{ repository: string; why: string }>;
  turns: TrialTurnView[];
  /** Why there is no turn. */
  noTurn?: string;
  /** How long what the setup and the checks wrote is; absent when it was not kept. */
  exam?: number;
}

export interface BenchTrialResponse {
  factory: FactoryRefView;
  runId: string;
  configuration: string;
  task: string;
  /** 1-based. */
  trial: number;
  /** `never`: no attempt of the trial was made, and the run starts none any more. */
  state: "waiting" | "running" | "ended" | "never";
  /** As the trial's record has it; absent until it ended. */
  outcome?: string;
  /** False when nothing was measured. */
  ran: boolean;
  reason?: string;
  outOfTime?: true;
  startedAt?: string;
  endedAt?: string;
  durationMs?: number;
  /** With what the attempts before it reported. */
  costUsd?: number;
  /** What it cost, or a part of it, is not known. */
  costUnknown?: true;
  /** Attempts before this one that were cut. */
  cut: number;
  /** The models that answered, or were asked for. */
  models: string[];
  checks: TrialCheckView[];
  /** What a reader of the result has to know beside it. */
  notes: string[];
  /** Absent while it runs, when it never started, and when its files are gone. */
  kept?: TrialKeptView;
}

/** A piece of a long text: `GET /api/bench-trial/text`. */
export interface TrialTextResponse {
  text: string;
  /** What comes after it, and what to ask for it with (`from`); absent at the end. */
  rest?: { characters: number; from: number };
}

/** One tool call of a turn. */
export interface TrialCallView {
  /** 1-based, in its turn. */
  n: number;
  kind: string;
  title: string;
  command?: string;
  decision?: "allowed" | "denied";
  reason?: string;
  status?: string;
  at?: string;
  endedAt?: string;
}

/** Some calls of one turn: `GET /api/bench-trial/calls`. */
export interface TrialCallsResponse {
  calls: TrialCallView[];
  /** How many come after them, and what to ask for them with; absent at the end. */
  rest?: { calls: number; from: number };
}
