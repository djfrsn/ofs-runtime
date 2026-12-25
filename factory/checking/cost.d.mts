/** The ticket of every task about this, one that a person starts too. */
export const TICKET: string;

/** Runs a program and gives what it printed (`gh`), or the JSON it answered with (`ofs`). */
interface Programs {
  gh(args: readonly string[]): Promise<string>;
  ofs(args: readonly string[]): Promise<unknown>;
}

/** The options of the command: `over` in percent, `since` in clock ms. */
interface Options {
  over: number;
  since: number;
}

/** The measurement with what follows from it, without and with a row for each job. */
export function look(asked: Programs & Options & { now: number }): Promise<{
  short: string;
  full: string;
  /** The task to start; absent when none is. */
  item?: {
    key: string;
    ticket: string;
    title: string;
    request: string;
    criteria: string[];
  };
}>;

/** The arguments of the command in the automation's file. */
export function optionsOf(file: string): string[];

export function read(args: string[]): Options;
