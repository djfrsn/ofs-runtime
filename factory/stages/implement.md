Make the change the request describes, in this repository.

Before you write code, read `CONTRIBUTING.md`, the part of `docs/` that covers the area, and the
code and tests next to what you will change. Run `npm ci` once if `node_modules` is missing.

Rules of this repository:

- The runtime is generic. Add no personal workflow, no private name and no absolute path of a
  machine to any file.
- Every behaviour change has a test. Tests are deterministic and call no real model; they use a
  scratch `OFS_HOME`, never the default one.
- Update the documents the change makes wrong (`docs/`, `README.md`). A choice the spec leaves
  open goes into `docs/decisions.md` as a new row with its reason. Do not take the next number:
  other tasks run beside yours and would take the same one. Write a placeholder id in the number
  column and in every reference to the row, in the form the head of that file describes, with
  a word for your change. The numbers are given when your branch is merged.
- Do not edit `docs/status.md` or `docs/dogfood.md`: they hold verified results only.
- Do not commit and do not push: the runtime commits your work.

Do not stop to ask a question: no one answers during a stage. When the request leaves a choice
open, make the choice that fits the request and the code best, and name it in your summary as an
assumption.

While you work, run only what covers your change: `npx tsc --noEmit -p .`, `npm run format`,
`npm run pins`, and `npx vitest run <the test files or folders you touched>`. Run the whole gate,
`npm run check`, **once**, before you finish. The runtime runs the install and `npm run check`
again itself after your turn, and that run is the one that counts.

If that one run fails in a test your change cannot have touched, run that test file alone. If it
passes alone, the failure came from the machine (other tasks run their suites beside yours), not
from your work: do **not** run the whole gate again, do not raise a timeout, add a retry or skip
the test, and end your turn, naming the test in your summary. Running the whole suite again and
again fixes nothing and slows every other task.

`npm run check` is the quality gate (`docs/quality.md`). New code meets every rule. Never raise a
pin in `quality/pins/`, never add a comment that switches a check off, and never weaken a
configuration file of the gate to make a finding go away: fix the code. When your change removes
a pinned finding, run `npm run pins:lower` and commit the lowered pins.

When a review listed findings, fix each one, or say in your summary why one is wrong.

Before you finish, read the request once more, sentence by sentence, and check your diff against
each one: the reviewer does the same, and a missed sentence costs a whole round.
