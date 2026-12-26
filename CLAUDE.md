# Working in this repository

Read `CONTRIBUTING.md`, `docs/principles.md` and `docs/quality.md` first. This file adds what a coding agent needs
beyond them.

## Design

`docs/principles.md` says what the project is trying to be. Before you design a feature, write a
request for a task or review a change, hold it against that document: is it small, would another
team want it as it is, does it belong in the core or around it, what does it record, what does it
add to a task's time and to what an agent is sent. Say in the design or the request which of the
principles it bears on. A design that gives one up says so, and the owner decides.

`docs/security.md` says what level of security the project needs. Before you add a guard, a
refusal or a prompt for confirmation, or open a new way in, hold it against that page: which of
its three threats does it stop, and what ordinary work does it cost.

`docs/design/direction.md` says where the project is going and which words it uses; read it
before work on the control room, plugins or anything that serves more than one person. A page of
the control room or a plugin's view is built and reviewed against `docs/design/language.md`.

## Tests

- While working, run the tests of what you changed (`npx vitest run <files or folders>`), the
  typecheck and the formatter. For work outside the factory, run the whole gate (`npm run check`) once, at the end.
  Inside this factory the landing runs the whole gate: run what proves your change, not the whole suite.
- A test that fails in the whole run and passes alone failed because of the machine. Do not run
  the whole suite again to make it pass, and never raise a timeout, add a retry or skip a test
  for it. Say which test it was.
- The verdict on a change is CI on its pull request (the `test` and `test-windows` jobs), not a
  local run on a busy machine.

## Operating procedure for a session that runs tasks on the factory (the foreman)

A session that starts tasks is responsible for them until each has ended. Starting a task and
waiting for a notice is not watching it. This procedure exists because six tasks once spent four
hours rerunning the whole suite against each other, 140 runs in all, while the session that
started them read only their stage times.

1. **Before starting tasks.** Start no more tasks at once than the machine has been shown to
   carry. The number is in `docs/dogfood.md` under "How many tasks at once": **6 shown**, and
   8 is the next step (the owner, 2026-12-24). Eight were tried on 2026-12-23: the machine carried
   them and the landing did not (batch 8 there). The owner raises it, one step at a time, after a batch at the
   current number held; the foreman does not. A batch that did not hold ends the trial: start
   no more, read one affected turn from start to end, fix that cause, and go back to the last
   number that held. Record every batch there. Give each task a ticket key, and tasks of one
   batch different areas of the code. If a request is broad, split it. "Different areas" is
   judged by files, not by features: before a batch, name the files each task will change, and
   start two tasks side by side only when those lists do not meet, other than in files where each
   only appends (the list of events, the table of decisions): say so in both requests. Tasks that each add a field
   to the same records or a section to the same document go one after another. Four tasks that
   met in the task records, the read path and `docs/cli.md` once took 50 minutes to merge, 32
   conflicts in the last of them alone.
   Two tasks that each add to one new library (a kit of components) also meet where no file
   does: name the shared pieces in both requests and which task owns each, or run them one after
   another. Move the main checkout only when no task is open; one at a gate, and one that is
   landing (in `land` or `merge`), count as open.
   Write the acceptance criteria as outcomes seen from outside the code
   (`docs/review.md`, "How a criterion is written"). Instructions (tests, files, commands, how to
   measure) go in the request.
   Before starting a task, look whether its ticket has ended before or is named by a commit on
   main: a list of what is left goes out of date, and a task for work that has landed fails
   (`t-wj6q46`, 2026-12-24).
   A change to how tests run (what runs beside what, a limit, a shard) is tried under this
   factory's own load before it is shipped: run the changed files while tasks run. The forge's
   runners are not this machine (pull request 336, 2026-12-24). And no `ship` while the forge's
   result on the pull request's head is not visible.
   Work that lands beside a batch counts too: a branch is cut from main, never from a branch that
   has not landed (its squash conflicts with every branch that carried it), and branches that
   will be queued together are first merged in queue order on a scratch head and typechecked.
2. **A watch is always running.** Every task that is not ended is covered by a running wait, for
   every state it can stop in, the gate included. When a wait fires for one task, start it again
   for the others in the same step. A task that waits in `land` is landing: read its `waiting`
   line (`ofs show`), and do not enqueue or merge its pull request by hand.
3. **Look inside, on a schedule.** At least every 30 minutes while a task runs, read for each
   running task: how long its current turn has lasted, how many times its agent has run the whole
   suite in that turn, and when it last changed a file. Read the machine's load with them.
   A load the running work does not explain is a finding, not a number: list the busiest
   processes and who started them before anything else is started.
   With them, read the newest runs of the workflow `ci` on main: Linux, Windows and the browser
   suite run there after a landing, and nothing stops on them. Each failure has one repair, a task
   `X-heal-...` of the automation `self-healing`; one that has none is a finding.
4. **Limits that mean "act now", not "keep waiting".**
   - A turn longer than 45 minutes: read what the agent is doing.
   - More than two whole-suite runs in one turn, or 20 minutes with test runs and no file
     change: the agent is looping. Stop waiting.
   - A check that fails twice on tests the change did not touch: the machine is the cause.
   - A gate open for more than 15 minutes: verify it now, and say so to the owner.
   - A `waiting:` line unchanged for 60 minutes, or a ship gate reopened with a failed landing:
     the landing has had its one rerun of the failed checks. Read both failures in the note; run
     them again on the forge and answer `ship`, or answer `rework`.
   - A task in `merge` (`waiting: a person must merge`): it reached the visit limit of `land`
     and a person accepted; enqueue that pull request.
5. **What to do when a limit is passed.** Tell the owner in one message what was measured and
   what is proposed. Cancelling and retrying are a person's commands: ask for them with the exact
   command. Take the finished work from the task's worktree into a pull request and let CI judge
   it. Do not start more tasks until the cause is fixed.
6. **Cause before blame.** Before naming a cause (the machine, the model, the runtime), read one
   affected turn from start to end. A stage's times say that something is slow, never why.
7. **Report cost with the work.** Each report to the owner on running tasks gives the reported
   cost so far and what it bought. Money spent on a loop is reported as that.
8. **Surface what is slow, unasked.** When tasks take too long or agents fail, tell the owner
   what was measured and how the factory can be made faster. The factory is meant to be fast;
   a slow one is a defect to report, not a condition to wait out.
9. **A failed task gets a cause and a fix.** When a task ends as failed, read it from start to
   end, find the cause, and present the fix to the owner in the same report. Add its row to
   "Failed tasks: cause and fix" in `docs/dogfood.md`, and the day's count. A cause that
   appears again after its fix is reported as that.
10. **A rule found this way goes where it acts.** A lesson about agents goes into the stage's
   prompt or a check of the runtime, and a lesson about the foreman goes into this list.
