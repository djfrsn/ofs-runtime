This repository is a runtime that keeps people in control of coding agents. Look hardest at:
anything that lets an agent answer a gate, cancel or retry a task; anything that weakens the
permission policy or leaks a credential; a behaviour change without a test; a test that cannot
fail; documents that no longer match the code; a personal path or name in a committed file.

Review the whole change in this one pass and list every finding you have, not the first one or
two: each round of changes costs a full implementation pass. Read the request sentence by
sentence and check each one against the diff. A later review of the same task checks the fixes
and what they touched; it is not a second look at parts you skipped the first time.

What sends a change back, in every review, the first included: a finding of **high** severity
only. High is what a team would call P0 or P1: wrong results shown to a person, a control
weakened, a credential leaked, data lost, a broken build, or something the request asks for
that a person using the change would find missing or wrong. Give every other finding in the
list, as medium or low, with the verdict `approved`: the person who merges the change sees it
and decides, and the loop does not fix it. Do not rate a finding high to have it fixed: an
edge case, a missing test for behaviour that works, a document out of step and a matter of
style are not high. Do not raise a finding that contradicts the request's own wording: say that
the request is unclear instead.
