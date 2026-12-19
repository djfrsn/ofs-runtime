import { existsSync } from "node:fs";
import { locateAdapter, resolveAdapters } from "../../harness/adapters.js";
import { findCheckout } from "../../registry/registry.js";
import { git, workTreeRoot } from "../../registry/git.js";
import { repoLabel } from "../../registry/remote.js";
import { FactoryNotRunnableError } from "../../runtime/runtime.js";
import type { CliCommand } from "../context.js";
import { EXIT } from "../exit.js";
import { formatDiagnostic } from "../format.js";
import { json, withRuntime } from "../shared.js";

interface DoctorCheck {
  status: "ok" | "warn" | "fail";
  check: string;
  detail: string;
}

const MIN_NODE_MAJOR = 24;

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
          const add = (
            status: DoctorCheck["status"],
            check: string,
            detail: string,
          ) => checks.push({ status, check, detail });

          const major = Number(process.versions.node.split(".")[0]);
          add(
            major >= MIN_NODE_MAJOR ? "ok" : "fail",
            "node",
            `v${process.versions.node}${major >= MIN_NODE_MAJOR ? "" : ` (needs ${MIN_NODE_MAJOR} or later)`}`,
          );

          try {
            const version = await git(runtime.cwd, ["--version"]);
            add(
              version.code === 0 ? "ok" : "fail",
              "git",
              version.stdout.trim() || "git did not answer",
            );
          } catch (error) {
            add(
              "fail",
              "git",
              error instanceof Error ? error.message : String(error),
            );
          }

          const config = runtime.config();
          add(
            "ok",
            "config",
            `factories: ${config.factories.length}, checkouts: ${Object.keys(config.checkouts).length}, parallel runs: ${config.limits.parallelRuns}`,
          );

          const used = new Set<string>();
          for (const entry of config.factories) {
            const name = `factory ${entry.name} (${entry.id})`;
            if (!existsSync(entry.path)) {
              add("fail", name, `the factory folder is gone: ${entry.path}`);
              continue;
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
                  add(
                    "fail",
                    label,
                    `${checkout} is not a git work tree any more`,
                  );
                else add("ok", label, checkout);
              }
              await runtime.release(entry);
            } catch (error) {
              const detail =
                error instanceof Error ? error.message : String(error);
              // Every diagnostic, warnings included: a factory that cannot run here still has to
              // say which workers run on its own adapter and model (`roles/partial`).
              const diagnostics =
                error instanceof FactoryNotRunnableError
                  ? error.diagnostics
                  : [];
              add(
                "fail",
                name,
                [
                  detail,
                  ...diagnostics.map((d) => `  ${formatDiagnostic(d)}`),
                ].join("\n"),
              );
            }
          }

          const { adapters } = resolveAdapters(config.adapters);
          for (const [type, adapter] of Object.entries(adapters).toSorted(
            ([a], [b]) => a.localeCompare(b),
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

          const failed = checks.some((c) => c.status === "fail");
          if (opts.json) json(context.io, { ok: !failed, checks });
          else {
            for (const c of checks)
              context.io.stdout(
                `${c.status.padEnd(4)}  ${c.check}: ${c.detail}\n`,
              );
            context.io.stdout(
              failed ? "some checks failed\n" : "all checks passed\n",
            );
          }
          return failed ? EXIT.failed : EXIT.ok;
        }),
      );
  },
};
