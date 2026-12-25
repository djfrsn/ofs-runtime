/** Where the forge lists the browser runs of main, newest first. */
export const mainRunsPath: string;

/** The words of `gh` that start the workflow on a branch. */
export function startCall(branch: string): string[];

/** The words of `gh` that fetch the report of one part of a run; the folder follows them. */
export function reportCall(
  run: number | string,
  shard: number | string,
): string[];
