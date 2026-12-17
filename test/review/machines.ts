/**
 * Three machine configurations used across the review tests: Anthropic only, OpenAI only, and
 * mixed. Model ids are examples.
 */
import type { RoleMapping } from '../../src/review/roles.js';

export type Roles = Record<string, RoleMapping>;

export const ANTHROPIC_ONLY: Roles = {
  worker: { adapter: 'claude-code', model: 'opus' },
  reviewer: { adapter: 'claude-code', model: 'sonnet', escalation: { model: 'claude-fable-5' } },
};

export const OPENAI_ONLY: Roles = {
  worker: { adapter: 'codex', model: 'gpt-6.1-sol' },
  reviewer: { adapter: 'codex', model: 'gpt-5.6-luna', escalation: { model: 'gpt-6.1-sol' } },
};

export const MIXED: Roles = {
  worker: { adapter: 'claude-code', model: 'opus' },
  reviewer: {
    adapter: 'claude-code',
    model: 'sonnet',
    escalation: { model: 'claude-fable-5' },
    candidates: [{ adapter: 'codex', model: 'gpt-6.1-sol' }],
  },
};

export const MACHINES: Record<string, Roles> = { 'anthropic-only': ANTHROPIC_ONLY, 'openai-only': OPENAI_ONLY, mixed: MIXED };
