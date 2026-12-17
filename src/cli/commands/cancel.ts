import { cancelTask } from '../../runtime/human.js';
import type { CliCommand } from '../context.js';
import { EXIT } from '../exit.js';
import { withRuntime } from '../shared.js';

/** `ofs cancel <task> [--reason "..."]` */
export const cancelCommand: CliCommand = {
  register(program, context) {
    program
      .command('cancel')
      .description('Cancel a task that has not finished')
      .argument('<task>', 'task id')
      .option('--reason <text>', 'why (kept in the log)')
      .action((taskId: string, opts: { reason?: string }) =>
        withRuntime(context, (runtime) => {
          const task = cancelTask(runtime, taskId, opts.reason !== undefined ? { reason: opts.reason } : {});
          context.io.stdout(`task ${task.id} in ${task.factory.name} is ${task.status}\n`);
          return EXIT.ok;
        }),
      );
  },
};
