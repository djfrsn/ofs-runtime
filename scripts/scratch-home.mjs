// A scratch `$OFS_HOME` for the measuring scripts, in the temp directory: a git checkout of
// `examples/demo-app`, `examples/sample-factory` registered against it, and three queued tasks.
// No model, no network and no human action is needed. The caller removes `dir` at the end.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const entry = join(root, "dist", "cli", "main.js");

/** Makes the home; `name` is the start of the temp folder's name and of each task's request. */
export function scratchHome(name) {
  const dir = mkdtempSync(join(tmpdir(), `ofs-${name}-`));
  const home = join(dir, "home");
  const repo = join(dir, "demo-app");
  mkdirSync(home, { recursive: true });
  cpSync(join(root, "examples", "demo-app"), repo, { recursive: true });
  const git = (...args) =>
    spawnSync("git", ["-C", repo, ...args], { stdio: "ignore" });
  git("init", "-q", "-b", "main");
  git(
    "-c",
    "user.name=ofs",
    "-c",
    "user.email=ofs@example.invalid",
    "add",
    "-A",
  );
  git(
    "-c",
    "user.name=ofs",
    "-c",
    "user.email=ofs@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-qm",
    "demo app",
  );
  const env = { ...process.env, OFS_HOME: home };
  const ofs = (args, cwd = root) =>
    spawnSync(process.execPath, [entry, ...args], {
      env,
      cwd,
      stdio: "ignore",
    });
  ofs([
    "register",
    join(root, "examples", "sample-factory"),
    "--checkout",
    `example/demo-app=${repo}`,
  ]);
  for (let i = 0; i < 3; i++)
    ofs(["run", `${name} measurement task ${i}`, "--detach"], repo);
  return { dir, home, repo };
}
