import { spawn } from "node:child_process";

/** A command that opens a file, and its arguments for that file. */
interface Opener {
  command: string;
  args: (file: string) => string[];
}

/** The platform's command that opens a file with its default application. */
function openerCommand(platform: NodeJS.Platform = process.platform): Opener {
  if (platform === "darwin") return { command: "open", args: (f) => [f] };
  if (platform === "win32")
    return { command: "cmd", args: (f) => ["/c", "start", '""', f] };
  return { command: "xdg-open", args: (f) => [f] };
}

/**
 * Opens a file with the platform opener, detached, ignoring failures (a machine without a desktop
 * has none). Does nothing when `OFS_NO_OPEN=1`.
 */
export function openFile(
  file: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (env["OFS_NO_OPEN"] === "1") return false;
  const { command, args } = openerCommand();
  try {
    const child = spawn(command, args(file), {
      detached: true,
      stdio: "ignore",
    });
    child.on("error", () => undefined);
    child.unref();
    return true;
  } catch {
    return false;
  }
}

/** How long an opener is waited for; one that still runs then is taken to have worked. */
const OPENER_MS = 3000;

/**
 * Hands an address (`vscode://…`) to the program this machine has for it. False when the opener
 * could not be started or ended with an error, and when `OFS_NO_OPEN=1`.
 */
export function openAddress(
  address: string,
  env: NodeJS.ProcessEnv,
  opener: Opener = openerCommand(),
): Promise<boolean> {
  if (env["OFS_NO_OPEN"] === "1") return Promise.resolve(false);
  return new Promise((done) => {
    const child = spawn(opener.command, opener.args(address), {
      detached: true,
      stdio: "ignore",
      env,
    });
    const late = setTimeout(done, OPENER_MS, true);
    const ended = (worked: boolean) => {
      clearTimeout(late);
      done(worked);
    };
    child.on("error", () => ended(false));
    child.on("exit", (code) => ended(code === 0));
    child.unref();
  });
}
