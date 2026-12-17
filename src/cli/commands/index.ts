import type { CliCommand } from '../context.js';
import { resolveCommand } from './resolve.js';
import { validateCommand } from './validate.js';

/** Every CLI command, in help order. Later milestones append theirs here. */
export const commands: readonly CliCommand[] = [validateCommand, resolveCommand];
