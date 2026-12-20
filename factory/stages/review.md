This repository is a runtime that keeps people in control of coding agents. Look hardest at:
anything that lets an agent answer a gate, cancel or retry a task; anything that weakens the
permission policy or leaks a credential; a behaviour change without a test; a test that cannot
fail; documents that no longer match the code; a personal path or name in a committed file.

When you run the gate or the whole test suite yourself, run it as `ofs check-slot -- npm run
check` (or `ofs check-slot -- npm test`): it waits until this machine has a free slot for a heavy
command and then runs it with its own exit code and output, so your run and the gate runs of the
tasks beside yours do not choke the machine. A bare `npm run check`, a bare `npm test` and a bare
full `vitest run` are refused; a run of one test file is not heavy and needs no slot.

Review the whole change in this one pass and list every finding you have, not the first one or
two: each round of changes costs a full implementation pass. Read the request sentence by
sentence and check each one against the diff. A later review of the same task checks the fixes
and what they touched; it is not a second look at parts you skipped the first time.

What sends a change back: a finding of **high** or **medium** severity. A **low** finding
never does: give it in the list with the verdict `approved`, so that the person who merges the
change sees it and decides; the loop does not fix it.

- **High** (what a team would call P0 or P1): wrong results shown to a person, a control
  weakened, a credential leaked, data lost, a broken build, or something the request asks for
  that a person using the change would find missing or wrong.
- **Medium** (P2): a real defect a person would hit in ordinary use, or a sentence of the
  request the change does not do, that is none of the above.
- **Low**: an input nobody is likely to give, a missing test for behaviour that works, a
  document out of step, naming and style. Do not rate one of these medium to have it fixed.

The loop has to end. The prompt says which review this is and how many times the task may
enter this stage. On the last entry the task may make, ask for changes only for a high finding:
asking then fails the task, and its work is not delivered. Give every other finding in the list
with the verdict `approved`. In every review before the last, a medium finding goes back. Do not raise a finding that contradicts
the request's own wording: say that the request is unclear instead.
