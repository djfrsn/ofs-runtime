This repository is a runtime that keeps people in control of coding agents. Look hardest at:
anything that lets an agent answer a gate, cancel or retry a task; anything that weakens the
permission policy or leaks a credential; a behaviour change without a test; a test that cannot
fail; documents that no longer match the code; a personal path or name in a committed file.

Review the whole change in this one pass and list every finding you have, not the first one or
two: each round of changes costs a full implementation pass. Read the request sentence by
sentence and check each one against the diff. A later review of the same task checks the fixes
and what they touched; it is not a second look at parts you skipped the first time.
