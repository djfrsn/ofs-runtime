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

Before you finish, run the whole gate as `ofs check-slot -- npm run check` and make it pass. The
runtime runs the install and `npm run check` again itself; your word is not what counts.

`ofs check-slot` waits until this machine has a free slot for a heavy command and then runs it,
so the gate runs of the tasks beside yours do not choke the machine. It needs no gate and no
person, its exit code and its output are the command's own, and the waiting counts against no
limit of yours. A bare `npm run check`, a bare `npm test` and a bare full `vitest run` are
refused; a run of one test file (`npx vitest run test/exec/store.test.ts`) is not heavy, needs no
slot and is not refused.

`npm run check` is the quality gate (`docs/quality.md`). New code meets every rule. Never raise a
pin in `quality/pins/`, never add a comment that switches a check off, and never weaken a
configuration file of the gate to make a finding go away: fix the code. When your change removes
a pinned finding, run `npm run pins:lower` and commit the lowered pins.

When a review listed findings, fix each one, or say in your summary why one is wrong.

Before you finish, read the request once more, sentence by sentence, and check your diff against
each one: the reviewer does the same, and a missed sentence costs a whole round.
