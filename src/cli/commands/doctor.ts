import { existsSync } from "node:fs";
import { commandEnvNames } from "../../exec/command-env.js";
import { locateAdapter, resolveAdapters } from "../../harness/adapters.js";
import { findCheckout } from "../../registry/registry.js";
import { git, workTreeRoot } from "../../registry/git.js";
import { repoLabel } from "../../registry/remote.js";
import {
  FactoryNotRunnableError,
  type Runtime,
} from "../../runtime/runtime.js";
import type { CliCommand, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { formatDiagnostic } from "../format.js";
import { json, withRuntime } from "../shared.js";

interface DoctorCheck {
  status: "ok" | "warn" | "fail";
  check: string;
  detail: string;
}

/** Records the result of one check. */
type AddCheck = (
  status: DoctorCheck["status"],
  check: string,
  detail: string,
) => void;

type MachineConfig = ReturnType<Runtime["config"]>;
type FactoryEntry = MachineConfig["factories"][number];
type PreparedFactory = Awaited<ReturnType<Runtime["prepare"]>>;

const MIN_NODE_MAJOR = 24;

function checkNode(add: AddCheck): void {
  const major = Number(process.versions.node.split(".")[0]);
  add(
    major >= MIN_NODE_MAJOR ? "ok" : "fail",
    "node",
    `v${process.versions.node}${major >= MIN_NODE_MAJOR ? "" : ` (needs ${MIN_NODE_MAJOR} or later)`}`,
  );
}

async function checkGit(runtime: Runtime, add: AddCheck): Promise<void> {
  try {
    const version = await git(runtime.cwd, ["--version"]);
    add(
      version.code === 0 ? "ok" : "fail",
      "git",
      version.stdout.trim() || "git did not answer",
    );
  } catch (error) {
    add("fail", "git", error instanceof Error ? error.message : String(error));
  }
}

/** Each repository the factory drives has a checkout that is still a git work tree. */
async function checkRepositories(
  config: MachineConfig,
  name: string,
  prepared: PreparedFactory,
  add: AddCheck,
): Promise<void> {
  for (const repo of prepared.effective.repositories.filter(
    (r) => !r.deferred,
  )) {
    const checkout = findCheckout(config, repo);
    const label = `${name} repository ${repoLabel(repo)}`;
    if (checkout === undefined)
      add(
        "fail",
        label,
        `no checkout; map it with: ofs checkout ${repoLabel(repo)} <dir>`,
      );
    else if ((await workTreeRoot(checkout)) === undefined)
      add("fail", label, `${checkout} is not a git work tree any more`);
    else add("ok", label, checkout);
  }
}

/** One registered factory: its folder, whether it is valid, and its repositories. Notes the harness types its workers use. */
async function checkFactory(
  runtime: Runtime,
  config: MachineConfig,
  entry: FactoryEntry,
  used: Set<string>,
  add: AddCheck,
): Promise<void> {
  const name = `factory ${entry.name} (${entry.id})`;
  if (!existsSync(entry.path)) {
    add("fail", name, `the factory folder is gone: ${entry.path}`);
    return;
  }
  try {
    const prepared = await runtime.prepare(entry);
    for (const w of Object.values(prepared.effective.workers))
      used.add(w.harness.type);
    // Warnings are printed in full: one of them says which workers run on the factory's
    // own adapter and model instead of a role mapping (`roles/partial`, docs/review.md).
    const count = prepared.warnings.length;
    add(
      "ok",
      name,
      [
        `valid${count ? ` (${count} warning${count === 1 ? "" : "s"})` : ""}`,
        ...prepared.warnings.map((d) => `  ${formatDiagnostic(d)}`),
      ].join("\n"),
    );
    await checkRepositories(config, name, prepared, add);
    await runtime.release(entry);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    // Every diagnostic, warnings included: a factory that cannot run here still has to
    // say which workers run on its own adapter and model (`roles/partial`).
    const diagnostics =
      error instanceof FactoryNotRunnableError ? error.diagnostics : [];
    add(
      "fail",
      name,
      [detail, ...diagnostics.map((d) => `  ${formatDiagnostic(d)}`)].join(
        "\n",
      ),
    );
  }
}

/** Each adapter of the machine config is found; a missing one fails only when a factory uses it. */
function checkAdapters(
  runtime: Runtime,
  config: MachineConfig,
  used: ReadonlySet<string>,
  add: AddCheck,
): void {
  const { adapters } = resolveAdapters(config.adapters);
  for (const [type, adapter] of Object.entries(adapters).toSorted(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const { found, what } = locateAdapter(adapter, runtime.env);
    if (found) add("ok", `adapter ${type}`, what);
    else
      add(
        used.has(type) ? "fail" : "warn",
        `adapter ${type}`,
        `${what}${used.has(type) ? "" : " (no registered factory uses it)"}`,
      );
  }
}

function printChecks(
  io: CliIO,
  checks: readonly DoctorCheck[],
  failed: boolean,
): void {
  for (const c of checks)
    io.stdout(`${c.status.padEnd(4)}  ${c.check}: ${c.detail}\n`);
  io.stdout(failed ? "some checks failed\n" : "all checks passed\n");
}

/**
 * The names a command the runtime runs for a factory (a check, a gate's `openIf`) would be given
 * on this machine. Names only, never a value: a tool that needs a variable it does not find is
 * then one list away from the reason. Pass more with `commands.env.pass` (docs/config.md).
 */
function printCommandEnv(io: CliIO, names: readonly string[]): void {
  io.stdout("\ncommand environment\n");
  io.stdout(
    "      the names a check or an openIf command gets here (values are never shown or logged):\n",
  );
  io.stdout(`      ${names.join(", ")}\n`);
  io.stdout(
    "      OFS_TASK_ID and OFS_STAGE are added per command; everything else is left out.\n",
  );
}

/** `ofs doctor [--json]`: checks this machine without sending a prompt to any model. */
export const doctorCommand: CliCommand = {
  register(program, context) {
    program
      .command("doctor")
      .description(
        "Check Node, git, the adapters and every registered factory (sends no prompt to any model)",
      )
      .option("--json", "print as JSON")
      .action((opts: { json?: boolean }) =>
        withRuntime(context, async (runtime) => {
          const checks: DoctorCheck[] = [];
          const add: AddCheck = (status, check, detail) =>
            void checks.push({ status, check, detail });

          checkNode(add);
          await checkGit(runtime, add);
          const config = runtime.config();
          add(
            "ok",
            "config",
            `factories: ${config.factories.length}, checkouts: ${Object.keys(config.checkouts).length}, parallel runs: ${config.limits.parallelRuns}`,
          );
          const used = new Set<string>();
          for (const entry of config.factories)
            await checkFactory(runtime, config, entry, used, add);
          checkAdapters(runtime, config, used, add);
          const commandEnv = commandEnvNames({
            parent: runtime.env,
            pass: config.commands.env.pass,
          });

          const failed = checks.some((c) => c.status === "fail");
          if (opts.json) json(context.io, { ok: !failed, checks, commandEnv });
          else {
            printChecks(context.io, checks, failed);
            printCommandEnv(context.io, commandEnv);
          }
          return failed ? EXIT.failed : EXIT.ok;
        }),
      );
  },
};
