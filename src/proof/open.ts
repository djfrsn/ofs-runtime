import { spawn } from "node:child_process";

/** The platform's command that opens a file with its default application. */
export function openerCommand(platform: NodeJS.Platform = process.platform): {
  command: string;
  args: (file: string) => string[];
} {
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
