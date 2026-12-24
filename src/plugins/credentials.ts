/**
 * Reading a plugin's credentials from where a person said they come from (docs/plugins.md,
 * "Credentials"), when the plugin is started for a delivery or a job. The values are returned and
 * nothing else is done with them; every message here names the source and none a value.
 */
import { runCommand } from "../exec/commands.js";
import { ofsHome } from "../exec/home.js";
import { PluginError } from "./errors.js";
import type { Source } from "./settings.js";

/** The source of a credential gave none that can be used. */
export class CredentialError extends PluginError {}

/**
 * A shorter value is refused: it would be found in much that has nothing to do with it, and what
 * holds a credential is not kept.
 */
const MIN_CHARS = 8;
const MAX_CHARS = 16 * 1024;

/** How long the pipes of a command that was ended may stay open, held by something it started. */
const PIPES_MS = 1000;

export const sourceText = (source: Source): string =>
  "env" in source
    ? `the variable ${source.env} of the runner's environment`
    : `the command \`${source.command}\``;

interface ReadOptions {
  readonly env: NodeJS.ProcessEnv;
  /** How long one source may take. */
  readonly ms: number;
  readonly signal: AbortSignal;
}

/** What the source gave, or why it gave nothing. */
type Gave = { readonly value: string } | { readonly why: string };

/** Runs the command. Its standard error is not looked at: it could hold the value. */
async function outputOf(
  command: string,
  { env, ms, signal }: ReadOptions,
): Promise<Gave> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms + PIPES_MS);
  });
  try {
    const ran = await Promise.race([
      runCommand(command, {
        cwd: ofsHome(env),
        env,
        timeoutMs: ms,
        signal,
        stdoutLimit: MAX_CHARS + 2,
      }),
      late,
    ]);
    if (ran === undefined || ran.timedOut)
      return { why: `did not end within ${ms} ms, and was ended` };
    if (ran.exitCode !== 0)
      return {
        why:
          ran.exitCode === null
            ? "could not be run, or was ended"
            : `ended with exit code ${ran.exitCode}`,
      };
    return { value: ran.stdout?.text ?? "" };
  } finally {
    clearTimeout(timer);
  }
}

async function readOne(
  name: string,
  source: Source,
  options: ReadOptions,
): Promise<string> {
  const gave: Gave =
    "env" in source
      ? { value: options.env[source.env] ?? "" }
      : await outputOf(source.command, options);
  const failed = (why: string) =>
    new CredentialError(`credential ${name}: ${sourceText(source)} ${why}`);
  if ("why" in gave) throw failed(gave.why);
  const value = gave.value.replace(/[\r\n]+$/, "");
  if (value.trim() === "") throw failed("gave nothing");
  if (value.length < MIN_CHARS)
    throw failed(
      `gave fewer than ${MIN_CHARS} characters, too few to be told from other text`,
    );
  if (value.length > MAX_CHARS)
    throw failed(`gave more than ${MAX_CHARS} characters`);
  return value;
}

/** The values by the names of their credentials, read one after the other; throws at the first that fails. */
export async function readCredentials(
  sources: Readonly<Record<string, Source>>,
  options: ReadOptions,
): Promise<Record<string, string>> {
  const values: Record<string, string> = {};
  for (const [name, source] of Object.entries(sources))
    values[name] = await readOne(name, source, options);
  return values;
}
