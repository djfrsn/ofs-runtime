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

Test your change with the quick commands, as often as you like: `npx tsc --noEmit -p .`,
`npm run format`, `npm run pins`, and `npx vitest run <the test files or folders of the area you
changed>`.

Do **not** run the whole gate (`npm run check`) or the whole suite (`npm test`, `npx vitest run`
with no path) yourself. The runtime runs the install and `npm run check` when you end your turn.
If that run fails, you get its output in this same conversation and fix what it names; nothing
is lost by letting the runtime find it, and a run of your own only repeats it.

If the runtime's run failed in a test your change cannot have touched, run that test file alone.
If it passes alone, say so in your summary and name the test; do not raise a timeout, add a retry
or skip the test.

`npm run check` is the quality gate (`docs/quality.md`). New code meets every rule. Never raise a
pin in `quality/pins/`, never add a comment that switches a check off, and never weaken a
configuration file of the gate to make a finding go away: fix the code. When your change removes
a pinned finding, run `npm run pins:lower` and commit the lowered pins.

When a review listed findings, fix each one, or say in your summary why one is wrong.

Before you finish, read the request once more, sentence by sentence, and check your diff against
each one: the reviewer does the same, and a missed sentence costs a whole round.
