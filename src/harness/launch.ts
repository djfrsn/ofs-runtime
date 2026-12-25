/** The command an adapter process is started with: its own, or one that starts it confined (`sandbox.ts`). */

/** An adapter process as it is about to be started. */
export interface AdapterStart {
  command: string;
  args: string[];
  cwd: string;
  /** The task's scratch folder, when the turn has one. */
  scratch?: string | undefined;
}

export type LaunchedAs = Pick<AdapterStart, "command" | "args">;

/** Gives the command that starts an adapter process in place of its own. */
export type AdapterLaunch = (start: AdapterStart) => LaunchedAs;

/** The command that starts the adapter: its own, or what `launch` makes of it. */
export function launchOf(
  adapter: LaunchedAs & { launch?: AdapterLaunch },
  at: Pick<AdapterStart, "cwd" | "scratch">,
): LaunchedAs {
  const { command, args, launch } = adapter;
  return launch === undefined
    ? { command, args }
    : launch({ command, args, ...at });
}
