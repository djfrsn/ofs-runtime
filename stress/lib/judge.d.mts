/** A span of the witness, or a run of a task: the fields a judge reads. */
interface Span {
  from: number;
  to?: number | undefined;
}

/** An event as `ofs log --json` prints it: the fields a judge reads. */
interface LoggedEvent {
  type: string;
  payload: object;
}

export function mostAtOnce<Of extends Span>(
  spans: readonly Of[],
  weightOf?: (span: Of) => number,
): { most: number; at: number | undefined };

export function workSpans<Of extends { what: string }>(
  spans: readonly Of[],
): Of[];

export function taskSpans(
  spans: readonly (Span & { task: string })[],
): { task: string; from: number; to: number }[];

export function runsOf(
  events: readonly { type: string; time: string; taskId: string }[],
): (Span & { task: string })[];

export function takeovers(events: readonly LoggedEvent[]): number;

export function turnProblems(
  task: string,
  events: readonly LoggedEvent[],
): string[];

export function askedProblems(
  task: string,
  prompts: { agent: string[]; title: string[] } | undefined,
  spans: readonly { task: string; what: string }[],
  turns: number,
): string[];

export function titleAgainProblems(
  task: string,
  spans: readonly { task: string; what: string; runner: number }[],
): string[];

export function titleLimitProblems(
  spans: readonly (Span & { what: string; runner: number })[],
): string[];

export function commandProblems(
  task: string,
  events: readonly LoggedEvent[],
  spans: readonly (Span & { task: string; what: string })[],
): string[];
