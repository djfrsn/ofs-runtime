/** What a process of a scenario wrote when it began or ended. */
interface Mark {
  at: number;
  pid: number;
  edge: string;
  what?: string;
  task?: string;
}

/** What ran, from its begin to its end; `to` is undefined for one that never wrote its end. */
interface MarkedSpan {
  what: string;
  task: string;
  pid: number;
  from: number;
  to: number | undefined;
}

export function marksFile(dir: string): string;
export function agentAt(cwd: string): {
  what: "agent" | "title";
  task: string | undefined;
};
export function mark(
  file: string,
  fields: Readonly<Record<string, string | number | undefined>>,
): void;
export function readMarks(dir: string): Mark[];
export function groupsMarked(dir: string): Set<number>;
export function spansOf(marks: readonly Mark[]): MarkedSpan[];
