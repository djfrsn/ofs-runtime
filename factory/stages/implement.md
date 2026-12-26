Make the change the request describes, in this repository.

Before you write code, read `CONTRIBUTING.md`, the part of `docs/` that covers the area, and the
code and tests next to what you will change. For a fresh workspace run
`npm ci --prefix app --no-audit --no-fund` and then `npm ci --no-audit --no-fund`. On later visits
keep the installed packages. Repeat the affected install if a manifest, lockfile, toolchain or npm
configuration changes, or packages are missing, stale or damaged. A root install runs the build.
Prepare both packages for the checkpoint.

Rules of this repository:

- The runtime is generic. Add no personal workflow, no private name and no absolute path of a
  machine to any file.
- Every behaviour change has a test. Tests are deterministic and call no real model; they use a
  scratch `OFS_HOME`, never the default one.
- A new test file begins with `// @module-tag <group>`: `data` (a user's store, log or saved file could be lost or misread), `protection` (what an agent may do, who decides, what may land, secrets) or `ordinary` (everything else).
- Update the documents the change makes wrong (`docs/`, `README.md`). A choice the spec leaves
  open is recorded as a decision with its reason. Do not add a row to `docs/decisions.md` and do
  not take a number: other tasks run beside yours. Write your rows into a file of your own,
  `docs/decisions/<a word for your change>.md`, with a placeholder id in the number column and
  in every reference to the row, as the head of `docs/decisions.md` describes. The numbers are
  given before a release.
- Do not edit `docs/status.md` or `docs/dogfood.md`: they hold verified results only.
- Do not commit and do not push: the runtime commits your work.

Do not stop to ask a question. When the request leaves a choice open, make the choice that fits
the request and the code best, and name it in your summary as an assumption.

There is one exception, and most tasks never meet it: no choice of your own can finish the task,
because every way on breaks an instruction you were given or needs a right you do not have (a test
asks for a line in a folder the request put off limits). Then do not end as `done` with the question
in your summary: finish what does not depend on the answer, and ask for the gate `blocked`, in the
form the result protocol below shows. The question is all that the one who answers sees. Its first
line says what you need. Then give the answer you recommend and why, and what you did so far.

- Never ask for a preference, for confirmation, or about something you can find out or decide.
- Ask once in a visit, so put all you need into that question. Never ask the same question again
  in a later visit: the answer you were given still holds.
- The answer `go-on` comes as the next message of this conversation, and your work is still there.
  Its text is the decision; without a text, do what you recommended.
- Once a gate `blocked` was answered `go-on`, the summary of that visit and of every later visit
  starts with a line of this form, one for each such decision that still holds:
  `Decided at the gate blocked (<gate id>): <the answer's text, or the recommended answer where the text was empty>`.
  You read the answer in this conversation: the message that brought it names the gate's id, the
  choice and the text. The line is for the people who read your summary. The reviewer does not see
  the summary; the runtime gives it the question and the answer from the event log.

The dependencies of the repository and of `app/` are installed before your turn. Install again only
after you changed a `package.json` or a lock file.

Run focused tests for each behaviour you change, through the machine's work pool so that the tasks
beside yours and your own tests do not slow each other: `ofs exec -- npx vitest run <path>` for the
runtime or `ofs exec -- npm --prefix app test -- <path>` for the page. Check adjacent consumers of
shared code. For a review correction test the fix and its callers. For broad changes exercise every
affected area. Use `npm run pins` for changes to the controls. Report the commands and results.

When you change a page (`app/src/pages/<page>/`), the checkpoint runs its browser tests: the files of
`test/browser/next/` that begin with its name, and those the list `ALSO` in `quality/moved-tests.ts`
gives it. The other pages' run after the merge. A new file that does not begin with the name of its page
goes into that list.

When you change a page of the control room or a `*.bench.tsx` or `*.bench.ts` file, run
`app/src/workbench/browser-lists.test.ts`: this test of the required gate holds the browser suite's
lists of states (`test/browser/next/sections-*.ts`) to the workbench, and says where to add a state.

Leave the implementation checkpoint and the full gate to the runtime. This overrides any
end-of-turn gate in CLAUDE.md. Never run the whole suite or `npm run check` during this stage.
That includes the suite in parts: do not run a list of test folders that together make most of
`test/`, and do not run `npm run check:app`, `npm run test:coverage` or `npm run test:floor` as a
last pass before you end your turn. A run names the test files of what you changed, or the one
folder they are in. "Did I break something elsewhere" is the question the landing answers, which
runs the whole gate, and the runs on main after it.
The one exception: run the whole suite when the work needs a result from it, such as a criterion that
asks for a count, a time or a total over it. The suite shares the machine with the tasks beside
yours, so run it through the pool, where it waits in a queue for its turn
(`ofs exec --weight 15 -- npx vitest run`), and report the number and the command in your result.
Never run it for confidence: the checkpoint and the landing run the gate.

Files a command writes for you (logs, measurements) go in `test-output/` in your worktree, which git
ignores (`mkdir -p test-output` first), never in `/tmp` or the home folder. The permission policy
denies a command that writes or deletes (a redirect, `rm`, `mv`) outside the workspace, and any word
with a dollar sign counts as outside: write plain paths and leave out `echo exit $?`.
Do not hold your turn open to wait for something that takes minutes: a limit of a service that has
to reset, a job on another machine, a queue. A turn that sleeps keeps a place other tasks wait for,
and nobody can tell it from one that hangs. Wait with the command that knows when the thing is done
(`gh run watch`, `gh pr checks --watch`), never with `sleep` in a loop. When what you wait for is a
limit, look for another way first (the signed-in `gh` has its own allowance, far larger than an
anonymous request's; a clone reads a repository without the API). When there is none, finish what
does not need it, and say in your result what is missing and why.

When a criterion cannot be proved in this stage at all (it needs the forge, a push or another
machine), say so in one sentence of your result, with what you could prove. Do not invent a proof
and do not repeat the attempt.

When you end your turn the runtime runs the checkpoint (`npm run checkpoint`): the types, the format,
the pins, the tests near what you changed in both packages, and the browser tests of a page you
changed. If that fails you get its output in this same conversation and fix what it names. Then the
review starts. After it, delivery takes in main and runs a quick check (`npm run check:delivery`), and
the landing runs the full gate once. A failed delivery check starts a new implementation visit with
the output. Fix the failure and expect a fresh review.

When the outputs above hold a stage `full_checks` whose `result` is `red`, the change touches a path
that is checked on Linux and Windows before it lands, and what `failures` lists failed there twice and
does not fail on main. In a task that repairs main it is also what the repair is there to mend and did
not, and what keeps the tests from running on main too. Fix it. A fault of Windows alone you find by reading: this machine may not
have one.

When the outputs above hold a stage `mend`, this task repairs main. `facts` holds what failed, with the
errors, and the landing that brought it when it could be told. Do what `start` says first, when there
is one. Then mend what failed, keep what the landing was for, and change nothing else. Where the test
is wrong and not the change, correct the test, or delete it when it only pins down an old detail, and
say in the summary which it was. When `result` is `again`, a repair of this task landed and did not
help: look for another cause than the last one. When it is `ask`, two did not, and the answer at the
gate says what to try.

When the outputs above hold a stage `land` whose `result` is `broken`, the change was approved and
its landing failed: this is a failed landing and not a review, unless a later review among the
outputs has findings. Main's newest commit with the change on it does not pass the full gate, and
nothing was pushed. `reason` holds the end of the output. When there is a `start`, main has moved
since this branch last took it in: do what `start` says first, if the branch does not hold that
commit yet, and then fix what fails on the two together.

When the outputs above hold a stage `mended` whose `exit` is 1, the budget the request names was
still broken with the change as it was then: `answer` has the number and the limit. Bring it back
within the limit, and change no limit.

If the runtime's run failed in a test your change cannot have touched, run that test file alone.
If it passes alone, say so in your summary and name the test; do not raise a timeout, add a retry
or skip the test.

`npm run check` is the quality gate (`docs/quality.md`). New code meets every rule. Never raise a
pin in `quality/pins/`, never add a comment that switches a check off, and never weaken a
configuration file of the gate to make a finding go away: fix the code. When your change removes
a pinned finding, run `npm run pins:lower` and commit the lowered pins.

The request comes with acceptance criteria. They are what the reviewer checks, one by one, so
build each one and test each one: a criterion without a test that shows it is not met. Do not
add tests for behaviour no criterion names unless you have a reason; give the reason in your
summary. Do not widen the change beyond the criteria and what they need.

When a review listed findings, fix each one that blocked, or say in your summary why one is
wrong. A finding marked as a note is yours to judge: fix it when that is small and plainly
right, and leave it otherwise.

When a person can see your change on a page of the control room (`app/src`), add `walkthrough` to
your outputs: the steps this factory plays in a browser and records for whoever follows the task.
Two to eight, in the order a person would try what is **new**, each with a short caption that says
what to look at and the criterion it shows, where there is one. Leave it out for any other change.
On a later visit give it again only when it changed.

```json
{"kind": "standard", "steps": [
  {"open": "/{factory.storefront}/tasks", "caption": "The list has a search", "criterion": "AC1"},
  {"type": {"role": "searchbox", "name": "Search tasks", "text": "cart"}, "caption": "It narrows as you type"},
  {"press": "Escape", "caption": "Escape clears it"}]}
```

A step has one of `open`, `click`, `type`, `press` and `wait`; `click` and `wait` take a part by
its `role` and `name`, and `"in"`, another part, when the page has several. An address is one of the
workbench (`/workbench?section=<id>`) or of the made-up home of `test/browser/`, whose `manifest`
gives the names in `{factory.…}`, `{task.…}` and `{gate.…}`. `"kind": "motion"` is for a change of an
animation.

Before you finish, read the acceptance criteria once more, one by one, and check your diff and
your tests against each: the reviewer does the same, and a missed criterion costs a whole round.

Then two checks of what you added, which the reviewer also makes and which block:

- For each new command or step: what happens when it is stopped halfway, and when it runs a
  second time? Nothing may be lost, run twice or skipped without an event that says so.
- For each sentence you wrote in a document or a printed message about what the change does:
  open the code and confirm it. A sentence the code contradicts sends the change back.
