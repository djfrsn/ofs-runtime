import { resolve } from "node:path";
import { RegistryError, registerFactory } from "../../registry/registry.js";
import type { CliCommand } from "../context.js";
import { EXIT, reportError } from "../exit.js";
import { formatDiagnostic } from "../format.js";
import { json } from "../shared.js";

/** The checkouts and environment `registerFactory` takes. */
type RegisterOptions = NonNullable<Parameters<typeof registerFactory>[1]>;

function collect(value: string, previous: string[]): string[] {
  return [...previous, value];
}

/** `ofs register <path> [--checkout owner/name=<dir> ...] [--json]` */
export const registerCommand: CliCommand = {
  register(program, { io, setExitCode, options }) {
    program
      .command("register")
      .description("Validate a factory and register it on this machine")
      .argument("<path>", "factory root (the directory holding factory.yaml)")
      .option(
        "--checkout <owner/name=dir>",
        "map a repository of the factory to a local checkout (repeatable)",
        collect,
        [],
      )
      .option("--json", "print the result as JSON")
      .action(
        async (path: string, opts: { checkout: string[]; json?: boolean }) => {
          const base = options.cwd ?? process.cwd();
          try {
            const checkouts: Record<string, string> = {};
            for (const spec of opts.checkout) {
              const at = spec.indexOf("=");
              if (at <= 0 || at === spec.length - 1)
                throw new RegistryError(
                  `--checkout ${JSON.stringify(spec)}: write owner/name=<dir>`,
                );
              checkouts[spec.slice(0, at)] = resolve(base, spec.slice(at + 1));
            }
            const registerOptions: RegisterOptions = { checkouts };
            if (options.env) registerOptions.env = options.env;
            const result = await registerFactory(
              resolve(base, path),
              registerOptions,
            );
            if (opts.json) {
              json(io, result);
            } else {
              const f = result.factory;
              io.stdout(
                `${result.created ? "registered" : "updated"} ${f.name} (${f.id}) at ${f.path}\n`,
              );
              for (const d of result.diagnostics)
                io.stdout(`  ${formatDiagnostic(d)}\n`);
              for (const c of result.checkouts) {
                for (const w of c.warnings)
                  io.stdout(`  warning: ${c.key}: ${w}\n`);
              }
              for (const r of result.repositories) {
                io.stdout(
                  r.checkout
                    ? `  repository ${r.repo}: ${r.checkout}\n`
                    : `  repository ${r.repo}: no checkout; map it with: ofs checkout ${r.repo} <dir>\n`,
                );
              }
              for (const w of result.warnings) io.stdout(`  warning: ${w}\n`);
            }
            setExitCode(EXIT.ok);
          } catch (error) {
            setExitCode(reportError(io, error));
          }
        },
      );
  },
};
