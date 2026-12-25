/** What the commands that only read one factory's log share: the read-only home, and `--since`. */
import { parseSince } from "../improve/patterns.js";
import { selectFactory, type SelectOptions } from "../registry/registry.js";
import { openReadHome } from "../runtime/read.js";
import { ImproveError } from "../improve/record-write.js";
import type { CliContext } from "./context.js";

/** Runs `fn` on the read-only home and the factory chosen (no `Runtime`, so nothing is created or migrated). */
export async function withReadHome(
  context: CliContext,
  factory: string | undefined,
  fn: (
    entry: Awaited<ReturnType<typeof selectFactory>>,
    home: ReturnType<typeof openReadHome>,
    env: NodeJS.ProcessEnv,
  ) => Promise<number> | number,
): Promise<void> {
  const env = context.options.env ?? process.env;
  const home = openReadHome({ env });
  try {
    const select: SelectOptions = {
      cwd: context.options.cwd ?? process.cwd(),
      env,
    };
    if (factory !== undefined) select.factory = factory;
    const entry = await selectFactory(select);
    context.setExitCode(await fn(entry, home, env));
  } catch (error) {
    const { reportError } = await import("./report-error.js");
    context.setExitCode(reportError(context.io, error));
  } finally {
    home.close();
  }
}

/** The time `--since` names, in ms; a usage error for a text that names none. */
export function sinceTime(text: string | undefined): number | undefined {
  if (text === undefined) return undefined;
  const t = parseSince(text, Date.now());
  if (t === undefined)
    throw new ImproveError(
      `--since must be an ISO date or time (2026-12-01, 2026-12-01T09:00Z) or a duration (90m, 12h, 7d, 2w), got ${JSON.stringify(text)}`,
    );
  return t;
}
