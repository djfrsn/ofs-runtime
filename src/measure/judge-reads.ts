/**
 * Which version of what a scorer's judge reads this is (docs/measure.md, "What the judge reads").
 * It is part of a scorer's digest and written in an agreement record, so a change of what the judge
 * reads makes earlier scores, labels and records count no more, as a changed rubric does: raise it
 * with every such change. 1, never written down: the agents' own account and the gate answers.
 * 2: the change and the code, and no other verdict.
 */
export const JUDGE_READS = 2;
