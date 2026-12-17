/** The review prompt: criteria (proof plan or request), the diff (bounded), the runtime's evidence, the brief. */
import { describe, expect, it } from 'vitest';
import { renderDiff, parseNumstat, type TaskDiff } from '../../src/review/diff.js';
import { readReviewContext, type LooseEvent } from '../../src/review/evidence.js';
import { REVIEW_BRIEF, reviewPrompt } from '../../src/review/prompt.js';

const BASE = 'a'.repeat(40);
const HEAD = 'b'.repeat(40);

const patch = (n: number): string =>
  ['diff --git a/src/x.js b/src/x.js', '--- a/src/x.js', '+++ b/src/x.js', '@@ -0,0 +1,' + n + ' @@', ...Array.from({ length: n }, (_, i) => `+line ${i + 1}`), ''].join('\n');

const oneRepo = (text: string): TaskDiff => ({ available: true, repos: [{ repository: 'example/app', base: BASE, head: HEAD, text, files: [{ path: 'src/x.js', added: 3, removed: 0 }] }] });

const check = (stage: string, name: string, passed: boolean): LooseEvent => ({
  type: 'check.ran',
  stage,
  payload: { name, command: 'npm test', passed, exitCode: passed ? 0 : 1, timedOut: false },
});

describe('criteria and evidence', () => {
  it('without proof events: the request is the criterion and the runtime collected no proof evidence', () => {
    const ctx = readReviewContext([check('implement', 'tests', false), check('implement', 'tests', true)], 'Add greet.');
    expect(ctx).toEqual({
      criteriaSource: 'request',
      criteria: [{ text: 'Add greet.' }],
      proof: [],
      checks: [{ stage: 'implement', name: 'tests', command: 'npm test', passed: true, exitCode: 0, timedOut: false }],
    });
    const prompt = reviewPrompt({ title: 'x', context: ctx, diff: renderDiff(oneRepo(patch(3)), 10_000), protocol: 'PROTOCOL' });
    expect(prompt).toContain('The task has no proof plan.');
    expect(prompt).toContain('The runtime collected no proof evidence for this task.');
    expect(prompt).toContain('- stage `implement`, check `tests` (`npm test`): passed');
  });

  it('with a proof plan and evidence: the plan\'s criteria and the latest evidence per criterion', () => {
    const events: LooseEvent[] = [
      { type: 'proof.plan.recorded', payload: { planDigest: 'd1', criteria: [{ id: 'c1', text: 'greet returns Hello', proof: { type: 'test' } }, { id: 'c2', text: 'no other file changes', proof: null }] } },
      { type: 'proof.evidence.collected', payload: { criterionId: 'c1', proofType: 'test', status: 'fail', summary: 'first run' } },
      { type: 'proof.evidence.collected', payload: { criterionId: 'c1', proofType: 'test', status: 'pass', summary: 'node --test passed', extra: 1 } },
      { type: 'proof.evidence.collected', payload: { criterionId: 'c2', proofType: 'diff', status: 'needs_human', summary: '' } },
    ];
    const ctx = readReviewContext(events, 'ignored request');
    expect(ctx.criteriaSource).toBe('proof-plan');
    expect(ctx.criteria).toEqual([{ id: 'c1', text: 'greet returns Hello' }, { id: 'c2', text: 'no other file changes' }]);
    expect(ctx.proof).toEqual([
      { criterionId: 'c1', proofType: 'test', status: 'pass', summary: 'node --test passed' },
      { criterionId: 'c2', proofType: 'diff', status: 'needs_human', summary: '' },
    ]);
    const prompt = reviewPrompt({ title: 'x', context: ctx, diff: renderDiff(oneRepo(patch(3)), 10_000), protocol: 'PROTOCOL' });
    expect(prompt).toContain('- `c1` greet returns Hello');
    expect(prompt).toContain('- `c1` (test): pass: node --test passed');
    expect(prompt).not.toContain('ignored request');
  });

  it('orders the prompt: brief, factory instructions, criteria, change, evidence, result protocol', () => {
    const ctx = readReviewContext([], 'Add greet.');
    const prompt = reviewPrompt({ title: 'stage `review`', context: ctx, diff: renderDiff(oneRepo(patch(3)), 10_000), instructions: 'Look at names.', protocol: 'PROTOCOL' });
    const at = (s: string) => prompt.indexOf(s);
    expect(at(REVIEW_BRIEF)).toBeGreaterThan(0);
    expect(at('Assume the change is wrong')).toBeGreaterThan(0);
    const order = ['## Your brief', '## Additional instructions from the factory', 'Look at names.', '## Acceptance criteria', '## The change', '## Evidence collected by the runtime', '## Your result', 'PROTOCOL'];
    expect(order.map(at)).toEqual([...order.map(at)].sort((a, b) => a - b));
    expect(order.every((s) => at(s) >= 0)).toBe(true);
  });
});

describe('the diff in the prompt', () => {
  it('is bounded, ends on a whole line and says it was truncated, listing every changed file', () => {
    const full = patch(2000);
    const rendered = renderDiff(oneRepo(full), 500);
    expect(rendered.truncated).toBe(true);
    expect(rendered.bytes).toBe(Buffer.byteLength(full));
    expect(rendered.text).toContain(`**The diff was truncated**: it has ${Buffer.byteLength(full)} bytes and only the first 500 are shown.`);
    expect(rendered.text).toContain('- src/x.js (+3 -0)');
    const body = rendered.text.slice(rendered.text.indexOf('```diff') + 8, rendered.text.indexOf('\n```'));
    expect(Buffer.byteLength(body)).toBeLessThanOrEqual(500);
    expect(body.split('\n').every((l) => l === '' || /^(diff|---|\+\+\+|@@|\+line \d+)/.test(l))).toBe(true);
  });

  it('is shown whole when it fits, and says so when there is nothing to show', () => {
    expect(renderDiff(oneRepo(patch(3)), 10_000)).toMatchObject({ truncated: false });
    expect(renderDiff(oneRepo(''), 10_000).text).toBe('The diff is empty: the task changed no committed file.');
    expect(renderDiff({ available: false, reason: 'a plain folder', repos: [] }, 10).text).toBe('No diff is available: a plain folder.');
  });

  it('parses numstat output, binary files included', () => {
    expect(parseNumstat('3\t1\tsrc/a.js\n-\t-\timg.png\n')).toEqual([
      { path: 'src/a.js', added: 3, removed: 1 },
      { path: 'img.png', added: 0, removed: 0 },
    ]);
  });
});
