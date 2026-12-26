/** A run of a workflow, as the forge lists it. */
export interface Run {
  id: number;
  head_sha: string;
  status: string;
  conclusion: string | null;
  run_attempt: number;
  html_url?: string;
  created_at?: string;
  updated_at?: string;
  display_title?: string;
}

/** One thing that failed in a run. The same failure in two runs has the same key. */
export interface Failure {
  key: string;
  system: string;
  name: string;
  error: string;
  /** Of a test: the suite of suspects.yml that runs it, and its file. */
  suite?: string;
  file?: string;
  /** It says that main does not build or start. */
  build?: boolean;
  /** It kept tests of its system from being run or read. */
  blind?: boolean;
}

/** A commit of main, and what its message says of the change it is. */
export interface Change {
  sha: string;
  title: string;
  /** The number of its pull request. */
  pull?: number;
  task?: string;
  ticket?: string;
}

export const HOST: string;
export const REPOSITORY: string;
export const WORKFLOW: string;
export const SUSPECTS: string;

export const mainRunsPath: string;
export const suspectRunsPath: string;
export function runPath(id: number | string): string;

export function startCall(
  workflow: string,
  branch: string,
  inputs?: Record<string, string>,
): string[];
export function reportCall(run: number | string, name: string): string[];

export function runsAt(path: string): Run[];
export function unanswered(error: Error & { fatal?: boolean }): boolean;
export function tested(run: Run): boolean;
export function passed(run: Run): boolean;
export function changeOf(sha: string, message: string): Change;
export function fileOf(path: string): string;
export function failuresOf(run: Run): Failure[];
export function hides(failures: readonly Failure[], system: string): boolean;
export function showsGone(
  failures: readonly Failure[],
  failure: Pick<Failure, "key" | "system">,
): boolean;
export function namesOf(failures: readonly Failure[], limit: number): string;
