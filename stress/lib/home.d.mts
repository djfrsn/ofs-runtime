/** What the tests use of `home.mjs`; the scenarios use more of it. */
import type { runCli } from "../../src/cli/program.js";

/** Commands run in this process, each with its standard output apart from its standard error. */
export interface Commands {
  run(...args: string[]): Promise<{ code: number; out: string; err: string }>;
  must(...args: string[]): Promise<string>;
}

export function commandsOf(
  run: typeof runCli,
  context: { env: NodeJS.ProcessEnv; cwd: string },
): Commands;
export function personEnv(
  home: string,
  load: (path: string) => Promise<object>,
): Promise<NodeJS.ProcessEnv>;
export function makeHome(
  dir: string,
  limits: Readonly<Record<string, number>>,
): string;
export function makeFactory(
  dir: string,
  factory: { name: string; ms: number },
): string;
export function register(ofs: Commands, factory: string): Promise<void>;
export function queue(
  ofs: Commands,
  factory: string,
  request: string,
): Promise<string>;
