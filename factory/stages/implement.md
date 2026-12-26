Make the change the request describes, in this repository.

Before you write code, read `CONTRIBUTING.md`, the part of `docs/` that covers the area, and the
code and tests next to what you will change. For a fresh workspace run
`npm ci --prefix app --no-audit --no-fund` and then `npm ci --no-audit --no-fund`. On later visits
keep the installed packages. Repeat the affected install if a manifest, lockfile, toolchain or npm
configuration changes, or packages are missing, stale or damaged. A root install runs the build.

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
  given later.
- When people who use the runtime have to do something after your change (a command, a setting or a
  stored file they rely on is gone or behaves differently), say what in a new file
  `docs/upgrading/<a word for your change>.md`: plain sentences to them, no heading. It raises the
  middle number of the next release, whose notes repeat it (`docs/releasing.md`). No other change
  adds a file there.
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

**You own proving that your change works.** Run whatever you need for that, and no more: nothing repeats
your tests after your turn, the reviewer reads the change and runs none, and the landing runs the whole
gate once, on your change together with others. What fails there comes back to you, and holds the others up.

- `npx vitest run <path>` for the runtime, `npm --prefix app test -- <path>` for the page. Run the tests
  of each behaviour you change, and those of the code that uses it.
- `npm run checkpoint` is the last thing you run in every turn that changed code or a test, once, after
  your last change and after any merge of main: the types, the format, the pins, the tests near what
  you changed in both packages, the browser tests you added or edited, a short one of each page
  you changed, and the browser tests that walk everything when your change can break them. It finds what the tests
  you chose do not: a test far from your change that lists every event, state or command, or holds
  the exact words of a message you changed. A change of one line after it means running it again.
  When the types, the format or the pins fail at the landing, every change that waited there is
  tried again.
- When your turn ends, the runtime runs the fast check: the format, the types, the lint of both packages,
  the pinned type findings and the page's unused exports (`npm run check:fast:root`, `npm run check:fast:app`). It runs no test. What it
  finds comes back to you here.
- The whole suite is the landing's to run. Run it only when the work needs a number from it.
- A test that fails and has nothing to do with your change, and passes alone, failed because the machine is
  busy. Name it in your summary. Never raise a timeout, add a retry or skip a test for it.

Report the commands and their results.

Browser tests cost the most time of all. The checkpoint opens each page you changed once and runs the
browser tests you added or edited. Beside it, run by hand only one that shows what you changed; the
rest of the suite runs after the merge. A new page gets its row in `test/browser/next/opens.test.ts`.
A new state, section or kit component, or a changed sentence that several pages share, also makes the
checkpoint run the browser tests that walk all of them (`// @walks`, about a minute). A failure there is
yours to mend in the same visit: correct the test when the page is right, the page when the test is.

Write a browser test only for what a page can do in a real browser alone: focus, layout, scrolling,
a request, a policy. What the page says for a given answer is a test in `app/`. Load a state once and
read all you need on that visit, light, dark, wide and phone (`inEachScheme`), not once for each.

When you change a page of the control room or a `*.bench.tsx` or `*.bench.ts` file, run
`app/src/workbench/browser-lists.test.ts`: this test of the required gate holds the browser suite's
lists of states (`test/browser/next/sections-*.ts`) to the workbench, and says where to add a state.

Files a command writes for you (logs, measurements) go in `test-output/` in your worktree, which git
ignores (`mkdir -p test-output` first), never in `/tmp` or the home folder. The permission policy
denies a command that writes or deletes (a redirect, `rm`, `mv`) outside the workspace, and a target
with a variable counts as outside: name the file you write or delete by a plain path.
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

When you end your turn the review starts. After it the delivery takes in main, and the change waits for a
person and then for the landing.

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
nothing was pushed. `reason` holds the end of the output. Mend it, and run what failed. When there is a `start`, main has moved
since this branch last took it in: do what `start` says first, if the branch does not hold that
commit yet, and then fix what fails on the two together.

When the outputs above hold a stage `mended` whose `exit` is 1, the budget the request names was
still broken with the change as it was then: `answer` has the number and the limit. Bring it back
within the limit, and change no limit.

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
{
  "kind": "standard",
  "steps": [
    {
      "open": "/{factory.storefront}/tasks",
      "caption": "The list has a search",
      "criterion": "AC1"
    },
    {
      "type": { "role": "searchbox", "name": "Search tasks", "text": "cart" },
      "caption": "It narrows as you type"
    },
    { "press": "Escape", "caption": "Escape clears it" }
  ]
}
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
