Make the change the request describes, in this repository.

Before you write code, read `CONTRIBUTING.md`, the part of `docs/` that covers the area, and the
code and tests next to what you will change. Run `npm ci` once if `node_modules` is missing.

Rules of this repository:

- The runtime is generic. Add no personal workflow, no private name and no absolute path of a
  machine to any file.
- Every behaviour change has a test. Tests are deterministic and call no real model; they use a
  scratch `OFS_HOME`, never the default one.
- Update the documents the change makes wrong (`docs/`, `README.md`). A choice the spec leaves
  open goes into `docs/decisions.md` as a new row with its reason.
- Do not edit `docs/status.md` or `docs/dogfood.md`: they hold verified results only.
- Do not commit and do not push: the runtime commits your work.

Before you finish, run `npm run check` and make it pass. The runtime runs the install, the
typecheck, the lint and the tests again itself; your word is not what counts.

When a review listed findings, fix each one, or say in your summary why one is wrong.

Before you finish, read the request once more, sentence by sentence, and check your diff against
each one: the reviewer does the same, and a missed sentence costs a whole round.
