import { accessSync, constants, existsSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import { resolveAdapters, type AdapterConfig } from '../../harness/adapters.js';
import { findCheckout } from '../../registry/registry.js';
import { git, workTreeRoot } from '../../registry/git.js';
import { repoLabel } from '../../registry/remote.js';
import { FactoryNotRunnableError } from '../../runtime/runtime.js';
import type { CliCommand } from '../context.js';
import { EXIT } from '../exit.js';
import { formatDiagnostic } from '../format.js';
import { json, withRuntime } from '../shared.js';

export interface DoctorCheck {
  status: 'ok' | 'warn' | 'fail';
  check: string;
  detail: string;
}

const MIN_NODE_MAJOR = 24;

function onPath(command: string, env: NodeJS.ProcessEnv): string | undefined {
  if (isAbsolute(command)) return existsSync(command) ? command : undefined;
  for (const dir of (env.PATH ?? '').split(delimiter).filter(Boolean)) {
    const candidate = join(dir, command);
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      // not here
    }
  }
  return undefined;
}

/** An adapter's command, and for a Node entry script (the Claude preset) that the script exists. */
function adapterFound(adapter: AdapterConfig, env: NodeJS.ProcessEnv): { found: boolean; what: string } {
  const command = onPath(adapter.command, env);
  if (!command) return { found: false, what: `${adapter.command} not found on PATH` };
  const script = adapter.args[0];
  if (script !== undefined && isAbsolute(script) && /\.[cm]?js$/.test(script)) {
    return existsSync(script) ? { found: true, what: 'adapter entry found' } : { found: false, what: 'adapter entry script is missing (reinstall ofs-runtime)' };
  }
  return { found: true, what: `${adapter.command} found` };
}

/** `ofs doctor [--json]`: checks this machine without sending a prompt to any model. */
export const doctorCommand: CliCommand = {
  register(program, context) {
    program
      .command('doctor')
      .description('Check Node, git, the adapters and every registered factory (sends no prompt to any model)')
      .option('--json', 'print as JSON')
      .action((opts: { json?: boolean }) =>
        withRuntime(context, async (runtime) => {
          const checks: DoctorCheck[] = [];
          const add = (status: DoctorCheck['status'], check: string, detail: string) => checks.push({ status, check, detail });

          const major = Number(process.versions.node.split('.')[0]);
          add(major >= MIN_NODE_MAJOR ? 'ok' : 'fail', 'node', `v${process.versions.node}${major >= MIN_NODE_MAJOR ? '' : ` (needs ${MIN_NODE_MAJOR} or later)`}`);

          try {
            const version = await git(runtime.cwd, ['--version']);
            add(version.code === 0 ? 'ok' : 'fail', 'git', version.stdout.trim() || 'git did not answer');
          } catch (error) {
            add('fail', 'git', (error as Error).message);
          }

          const config = runtime.config();
          add('ok', 'config', `factories: ${config.factories.length}, checkouts: ${Object.keys(config.checkouts).length}, parallel runs: ${config.limits.parallelRuns}`);

          const used = new Set<string>();
          for (const entry of config.factories) {
            const name = `factory ${entry.name} (${entry.id})`;
            if (!existsSync(entry.path)) {
              add('fail', name, `the factory folder is gone: ${entry.path}`);
              continue;
            }
            try {
              const prepared = await runtime.prepare(entry);
              for (const w of Object.values(prepared.effective.workers)) used.add(w.harness.type);
              add('ok', name, `valid${prepared.warnings.length ? ` (${prepared.warnings.length} warnings)` : ''}`);
              for (const repo of prepared.effective.repositories.filter((r) => !r.deferred)) {
                const checkout = findCheckout(config, repo);
                const label = `${name} repository ${repoLabel(repo)}`;
                if (checkout === undefined) add('fail', label, `no checkout; map it with: ofs checkout ${repoLabel(repo)} <dir>`);
                else if ((await workTreeRoot(checkout)) === undefined) add('fail', label, `${checkout} is not a git work tree any more`);
                else add('ok', label, checkout);
              }
              await runtime.release(entry);
            } catch (error) {
              const detail = error instanceof Error ? error.message : String(error);
              const diagnostics = error instanceof FactoryNotRunnableError ? error.diagnostics : [];
              add('fail', name, [detail, ...diagnostics.filter((d) => d.severity === 'error').map((d) => `  ${formatDiagnostic(d)}`)].join('\n'));
            }
          }

          const { adapters } = resolveAdapters(config.adapters);
          for (const [type, adapter] of Object.entries(adapters).sort(([a], [b]) => a.localeCompare(b))) {
            const { found, what } = adapterFound(adapter, runtime.env);
            if (found) add('ok', `adapter ${type}`, what);
            else add(used.has(type) ? 'fail' : 'warn', `adapter ${type}`, `${what}${used.has(type) ? '' : ' (no registered factory uses it)'}`);
          }

          const failed = checks.some((c) => c.status === 'fail');
          if (opts.json) json(context.io, { ok: !failed, checks });
          else {
            for (const c of checks) context.io.stdout(`${c.status.padEnd(4)}  ${c.check}: ${c.detail}\n`);
            context.io.stdout(failed ? 'some checks failed\n' : 'all checks passed\n');
          }
          return failed ? EXIT.failed : EXIT.ok;
        }),
      );
  },
};
