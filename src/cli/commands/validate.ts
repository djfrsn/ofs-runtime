import { validateFactory } from '../../load/index.js';
import { countBySeverity } from '../../load/diagnostics.js';
import type { CliCommand } from '../context.js';
import { formatDiagnostic, formatSummary } from '../format.js';

/** `ofs validate <dir> [--json]`: exit 0 only for a valid factory. */
export const validateCommand: CliCommand = {
  register(program, { io, setExitCode }) {
    program
      .command('validate')
      .description('Validate a factory directory against OFS v0.2.0 and the x-ofs extension')
      .argument('<dir>', 'factory root (the directory holding factory.yaml)')
      .option('--json', 'print diagnostics as JSON')
      .action(async (dir: string, opts: { json?: boolean }) => {
        const { diagnostics } = await validateFactory(dir);
        const { errors, warnings } = countBySeverity(diagnostics);
        if (opts.json) {
          // Diagnostics only: never machine paths.
          io.stdout(JSON.stringify({ valid: errors === 0, errors, warnings, diagnostics }, null, 2) + '\n');
        } else {
          for (const d of diagnostics) io.stdout(formatDiagnostic(d) + '\n');
          io.stdout(formatSummary(diagnostics) + '\n');
        }
        setExitCode(errors === 0 ? 0 : 1);
      });
  },
};
