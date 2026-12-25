# Dogfood record

This repository was changed through its own factory, watched in its own control room. This page
is the record: what was asked, what happened, what it cost, where a person or the foreman stepped
in, and what went wrong. Every time and cost is from the event log (UTC, 2026-12-17; five later tasks, of 2026-12-19, have a section of their own near the end). Costs are
the amounts the agents reported; a turn that reported none is counted as "not reported", never as
zero.

## The setup

- **Factory:** [`factory/`](../factory/factory.yaml). The tasks of this record ran through three
  stages: `implement` (the runtime then runs the install, the typecheck, the lint and the tests
  itself), `review` (a different model in a new session), `ship` (a note for a person, and the
  `ship` gate). Since 0.2.5 there is a fourth, `deliver`, between `review` and `ship`: an approved
  change is pushed and its **pull request** opened by the runtime, `ship` means that a person
  merges that pull request rather than a branch on one machine, and `rework` sends the task back
  to `implement` and updates the same pull request ([`delivery.md`](delivery.md)). No task of this
  record has run with it yet.
- **Home:** the default `$OFS_HOME` of one machine. The tests never touch it: a test file that
  creates the default home fails (decision 72).
- **Models:** implementer Claude Opus; reviewer chosen by the review policy, every time Codex
  `gpt-5.6-luna` (independence `different-family`); foreman Claude Sonnet; reporter Claude Haiku.
  At most two tasks ran at once. Changed on 2026-12-19 and 2026-12-20, for tasks started after
  the change: the foreman role on Codex `gpt-6.1-terra`, the reviewer candidate Codex
  `gpt-6.2-sol`, the implementer at reasoning level `medium`, and up to six tasks at once. No
  task has yet ended under the new roles, so nothing is known about them.
- **Two paths out of `ship`** (decision 73). The gate has an `openIf` command: it opens when the
  task changed a file outside `src/ui/`, `src/numbers/`, `test/ui/`, `test/browser/`,
  `test/numbers/` and `docs/`. A change inside those folders completes without a gate, and the
  foreman (the agent that ran this dogfood from outside the factory) ran the evals on the task's
  branch and merged it. Any other change waits at the gate.
- **The foreman's role** stayed outside the factory: writing the requests, watching the control
  room, running `npm run check` and `npm run test:browser` on each finished branch, looking at
  the result in a browser, merging. Slice 1 of the control room (server, overview, task list,
  task timeline) was built before the factory existed; every later piece below is a factory task.

## Who answered the gates: not a person

The plan was that only the owner answers a gate in this home, and that two or three tasks would
be left waiting at open gates. That is not what happened, and the log says so:

- Three tasks waited at the `ship` gate for between 57 and 96 minutes. The owner was away from
  the machine and told the foreman, in chat, to run the three `ofs answer` commands for them.
  Later the owner said that nothing should wait for them at all.
- The foreman entered every gate answer in this record. To do that it had to do what the
  runtime's guard exists to stop: remove the coding-agent marker variables and set
  `OFS_HUMAN_NON_INTERACTIVE=1`. Each answer carries a note that the foreman typed it on the
  owner's instruction. For the last four it first merged the branch locally and ran the evals.
- The log records all seven answers as non-interactive, and the control room shows them as
  "not a person". The numbers view counts 0 gate answers by a person.
- No task waits at a gate at the end of this record.

What this shows about the product: a gate is only as useful as the owner's access to a terminal
on the machine. The control room is read-only and bound to the loopback address by design, so an
owner who is away can neither see it nor answer. That is listed under "Open" below.

## The tasks

| Task | Kind | Request | Path | Outcome | Time | Cost (USD) | Interventions |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `t-fqvu9n` | documents | Say in `docs/review.md` that a copied reviewer suite needs its fixture generator | implement, review (approved), ship: gate not opened | completed; merged `719af70` | 3 min | 0.71 | none |
| `t-yvfr9h` | feature | The Inbox view | implement, review (approved), ship: gate not opened | completed; merged `61582f8` | 29 min | 24.78 | none |
| `t-anmv28` | defect | The test suite failed when run inside an agent session | implement ×2, review ×2 (1 sent back), ship: gate opened | completed; merged `5252b7f` | 20 min to the gate, 96 min waiting | 5.36 | 1 gate answer (foreman, on instruction) |
| `t-us4gfu` | feature | `ofs models <adapter>` | implement, review (approved), ship: gate opened | completed; merged `59ce998` | 14 min to the gate, 82 min waiting | 7.42 | 1 gate answer (foreman, on instruction) |
| `t-x7sjq4` | defect | A benchmark trial that ran nothing because of a provider error counted as a failure | implement ×3, review ×3 (2 sent back), ship: gate opened | completed; merged `8935ec8` | 25 min to the gate, 57 min waiting | 12.34 | 1 gate answer (foreman, on instruction) |
| `t-mmuuec` | feature | The Factory map view | implement ×4, review ×4 (3 sent back), ship: gate not opened | completed on its last allowed visit; merged `9d8ba87` | 95 min | 89.44 | none |
| `t-qmun5w` | defect | The review example still called Claude with every role mapped to Codex: its foreman had no role | implement ×3, review ×3 (2 sent back), ship: gate opened | completed; merged `00b01b5` | 23 min to the gate, 1 min waiting | 14.26 | 1 gate answer (foreman, after its own evals) |
| `t-ecsu23` | feature | The Numbers view | implement ×4, review ×4 (4 sent back) | **failed** at the visit limit; the foreman verified the branch and merged it by hand as `96e1339` | 58 min | 37.56 | merged by hand after the failure; 3 expected test values set by the foreman |
| `t-pm6nj3` | defect | A long agent turn left no trace in the log until it ended | implement ×2, review ×2 (1 sent back), ship: gate opened | completed; merged `e6ebdc2` | 34 min to the gate, 8 min waiting | 27.40 | 1 gate answer (foreman, after its own evals) |
| `t-jsapwn` | feature | The Improve view | implement ×2, review ×2 (1 sent back), ship: gate opened | completed; merged `69828fe` | 46 min to the gate, 3 min waiting | 26.42 | 1 gate answer (foreman, after its own evals) |
| `t-htbf9j` | feature | The Measure view | implement ×3, review ×3 (2 sent back), ship: gate not opened | completed; merged `665af26` | 62 min | 40.64 | merge conflicts with the Improve view, built at the same time, resolved outside the factory |
| `t-kx383j` | fixes | Twenty frictions from the foreman's use of the control room and from a first-time user's walk (see below) | implement ×2, review ×2 (1 sent back), ship: gate opened | completed; merged `8cde16c` | 85 min to the gate, 3 min waiting | 9.59 | 1 gate answer (foreman, after its own evals) |

**Totals.** Twelve tasks of four kinds: six features, four defects, one list of twenty small
fixes, one document change. Eleven completed and one failed. Seven gate answers, none by a
person. The tasks ran for 8 hours 14 minutes in all (creation to the gate or to the end, waiting
at a gate left out), inside 5 hours 52 minutes of wall time, at most two at once.

**Cost: 295.92 USD reported, and the real figure is higher.** Two things are missing from it:

- Every review ran on Codex, whose adapter reports no cost: 28 turns. The control room shows
  them as "28 not reported", never as zero.
- A turn that the runtime cut at its 1800 s limit reports nothing at all, and is not in the "not
  reported" count either, because the count is of turns that returned. Six implementer turns
  were cut (one each in the map, numbers, measure and Improve tasks, two in the fix task): three
  hours of Claude Opus that no number in this record or in the control room holds. The fix
  task's 9.59 USD covers the five minutes after its second cut, the second implement visit and
  the small turns; its first hour is not in it. This is listed under "Open" below.

Every one of the hard checks the runtime ran itself passed on its first run in every task: no
`check.ran` event in this record has `passed: false`. Every send-back came from the reviewer.

## What the foreman changed by hand

These are interventions on the factory or on a result, made outside the factory:

- **The review prompt, twice.** After the map task (three send-backs, one or two findings each)
  the prompt was told to list every finding in one review (`9446a82`). That did not help: the
  next large task was sent back four times, with new findings each time, and failed. The prompt
  now says that from the third review on only a finding of high severity, or a defect an earlier
  fix introduced, sends the work back; the rest are listed with the verdict `approved`
  (`1fedaf6`). The one large task that ran wholly under the new prompt (the Measure view) was sent back twice and approved on its third review.
- **The requests.** The first view requests were prose. From the Numbers view on, each request is
  a closed, numbered list that says "the review checks these points and nothing else".
- **The Numbers view was merged after its task failed.** Its branch passed `npm run check` (827
  tests) and `npm run test:browser` (36) on the foreman's run. Of the reviewer's last two
  findings, one was judged wrong by the foreman (a task with no gate counts as completed with no
  intervention, as the request words it) and one went into the fix task below.
- **Row numbers in `docs/decisions.md`.** Tasks that ran at the same time each took the next free
  number, so every merge conflicted there; the foreman renumbered the rows and the two code
  comments that named them. Later requests were given a number range each.
- **Two views built at the same time were merged by hand.** The Measure and the Improve view ran
  in parallel to save an hour. The second merge conflicted in eight source and document files
  and in every screenshot; a worker outside the factory resolved it, and the foreman ran both
  suites again before the commit (978 tests, 48 browser tests).
- **The runtime process was restarted once** to load a new build. The turn in flight (4 seconds
  old) was cut, logged as an error, and asked again: resume worked as designed.

## Frictions

Each item is something that sent the foreman out of the control room, or made the result wrong
or expensive.

### Fixed

| Friction | Fix |
| --- | --- |
| A long agent turn showed nothing until it ended: a working task looked the same as a stuck one, for up to 30 minutes | `turn.started` is written before each agent turn and the timeline shows "Turn running since … " with the worker, adapter and model (`t-pm6nj3`) |
| The repository's tests failed when run inside an agent session, so an implementer could not trust its own `npm run check` | every test file runs with the agent markers removed (`t-anmv28`) |
| `ofs bench` on a clone of this repository wrote to the default home instead of the home it was given | fixed with slice 1 of the control room; the tests now fail if the default home appears |
| The browser tests could not find their browser in CI once the tests replaced the home directory | `PLAYWRIGHT_BROWSERS_PATH` is set from the real home first (`55d93fb`) |
| A copied reviewer suite failed with a missing generator file | documented (`t-fqvu9n`) |
| The review example could not run without a Claude sign-in | the example's foreman has a role; `roles/partial` warns when some workers have a role and others do not (`t-qmun5w`) |
| A provider error made a benchmark configuration look like one that failed the task | such a trial is "not run", with the reason (`t-x7sjq4`) |
| The Numbers view printed whole refused commands, heredocs included, one row for each | refusals are grouped by the class of the command, with one rule shared with the improvement report; a row opens to three examples (`t-kx383j`) |
| The map said the reviewer "runs on" Claude Sonnet while every review ran on Codex | a review stage and its worker show the candidates and the rule the policy uses (`t-kx383j`) |
| "Needs you 4" beside "3 gates"; a "live" badge read as "the runtime is running"; a failed task with no next step | each count says what it counts, the badge says "event feed: live", the overview says whether a runtime process is alive, and a failed task shows `ofs retry <task>` to copy (`t-kx383j`) |
| Reading which model ran which visit of a task, and what each visit cost, needed `ofs log --json` | the task page has a stage summary: one row for each visit with the worker, the model, the checks and the cost (`t-kx383j`) |
| The task list had no finish time; rework had three counts that looked like one; "all" printed 1970-01-01; an empty range said nothing | a Finished column; one stated definition of rework; "all time" with the first and last dates; an empty range offers the next wider one (`t-kx383j`) |
| The browser tests wrote their fixture to one fixed folder under `/tmp`: a stale folder broke the next run and two runs could not go at once | each run makes and removes its own folder (`t-kx383j`) |
| `main` had a red CI run for 93 minutes. With the eighth view in the header, the overview scrolled sideways by 19 px at 760 px wide on CI's Chromium; the same test passed on the local Chrome, and the foreman pushed the merge (`665af26`) without reading CI | the fix task made the header's links icon-only at that width, for another reason, and CI is green again. Nobody saw the red run until CI was read before the tag: neither the factory nor the control room knows about CI |
| A failure said "gave up after 3 attempts (maxAttempts 2)" | the stage had not run more than its limit: the limit counts re-asks. The message now says both numbers in their own words (`t-kx383j`) |

### Open

| Friction | Where it stands |
| --- | --- |
| An owner who is away cannot answer a gate, or see the control room: answers need a terminal on the machine and the page is loopback-only | by design in this version; remote access and answers from the page are outside the milestone. In this record it led to every gate being answered by the foreman |
| Review cost. An adversarial reviewer finds one to three new things on every round; each round is a full implementer pass on Opus. The map view cost 89.44 USD over four rounds and the numbers view failed at the visit limit with finished work on its branch | partly eased by the prompt change above and by closed requests; not solved. A failed task with good work on its branch has no path but a person's merge or `ofs retry` |
| Tasks that run at the same time and touch the same files conflict at merge. The factory has no notion of it. Two views built in parallel conflicted in eight source and document files and in every screenshot | open. The foreman ran such tasks one at a time, except once, and paid for it with a hand merge |
| The first turn of a large view twice hit the 1800 s turn limit. The runtime logged the error and asked again, and the work went on | open: the limit is one number for every stage |
| The agent's CLI saves a large tool output to a file outside the task workspace; the permission policy then denies the agent's own read of it (4 denials at `ship`, more at `implement`) | open. Allowing it widens a permission, which is the owner's decision |
| The permission policy allowed `env -u OFS_AGENT_SESSION npm run check` in an agent's shell | a documented limit: the guards are not a security boundary |
| The foreman worker's reason for the last edge said the ship gate was approved when the gate had never opened | open, wording of a routing reason |
| The control room shows a machine path (the task workspace) on the task page | by design on a local page. The committed screenshots are of the fixture home, whose folder is under `/tmp` and carries no user name |
| A turn cut at the turn limit reports no cost and no tokens, and the cost sums say nothing about it: six turns, three hours of the implementer's work, are in no number | open; found while writing this record. The error is in the timeline, but a reader of the cost sum cannot tell that it is a lower bound |
| The map lists the reviewer's candidates in the order the policy breaks ties (Claude Sonnet first on this machine). For this factory's implementer, Claude Opus, the policy picked Codex every time, and the map does not say which candidate a given author would get | open, small. The fix task replaced "runs on Claude Sonnet" with the candidate list and the rule in words; the list still needs the reader to apply the rule |
| A fixture folder of the browser tests was left under `/tmp` when a turn was cut while the tests ran | open, small: the tests remove their folder at the end, and a killed run has no end |

## What the control room could not show

The foreman left the control room for the terminal for these, each time because the page could
not say it:

- **Whether a long turn was alive.** Until `turn.started` landed, a task in a 30-minute turn showed
  nothing new; the foreman waited on the page's own task list for a status change.
- **The facts of this page.** The visits of each stage, the gate times and the reviewer of each
  task were read with `ofs log --json`. The numbers view now gives the counts, but there is no
  per-task summary to copy. The fix task added the stage summary on the task page.
- **Why a task failed at the visit limit, across reviews.** The findings of each review are in the
  timeline, one review at a time; reading four reviews side by side needed the log.
- **That a task had finished.** Nothing tells a person who is not looking. The foreman polled the
  page's task list from a script. The fix task put the count in the page title; a notification
  is outside this version.
- **Which reviewer the policy picked, on the map.** The map showed the role's first mapping
  (Claude Sonnet) while every review ran on Codex. Fixed in the fix task, in part (see "Open").
- **The evidence sheet inside the app's own browser pane.** The sandboxed frame was blocked by
  that pane; Chrome shows it. Not a defect of the page.

A first-time user was also tested: an agent given only the README and the page's address answered
eight questions through the browser alone (what needs me now; why a task failed; what a check
printed; which stage has the most rework; what the last task cost; which model ran a stage; which
command answers a gate; whether a runtime process is alive). It answered all eight. Four were
hard: rework has three counts that disagree; a check that failed and later passed hides its final
result far down the timeline; the task list has no finish time; the "live" badge reads as "a
runtime process is running". Its verdict on the look: "clean, calm and readable … I would keep it
open for the Inbox and the Overview. For investigation it is weaker." Its findings are points 1 to
16 and 19 of the fix task (`t-kx383j`), and all of them were fixed there. The walk was not
repeated on the fixed page.


## The improvement loop on this log

`ofs improve --report` was run on this home (it reads only, and uses no model). `ofs improve`
itself was run once by the test operator on a **copy** of this home; this home was not written.

**The report.** The first version found the review loop, but listed it twice (once for each
stage) and without the reviewer's findings, and it missed the largest pattern: it split 15
permission denials by command, so none reached the threshold, and it kept two identical denials
apart because the whole file path was in the key. Those three faults were fixed (roll-ups, a
command class, one pattern for a loop keyed by the edge that sent the work back, the sending
stage's output in the evidence). On the log of the first eight tasks the report then gave:

| Pattern | Signals | Tasks |
| --- | --- | --- |
| permission denied at `implement`, every kind together (roll-up of 15 patterns) | 22 | 8 |
| work sent back: `review` to `implement` | 12 | 6 |
| permission denied at `ship`, every kind together (roll-up of 2 patterns) | 5 | 4 |

**The proposal.** On the first pattern: one agent session (Claude Sonnet, one turn of three, no
refusal, 0.28 USD). It added seven lines to `factory/stages/implement.md` that tell the
implementer which shell commands are refused and to use the file tools instead. The branch
`ofs/improve-p-81875bb9-1` is left unmerged. Its commit message holds ids and counts only.

**Judgement.** The pattern is real; the proposal is imprecise, and the foreman would not merge it
as written.

- It says `cat`, `ls` and `sed` are "routinely refused". In the map task 6 of 257 permission
  decisions were denials. The denied commands were compound ones (a heredoc into a file, a loop),
  deletes of the browser tests' fixed folder under `/tmp`, a `git diff` redirected to `/tmp`, and
  reads of the agent CLI's own saved tool output. A reader of the proposal would believe a much
  broader rule than the log supports.
- It tells the implementer not to run a single test file with `npx vitest`, only `npm run check`,
  which takes about three minutes. That would make every implementer slower.
- The real causes sit outside the factory files, which is all a proposal may change: the fixed
  fixture path is in the tests (point 17 of the fix task), and the denied read is a permission
  default.
- It could not be tested: this factory has no benchmark suite, and the record says so. Without a
  suite the loop ends in a diff that a person must judge by reading.

So on this log the loop did its mechanical part well after the fixes (find what repeats, keep to
factory files, stay inside the control rules, leave a branch and nothing else) and its judgement
part weakly. The evidence it hands the agent is a class and a count; the agent wrote a rule from
the class instead of from the commands.


## Later tasks: 2026-12-19

Two days after the record above, five more tasks went through the same factory, on runtime
builds made from `main` as it moved. Times and costs are from the event log again. This section
is shorter than the first record: it holds what was new.

| Task | Request | Path | Outcome | Time | Cost (USD) | Interventions |
| --- | --- | --- | --- | --- | --- | --- |
| `t-3vxmy7` | No limit on the wall time of a turn; a turn is cut when the agent is silent | implement ×2, review ×2 (1 sent back), ship: gate opened | completed; merged `5a01153` | 59 min to the gate | 10.33 | 1 gate answer (foreman) |
| `t-w7f446` | A cleaned environment for commands the runtime runs; a check on a stage with nested stages refused | implement, review (approved), ship: gate opened | completed; merged `107d124` | 30 min to the gate | 19.40 | 1 gate answer (foreman) |
| `t-9bur4a` | `ofs verify` | implement, review (approved), ship: gate opened | completed; merged `3c12f6b` | 38 min to the gate | 20.00 | 1 gate answer (foreman); decision rows renumbered at merge |
| `t-wvsssw` | First-use checks in `ofs doctor`, a warning for a replaced checkout mapping | implement ×3, review ×3 (2 sent back), ship: gate opened | completed; merged `a25e661` | 41 min to the gate | 20.43 | 1 gate answer (foreman); three files merged by hand |
| `t-mvqf26` | Command stages and edges decided by output | implement ×4, review ×4 (4 sent back) | **failed** at the visit limit; the foreman merged the branch by hand as `0160905` | 91 min | 86.88 | merged by hand after the failure; one review finding fixed by the foreman; seven files merged by hand |

**Totals.** Five tasks, four completed and one failed at the visit limit. Four gate answers, none
by a person: the foreman entered each one after merging the branch onto `main` locally and
running the check and the browser tests, on the owner's standing instruction, with a note in the
answer that says so. 157.04 USD reported; the eleven review turns ran on Codex and reported no
cost. Up to three tasks ran at once (the machine's limit was raised from 2 to 10).

**What was new.**

- **Tasks built at the same time numbered their decisions alike.** Each task took "the next free
  row" of `docs/decisions.md` from the `main` it started on, so three tasks each began at 221,
  and a pull request from another session took the same numbers twice. Every merge after the
  first needed the rows and every reference to them renumbered by hand. Since then a request
  asks for placeholder ids (`D-`, a word for the change, a number), and
  `scripts/number-decisions.mjs` gives them their numbers at merge. The
  general problem, tasks that meet on the same files, is patch 0.2.6 of the
  [roadmap](roadmap.md).
- **A task can fail at the visit limit with almost nothing left.** `t-mvqf26` was sent back four
  times. Its last review held one medium and one low finding in about 3,700 changed lines. The
  limit did what it says, and the outcome was still a failed task whose branch a person had to
  pick up. The same happened to `t-ecsu23` in the first record. Open: a review that can say
  "approve, with these small things" or a limit that looks at what is left.

  **Why, found after a third task (`t-xhk6kn`, attached documents, 134.05 USD) failed the same
  way.** This factory's review prompt has said since the first record that from the third
  review on only a high finding sends a change back. The fourth review of `t-xhk6kn` sent it
  back for one medium and two low findings. Its prompt, read from the log, shows why: nothing
  in it said which review it was, it held none of the three earlier reviews, and the runtime's
  own brief said "Approve only when you found none", against the factory's rule. A reviewer in
  a new session could not have followed the rule. The runtime now tells a reviewer where the
  review stands and the brief no longer contradicts a factory's instructions (decision 272,
  [review.md](review.md)). Tried once by replay, not yet in a real task: the prompt of that
  fourth review, rebuilt with the new section and brief, was given to `gpt-5.6-luna` (the model
  that had sent the change back) and to `gpt-6.1-terra` in a copy of the task's branch. Both
  answered `approved` and listed their findings (three medium and one low; five medium).

  **The rule since (owner's decision, 2026-12-19):** a high or a medium finding sends a change
  back — what a team would call P0 to P2 — and a low one never does: it is listed with the
  approval for the person who merges. On the last review the task may make (the fourth here)
  only a high finding goes back, so that the loop ends with the work delivered; before this the
  cut was at the third. It is this factory's prompt
  (`factory/stages/review.md`), not a rule of the runtime.
- **The reviewer was wrong once in a way that mattered, and right once.** It asked for an
  outputs file that holds only blanks to fail the stage; the request said an empty file is `{}`,
  and `echo >` leaves a newline, so the foreman kept the behaviour and wrote it down. Its other
  point held: a file the runtime could not look at was read as missing.
- **The machine, not the code, failed checks.** With several full test runs at once (the
  factory's checks, the foreman's and three agents'), tests that take seconds alone ran into
  their time limits: `test/improve/propose.test.ts`, `test/runtime/cli-binary.test.ts`, a setup
  hook of `test/review/bench.test.ts`. Each passed alone or on the next run. Open: the factory's
  check has no notion of load, and a time limit that fails under load reads like a defect.
- **A real run found what the tests did not.** `examples/command-factory`, run once with a real
  agent in a scratch home, completed as designed, and showed the permission policy refusing a
  read-only `git log … 2>/dev/null`: any redirect next to a word the policy could not place
  counted as a write outside the workspace. Fixed (decision 249).
- **The runtime that ran the tasks was older than the code it was building.** The factory
  process was restarted twice on a build installed from a newer `main`, each time when no task
  was in flight, so no task of this record continued under another build than the one it started
  under. Nothing checks whether a task may.

Not through the factory on this day: the base commit read from the log (E1), the rest of the
command environment (E3), the deny rules for the runtime's own state (E4) and the Windows fixes
were built by agents the foreman started directly, on branches, and merged the same way. The
owner had said that features need not go through the factory before the control room is
redesigned.

### After the 0.2.2 tag: two more tasks, both failed at the visit limit

| Task | What | Visits | End | Cost |
| --- | --- | --- | --- | --- |
| `t-xhk6kn` | Documents attached to a task (U7) | implement ×4, review ×4 (4 sent back) | **failed** at the visit limit; the foreman fixed two of the three findings left and merged the branch by hand as `32df0ee` | 134.05 USD |
| `t-7pbue5` | Patch 0.2.3: running a command again later, `x-ofs.finally` | implement ×4, review ×4 (4 sent back) | **failed** at the visit limit with one medium finding left; the foreman merged the branch by hand | 182.80 USD |

- **Four tasks have now failed this way** (`t-ecsu23`, `t-mvqf26`, `t-xhk6kn`, `t-7pbue5`). The
  cause and the fix are above (decision 272). Both of these ran before the fix.
- **The scope worker edited the code in `t-7pbue5`.** Its four `edge` turns, which only pick
  the next stage, made 55, 72, 209 and 27 tool calls: 52 edits and 217 commands were allowed by
  the permission policy. What it edited after reviews 1 to 3 was committed by the next
  `implement` visit as that stage's work, and three files it edited after review 4 were left
  uncommitted when the task failed; the foreman did not take them. In the three other failed
  tasks the same turns made no tool call, so nothing but the model's own restraint stood in
  the way. The reviewer's turns on the `codex` adapter log no `permission.decided` at all.
  Being closed: the permission decision by the kind of the turn, and a check of the tree after
  a turn that may not write.
- **What four reviews did not find in `t-7pbue5`**, found by the foreman at the merge: which
  `x-ofs.finally` steps a finished task still owed was read from the factory's files as they
  are now, so adding a step to a factory would have run it for every task the factory had ever
  finished (decision 282). Each of three reviews did find one more place where a misplaced
  `x-ofs.finally` was not refused; the merge refuses it by walking the whole document.

### After the 0.2.3 tag: the first task under the new rules

`t-pbv3b7` (the `codex` preset says that it does not ask for permission, and `ofs validate`
warns) ran on the build of `v0.2.3`: implement ×2, review ×2, 17.79 USD reported. The first
review sent it back for one high finding (`ofs validate` did not run the check at all), the
second approved with none. No `turn.changes_undone` in the log: the routing turns and the
reviews left the worktree as it was. Three agent commands were refused, each one writing or
reading outside the task's folder. The foreman ran the full check and the browser tests on the
branch merged onto `main`, answered the `ship` gate and merged it. One task says little about
the review loop: it did not reach a third review.

`t-62a9e7` (patch 0.2.4, part 1: the runtime pushes a task's branch and opens the pull request)
then failed at the visit limit: implement ×4, review ×4, 123.58 USD reported. This time the rule
was followed and the limit was the problem. Every review found something new and real in what
keeps an agent away from the remote: a push to a repository of the same name on another forge
(high), an entry rule that refused a valid stage (medium), `gh pr edit` and `close` left to
agents (high), and at the fourth `gh api` with a field, which writes without naming a method
(high). The foreman fixed the last one at the merge and found two more by reading the push: only
the fetch address of the remote was checked, and `gh` was left to choose its repository
(decision 299). The factory's limit is six visits since.

`t-dvjjrd` (patch 0.2.4, part 2: the description of the pull request) completed under the limit
of six: implement ×1, review ×1, approved with no finding, 53.68 USD reported. The foreman read
the code before answering the gate and changed one thing: a line of one or two `=` or `-` under
an agent's text still made a heading.

`t-v4xagv` (patch 0.2.4, part 3: stacked pull requests) completed as well: implement ×2, review
×2, 78.02 USD reported. The first review sent it back for one high finding (an update of an open
pull request did not set its target branch, so a child stayed on a parent's branch after the
parent merged) and one medium (a chain of parents was cut at 20 without saying so); the second
approved with two low findings listed, which were left: `ofs doctor` looks for a task started
with `--onto` by a search of the log's text, and the Review section of a description folds
findings of earlier reviews past 30 lines into one count. The foreman read the code before
answering the gate and added one thing: agents may not run `gh stack` (decision 318). The first
run of the whole check on the merge had two tests fail because their child processes were killed
while the machine was loaded; both passed alone and the whole check passed on the next run.

Both tasks run since the limit was raised to six ended at the gate, in one and two reviews.

### After the 0.2.4 tag: five tasks, all ended at the gate

All five ran on 2026-12-19, were merged by the foreman after it read the diff and ran the whole
check and the browser tests on the squash, and had their gate answered by the foreman agent (the
note says so; no delegate rule was declared on this home yet).

| Task | What | Reviews | Reported cost | Changed at the merge |
|---|---|---|---|---|
| `t-z2948g` | an edge decided by a gate's answer | 1 | 25.29 USD | nothing |
| `t-e58xut` | named GitHub identities | 3 | 68.58 USD | a literal NUL byte in a source file written as an escape |
| `t-emrkvq` | delegates for gate answers | 1 | 37.43 USD | nothing |
| `t-mbhu9f` | `ofs resolve <task>` | 1 | 39.83 USD | the one low finding of its review: the new count declared in the API type and the page |
| `t-qpjjpa` | a gate at a stage's visit limit | 1 | 47.05 USD | one comment line removed for the file size limit, which the two merges together had passed |

What went wrong, none of it in the tasks' own checks:

- The identities task added a test that expected `HOME` in the cleaned environment. That name is
  not kept on Windows, so the Windows job failed on two commits of `main` until the test was
  changed to compare with the platform's own cleaned environment. The task's worker cannot run
  the Windows job, and the foreman pushed the second merge before reading the first one's result.
- The request for `ofs resolve` did not say that a command of that name already existed (it
  prints the expanded factory). The worker kept one command for both and decided by the shape of
  the argument (decision 336).
- One run of the whole check per merge was made while another task was running on the same
  machine; one of them had a timing failure in an example's test that passed alone and on the
  next run.

Seven tasks have run since the visit limit was raised to six, and all ended at the gate.

### 0.2.5 and the tasks beside it: twelve tasks, and four hours lost to a loop

Twelve tasks ran on 2026-12-19 and 2026-12-20. Five ended at the gate and were merged. One failed
on its check. Six were cancelled by the owner, and the work of four of them was then taken by
hand from their worktrees.

| Key | Task | What | End | Reported cost | How it reached `main` |
|---|---|---|---|---|---|
| | `t-2t5gkf` | TypeScript 7.1 | gate | 5.96 USD | pull request, CI |
| `0.2.5-5` | `t-yg7hu3` | pull request artifacts | gate | 61.28 USD | pull request, CI |
| `0.2.5-2` | `t-udg7vc` | this factory delivers a pull request | gate | 65.96 USD | pull request, CI; three test changes made for load taken out |
| `0.2.5-3` | `t-k828hh` | a review posted on the pull request | gate | 55.92 USD | pull request, CI; five conflicts resolved by hand |
| `0.2.5-4` | `t-zvqg4g` | the review loop from people | failed on its check | 69.32 USD | integrated by hand by a subagent, which found and fixed seven defects no review had seen |
| `X-cost-estimate` | `t-kd2pt8` | an estimated cost for turns with no reported cost | cancelled | 79.68 USD | taken by hand, pull request, CI |
| `X-startup` | `t-d7ajbd` | CLI startup time | cancelled | 60.31 USD | taken by hand; in a pull request |
| `X-keys` | `t-75wh5d` | ticket keys wherever a task is shown | cancelled | 87.18 USD | not yet: saved on a branch |
| `X-check-queue` | `t-aktc55` | a queue for heavy checks | cancelled | 97.01 USD | not yet: saved on a branch |
| `X-gate-claim` | `t-7mbh2d` | a note on a gate that it is being verified | cancelled | 30.60 USD | not yet: saved on a branch |
| `X-effort-log` | `t-j9rhut` | the reasoning effort of every turn in the log | cancelled | 27.87 USD | not yet: saved on a branch |
| `X-effort-per-run` | `t-hx3mwv` | an effort per run | cancelled in its first minutes | none | nothing to take |

The reported cost is 641 USD and leaves out every turn that was cut off, so the real figure is
higher. Most of it bought nothing, for one reason:

**The agents ran the whole suite against each other.** The implementer's prompt said to run
`npm run check` and make it pass. With six tasks on one machine the check failed on timing, so
each agent ran it again: 140 whole-suite runs in about four hours, each starting some 13,600
processes (88% of them `git`, from test setup). No agent could finish its turn, and one turn
lasted two hours and seventeen minutes after its last real change. What made it worse:

- macOS's own code-assessment service used more processor time than the tests did (measured at 4
  to 19 cores), because every started process is assessed. The load average stayed between 70
  and 90 on a machine with 30 cores, with a third of the processor idle.
- The foreman read the tasks' stage times and not the turns, named the machine as the cause, and
  missed two open gates for two hours because its wait had ended for another task.
- `ofs cancel` did not stop the agent of a cancelled task, and `ofs start` kept its run slot, so
  nothing queued could start until the processes were stopped by hand. Agent processes of tasks
  that had ended hours before were still alive.

What was changed because of it:

- The implementer's prompt: run what covers the change while working, the whole gate once, and
  end the turn when a failing test passes alone ([`factory/stages/implement.md`](../factory/stages/implement.md)).
- An operating procedure for the session that starts tasks, in [`CLAUDE.md`](../CLAUDE.md): a
  wait over every open task, a look inside each running turn every 30 minutes, and limits at
  which it acts.
- While the machine was loaded, the verdict on a merge was CI on a pull request, and not a run of
  the check on that machine.
- In work, not on `main` yet: fewer processes per suite run, a cancel that stops the work in
  flight, and the queue for heavy checks.

Other things these tasks showed:

- A task that fails on its check can hold finished work. The review loop's work was whole; its
  integration by hand then found seven defects in it, among them a wait that would have ended at
  once on GitHub's stale "changes requested" after a fix was pushed. None of the task's own
  reviews could have seen that: the task never reached review.
- Two tasks built the same thing in two shapes (the pull request of a delivery as a stage
  output), because they ran side by side from the same base.
- A role changed in the machine config reaches only tasks started after the change.

The foreman answered the two `0.2.5` gates as a declared delegate (`ofs answer --as foreman`);
the log says `by: delegate`.

## The implementer was Opus 5, not Opus 5.5, until 2026-12-21

Every implementer turn recorded on this page up to that day ran on `claude-opus-5`: the home's
configuration says `opus`, and the Claude adapter bundled until then mapped that name to the
older model ([harness.md](harness.md#which-model-a-name-means)). The costs, turn times and
review rounds above are that model's. The first batch of four in the table below is too.

## How many tasks at once

The number the foreman's procedure (`CLAUDE.md`) points to. `limits.parallelRuns` in the home's
`config.yaml` is the ceiling the runtime enforces; this table is what was shown to work.

| Tasks at once | Shown | Where |
| --- | --- | --- |
| 1 to 3 | held | The tasks of 2026-12-19 above |
| 4 | held once, on 2026-12-21 | Batch 1 below |
| 5 and 6 | held on 2026-12-24 | Batch 9 below |
| 6 to 8 | broke on 2026-12-20, when agents ran the whole suite themselves and a run took 70 to 150 s | "0.2.5 and the tasks beside it" above |
| 8 | did not hold on 2026-12-23: the machine carried it, the landing did not | Batch 8 below, and "Eight tasks at once" |
| 7 to 12 | held on 2026-12-24 from 14:00 to 22:20 UTC; then a change to how tests run broke the check, with five tasks open | Batch 10 below |

Since then the suite takes about 30 s, the implementer may not run the whole gate, and the
runtime runs it after each implementation turn and again at delivery. One task alone on
2026-12-21 (`t-k999kv`): the install and the gate after implementing took about 60 s together.

**A batch holds when** no check fails on a test the change did not touch, no check step is
killed, the checks stay near their time with one task running, and no turn passes the limits of
the procedure. When a batch held, the owner raises the number by one. When it did not, no more
tasks are started, one affected turn is read from start to end, and that cause is fixed before
the next batch; a queue for the runtime's own check steps (key `X-check-queue`) is one possible
answer and is not built.

| Batch | Date | At once | Highest load (1 min) | Checks: time and result | Held |
| --- | --- | --- | --- | --- | --- |
| 1 | 2026-12-21 | 4 | 48 | After implementing: 26 runs, 5 to 72 s, mean 52 s; 23 passed, and the 3 that failed were the change's own. At delivery: 8 runs, 51 to 98 s, all passed. No step was killed. | yes |
| 2 | 2026-12-21 | 3 (two, then a third 50 minutes later) | 41, with the foreman's own test runs and a subagent's beside the tasks | After implementing: 21 runs, 2 to 69 s, mean 46 s; 18 passed, and the 3 that failed were the change's own. At delivery: 2 runs, 54 and 109 s, both passed. No step was killed. | yes |
| 3 | 2026-12-21 | 2 | 12 | After implementing: 6 runs, 45 to 55 s, mean 52 s; 5 passed, and the one that failed was the change's own. At delivery: 2 runs, 61 and 62 s, both passed. | yes |
| 4 | 2026-12-21 | 2 | 14 | After implementing: 5 runs, 47 to 56 s, mean 52 s; 4 passed, and the one that failed was the change's own. At delivery: 2 runs, 61 and 62 s, both passed. | yes |
| 5 | 2026-12-21 | 1, then 1 | 9 | After implementing: 5 runs, 4 to 56 s; 4 passed, and the one that failed was the change's own. At delivery: 3 runs, 62 s each, all passed. | yes |
| 6 | 2026-12-22 | 2 (`X-controls`, `X-data-parts`) | not recorded | The times of the check steps were not collected. No step was killed, and no check failed on tests the change did not touch. | yes |
| 7 | 2026-12-22 | 1, then 1 (`X-renderer`, `X-shell`) | 9.8 | The checkpoint after implementing took 67 to 69 s on `X-shell`. No step was killed. | yes |
| 8 | 2026-12-23 | 8 (`X-zone-tests`, `X-say`, `X-ci-seen`, `X-delivery-revision`, `X-doctor-read`, `X-autonomy-shadow`, `X-notifier-plugin`, `X-checkpoints`) | not recorded for the batch; about 10 hand-built branches were checked and landed beside it | The check steps were not the fault: no step was killed and no task failed in a check. All eight were delivered and shipped. Four landed by the factory; four failed in `land` at its two-hour limit. | no |
| 9 | 2026-12-24 | 6, refilled as tasks ended (13 tasks from 05:55 to 08:45 UTC) | not recorded | After implementing: 29 runs, 93 to 175 s, mean 134 s; 25 passed. Three of the 4 that failed were the change's own (one to two modules over a command's ceiling); the fourth failed on a test its change had not touched, two worktrees made at the same moment (`X-worktree-race`). At delivery: 27 runs, 122 to 236 s, mean 168 s, all passed. No step was killed. | yes, with that one race |
| 10 | 2026-12-24 | up to 12, refilled as tasks ended (14:00 to 24:00 UTC) | 78 | The whole check after implementing: 88 runs, 3 to 454 s, mean 293 s; 73 passed. To 22:20 UTC the 5 that failed were the change's own (a type error, a lint error, three times a module ceiling). From 22:23 to 23:18 nine failed on 60 s timeouts in tests the change had not touched, after pull request 336 let 40 test files run their tests beside each other. Since pull request 349 (23:24): 9 runs, all passed. No step was killed. | yes to 22:20; no from 22:23 to 23:24, and the number was not the cause |

### Batch 1: four tasks, 2026-12-21

`t-w92jtv` (`X-gate-claim`), `t-rh3mdj` (`X-times-live`), `t-hwgb62` (`X-effort-per-run`) and
`t-d235sm` (`X-keys`), started within a minute of each other at 02:33 UTC. All four are merged.
The implementer was Opus 5 (see above), the reviewer `gpt-6.2-sol`.

**The machine held.** No check failed on a test its change did not touch, none was killed, and no
turn passed 30 minutes. The gate takes about 45 s alone; with four tasks it took up to 72 s after
implementing and up to 98 s at delivery, where it runs after clean installs. The agents ran the
whole suite themselves 0 times.

**The tasks were slow, for two reasons that are not the machine.**

| Task | Start to merged | Implementer visits | Implementer time | Reviews | Reported cost |
| --- | --- | --- | --- | --- | --- |
| `t-w92jtv` | 1 h 17 min | 5 | 51 min | 5, the last approved | $80.69 |
| `t-hwgb62` | 2 h 8 min | 6 | 77 min | 6, accepted by the owner at the visit limit | $113.49 |
| `t-rh3mdj` | 2 h 17 min | 6 | 79 min | 6, accepted by the owner at the visit limit | $123.63 |
| `t-d235sm` | 2 h 49 min | 6 | 106 min | 6, the last approved | $260.55 |

1. **Review rounds did not converge.** Every task took five or six rounds. Each review read the
   whole change again and raised a new set of findings, several of them rare cases rated high (the
   width of joined emoji in a command line). A round is 8 to 15 minutes of implementer, a gate and
   a review, and about $15 to $40: one implementer turn reads 20 to 30 million tokens from cache,
   because the session carries its whole conversation into each of 100 to 250 tool calls. The
   batch cost $578.36 as reported.
2. **Merging took 50 minutes for the last task.** The four tasks started from one commit and met
   in the same files (the task records, the read path, `docs/cli.md`, `docs/decisions.md`), and
   `main` moved eight times from other work while they ran. Every pull request arrived
   conflicted, so the forge ran no CI on it until a merge with `main` was pushed; each merge put
   the others back into conflict, 32 conflicts in the last one. The time from a ship gate opening
   to its answer was 9, 12, 21 and 41 minutes. Two things the merges changed in code: a command
   that left `pending` was not reported as running (a review finding that was right), and one
   task's stricter model check contradicted decision 390 and was reconciled with it.

**What follows from it**

- The number of tasks at once is not what limits this factory now; rounds and merging are.
- The review stage is to be narrowed (acceptance criteria written with the request, later
  reviews check the repair, a tighter meaning of "high"). Decided by the owner, and held back
  until a batch on Opus 5.5 has run on the same prompts, so the two can be compared.
- The branch is to be brought up to date before the delivery check (key `X-deliver-sync`), `main`
  gets a merge queue, `docs/decisions.md` merges by union, and a batch is chosen by the files its
  tasks change (`CLAUDE.md`).
- At delivery, a reporter's wording that the runtime refused (a key function the commit does not
  hold) cost a second clean gate of 98 s on the same commit. The wording is to be checked before
  the gate runs, not after.

Another output of the reporter that was wrong, on 2026-12-25: at the `ship` gate of task `t-h6u8yd`
(gate `g-x5z355`) the whole note was one made-up address in another organisation. `deliver` had given
the right one and the prompt asked for it, but nothing checked the note, so the person got a dead link
and no summary. The task did not fail. The stage `ship` now has a check that sends such a note back
to the agent (`factory/factory.yaml`). It has run in tests only.

## A second factory on another machine

This repository's factory also runs on a second machine beside the first. That machine reads the
factory from a local branch that is never pushed
([config.md](config.md#where-a-factory-is-read-from)) and differs from `main` in two things:

- **The automations `self-healing`, `after-landing` and `issues` stay on the first machine.** Each
  has `enabled: false` on the branch. None of them claims an item before it starts a task, and a
  runtime knows only from its own event log what was started, so two machines would each start the
  same task ([execution.md](execution.md#work-sources-and-the-claim)).
- **Landing stays on the first machine.** One landing checks at a time, but the slot that keeps
  this is a file on one machine and does not reach another ([delivery.md](delivery.md#landing-on-the-factorys-own-check)).
  On the branch the two `land` edges of the stage `ship` say `end`: a task ends there with its
  pull request open, to be landed from the first machine. Nothing hands it over: the stage `land`
  there starts only for that machine's own tasks.

Each machine has its own sign-ins for the agents and for the forge; the runtime signs nobody in.

A coding agent that reaches the second machine over SSH runs `ofs` with `CLAUDECODE=1` set. SSH
does not by default carry the variables by which the runtime knows that an agent runs a command
([cli.md](cli.md#who-can-answer-a-gate)), and without one a command in a terminal counts as a person's.

## Not run

- No gate in this record was answered by a person at a terminal.
- The first-time walk was made once, before the fix task; it was not repeated afterwards.
- The twenty fixes were checked by the tests the task added (994 tests and 59 browser tests on
  the foreman's run) and by the foreman looking at the overview, the task page, the numbers and
  the map on this home. They were not each checked by hand.
- No task was retried or cancelled: the one failed task was merged from its branch by hand.
  Since then (2026-12-20) seven tasks were cancelled by the owner; none was retried.
- This repository's own factory has not delivered a pull request to this repository; the four
  GitHub features of 0.2.5 ran once each against a scratch repository ([status.md](status.md)).
- The new roles (Terra as foreman, `gpt-6.2-sol` as reviewer, `medium` effort) were never
  observed in a finished task.
- The improvement proposal was not benchmarked (no suite) and was not merged.
- The second candidate (the review loop) got no proposal: the foreman had already changed the
  review prompt by hand.
- The control room was not used by its owner during this record; the foreman watched it through
  a headless Chrome and the app's browser pane, and sent the owner screenshots.
- Usage: for about three minutes three model sessions ran at once (two tasks and the proposal on
  the copy), over the limit of two that the plan set.

### Batch 2: three reference tasks on Opus 5.5, 2026-12-21

`t-f98g2b` (`X-effort-log`), `t-hzj8ee` (`X-deliver-sync`) and `t-63586t` (`X-factory-ref`), with
the implementer on `claude-opus-5-5` and everything else as in batch 1: the same prompts, the
same reviewer (`gpt-6.2-sol`), the same machine. They were run to compare the two implementer
models before the review stage is changed. All three are merged.

| Task | Implementer visits | Implementer time | Reviews | Reported cost |
| --- | --- | --- | --- | --- |
| `t-f98g2b` | 6 | 55 min | 6, none approved; accepted by the owner at the visit limit | $35.21 |
| `t-hzj8ee` | 6 | 89 min | 6, none approved; accepted by the owner at the visit limit | $48.09 |
| `t-63586t` | 6 | 69 min | 6, none approved; taken from the worktree and merged by hand, with the owner's leave | $35.11 |

**Against batch 1 (Opus 5).**

| | Batch 1, Opus 5 (4 tasks) | Batch 2, Opus 5.5 (3 tasks) |
| --- | --- | --- |
| Reported cost of a task | $81 to $261 | $35 to $48 |
| Implementer time for one visit | 10 to 18 min | 9 to 15 min |
| Implementer visits | 5, 6, 6, 6 | 6, 6, 6 |
| Approved by the reviewer | 2 of 4 | 0 of 3 |

The newer model costs about a third for a task and is somewhat faster for a visit. It did not
lower the number of rounds: every task reached the limit. In `t-hzj8ee` the reviews' high
findings went 6, 5, 4, 6, 8 over five rounds, so repairing findings produced more findings. The
number of rounds is set by the review, not by the implementer.

**What else the batch showed**

- Two pull requests that each passed CI alone broke `main` together (one removed a test helper
  the other's tests use): `main` did not typecheck for 25 minutes. A merge queue prevents this;
  until there is one, a pull request is brought up to date with `main` and checked again after
  another one merged.
- The forge does not apply `merge=union`: a pull request that adds decisions still shows as
  conflicted there, and merges cleanly in a local checkout.
- A test that caps how many modules each command loads was merged while the tasks ran, and each
  of the three then went over it at merge. The caps were raised to what the features load.
- `test/review/with-proof.test.ts` failed once on Linux CI with a missing temporary folder and
  passed on the next run of the same code.

### Batches 3 to 5: six tasks under the review against criteria, 2026-12-21

The review stage was changed between batch 2 and these (decisions 418 to 423 and 437): a request
carries acceptance criteria, the reviewer answers each one, and beyond them only a security hole,
lost data or a regression blocks. This factory requires criteria with every task. The
implementer stayed `claude-opus-5-5`; the reviewer was `gpt-6.3-astra`.

| Task | Key | Implementer visits | Reviews | Start to the ship gate | Reported cost |
| --- | --- | --- | --- | --- | --- |
| `t-khhqx9` | `X-factory-ref-guard` | 2 | 2, approved | 19 min | $6.85 |
| `t-ehdeg9` | `0.2.7-1` | 3 | 3, approved | 32 min | $16.49 |
| `t-mq8vb8` | `0.2.7-2` | 1 | 1, approved | 14 min | $6.34 |
| `t-7bb5pz` | `X-poll-log-keep` | 3 | 3, approved | 18 min | $5.78 |
| `t-mchxps` | `X-triggers-oneline` | 2 | 2, approved | 7 min | $1.76 |
| `t-rwwt78` | `X-triggers-failed` | 1, and 1 more after `rework` at the ship gate | 1, approved; 1 more, approved | 7 min, then 14 min | $4.90 |

All six were approved by the reviewer and merged; together they cost $42.12. In batches 1 and
2, with the same implementer prompts and the adversarial review, seven tasks cost $35 to $261
each, five of them reached the limit of six visits, and two were approved. The six tasks here
are smaller than those seven on average, so the figures are not a like-for-like rate; what
changed in kind is that no task looped.

**What the reviews did.** Two first reviews found a real security hole (a snapshot check that a
symbolic link got around; a poll command that ran in the working tree of a factory read from a
branch), and each was fixed in one visit. Two findings on `t-7bb5pz` blocked as regressions
although the behaviour had been on the main branch for an hour, and one made the implementer
write upgrade code for a format nobody had; the brief now says when a regression blocks
(decision 437), measured on that review replayed three times: sent back 3 of 3 before, approved
3 of 3 after.

**Two tasks that met on the same files (0.2.6).** `t-rwwt78` was delivered twice.

- At its first delivery the target had moved (another pull request had merged, touching
  `docs/decisions.md` as the task did). The runtime fetched the target, made the merge itself,
  ran the checks on the merge and pushed it.
- `t-mchxps` then merged, and the task's pull request conflicted with the target in three files.
  The foreman answered the ship gate with `rework` and the note that the target had moved. The
  implementer merged the target and resolved the conflicts in its visit, the reviewer was shown
  the resolution and approved it, and the second delivery found the branch current and pushed a
  fast-forward. Nothing was force-pushed.
- **Not shown by a real run:** the runtime's own conflict path, where the sync meets a conflict
  and sends the task back with the files named. The implementer had merged before the delivery
  could. That path has its tests with a scripted agent only.
- The foreman twice tried to make two tasks meet by starting the second when the first reached
  its gate; both times the second finished before the first one's CI did. A task now takes 7 to
  30 minutes, and CI on a pull request takes about 7.

**Still by hand at every merge:** numbering the decisions a task added, and merging the main
branch into the next pull request after one merged, because the forge does not apply the union
merge to the table of decisions.

### After the 0.2.7 tag: setup steps, a first real poll, and two new models, 2026-12-21

**One task, `t-tjeqd5` (`X-setup`).** Implementer `claude-opus-5-5`, reviewer `gpt-6.3-astra`:
approved on its first review, 53 minutes from start to the ship gate, $5.30. Of those minutes 32
were lost to the account's weekly usage limit: the agent refused every turn, the runtime tried
again each minute at no cost, and the turn went on when the limit was lifted. One Windows job of
its pull request failed on `factory-view.test.tsx`, a test the change did not touch, and passed
when the job was run again.

**The first real poll.** With the trigger below merged and one issue labelled, `ofs start` polled
at 22:40:00 UTC, listed the issue and started task `t-z3g62a` with ticket `I-81` and the issue's
four criteria. For half a minute after the label was set the forge's listing did not return the
issue; a poll in that time would have found nothing and tried again.

**The first real setup step failed, by the factory's own mistake.** This factory's step ran
`npm ci` in the task's workspace folder, one level above the worktree, where there is no lock
file. The task failed in 126 ms, before any stage or agent turn, with the step's name and its
output as the reason, as the runtime documents. The step now names the worktree (`cwd`). The
foreman's wait did not report the failure for 40 minutes: the task had failed before the wait
started, and the wait fires on a change of state. The failed task was not retried (a person's command, and nobody was at the machine).

**The same work as a new task, `t-tg9c7t` (`X-models-env-level`), 2026-12-22.** The first task
to pass a setup step (the install took 5 s, the packages being cached), the first on
`claude-opus-5-6` (its session record names that model on every message) and the first whose
decision went into a file of its own (`docs/decisions/`), so nothing was numbered or merged by
hand. One implementer visit, one review, approved with no finding; 6 minutes from start to the
ship gate, $1.34; its pull request passed CI and closed the issue. One task says nothing yet
about the model's rate of approval or cost.

**Three more tasks on `claude-opus-5-6`, 2026-12-22**, reviewer `gpt-6.3-astra`, each past its
setup step in 5 to 6 s and each with its decisions in a file of its own:

| Key | Task | Reviews | Start to ship gate | Reported cost |
| --- | --- | --- | --- | --- |
| `X-triggers-refresh` | `t-43auaq` | 1, approved | 6.5 min | $2.04 |
| `X-bench-harder` | `t-9sgv6t` | 1, approved | 11 min | $3.19 |
| `X-unsteady-tests` | `t-dpxdub` | 2: sent back on one criterion, then approved | 10 min | $2.66 |

Two tasks ran side by side, then one alone. Four tasks are too few to compare the model with
`claude-opus-5-5`. Two of the four pull requests had a CI job fail on a test the change did not
touch (`factory-view.test.tsx` on Windows, `with-proof.test.ts` on Linux) and pass when run
again; `X-unsteady-tests` found a cause for each (a fit of the drawing after it was shown; a
detached `git maintenance` writing in a repository while a test copied it) and removed it.

**The harder cases do not tell the reviewers apart either.** The ten cases of `X-bench-harder`
(six planted, four clean), twice for each of the four set-ups above: every set-up caught 12 of 12
and approved 8 of 8, with no error. Total time and cost for the 20 reviews: `claude-sonnet-5-5`
156 s and $0.84; `gpt-6.3-astra` 300 s and about $1.70 (estimated); `claude-sonnet-5-6` 416 s
and $1.42 at `high`, 386 s and $1.54 at `xhigh`. The cases are harder in kind and still small,
one purpose to a file. What the suite measures today is time and cost for the same verdicts.

**Two models newer than the agent's own list.** `claude-opus-5-6` and `claude-sonnet-5-6`
answered prompts on the day they were published, while the newest Claude Code did not list
them and so offered no reasoning option for them; a role with a level would have failed every
turn. The Claude adapter now also passes the level in the agent's environment (decision 440).
The worker role of this home is `claude-opus-5-6` at `medium` since then.

**Reviewers compared** (`ofs bench reviewers`; the planted suite twice, seven recorded rounds of
this repository three times, all seven of changes that were merged):

| Reviewer | Planted bugs caught | False alarms on 4 clean | Recorded rounds approved | Mean time, recorded | Mean cost, recorded |
| --- | --- | --- | --- | --- | --- |
| `claude-sonnet-5-5` | 10 of 10 | 0 | 18 of 18 | 17 s | $0.11 |
| `gpt-6.3-astra` | 10 of 10 | 0 | 19 of 21 | 42 s | about $0.45, estimated from tokens |
| `claude-sonnet-5-6`, `high` | 9 of 9 | 0 | 16 of 16 | 125 s | $0.59 |
| `claude-sonnet-5-6`, `xhigh` | 10 of 10 | 0 | 19 of 19 | 221 s | $1.00 |

Reviews that ended in an error are left out of each count: 3 of `claude-sonnet-5-5` (a result
that was not valid JSON, which a task would ask the model to correct) and 8 of
`claude-sonnet-5-6` (the adapter refused the reasoning option; fixed during the run, in a build
this pass did not use). The cost of `claude-sonnet-5-5` is a quarter of what the same cases cost
earlier that day and is probably lowered by cached prompts. The suite does not tell these
reviewers apart: each catches every planted bug. `claude-sonnet-5-6` wrote about 12,900 output
tokens for a recorded review at `high` and 27,400 at `xhigh`, against about 2,000 for
`claude-sonnet-5-5`, which is the evidence that the level passed in the environment is applied.

### The move to an organization, and the first merge by the queue, 2026-12-22

The owner transferred the repository to `gigabrain-os/ofs-runtime` with no task running, and
turned on a ruleset for `main`: a merge queue (squash, groups of up to 5), `test` and
`test-windows` required, a linear history. One CI job that was running at the moment of the
transfer was cancelled by it and passed when run again.

On the machine: the remotes, the factory's own `repositories` entry and the checkout mapped to
the new name (`ofs checkout`), then a restart of the runtime on a build of the new main. The
issue poll ran against the new address ten minutes later and listed nothing, as expected.

**The first task after it, `t-9n2uzc` (`X-stale-runner`)**: tests for a runner that returns
after another took its task over (section 1 of
[`design/runtime-verification.md`](design/runtime-verification.md)). One review, approved; 6
minutes from start to the ship gate; $1.64. No schedule showed the runtime doing wrong. The
foreman removed the commit's ownership check locally: 4 of the 6 new tests failed, and passed
again with the check back. Its pull request was the first the factory opened at the new address
and the first merged by the queue: 7 minutes from entering the queue to the merge, of which the
queue's own CI run is nearly all.

**Seen on the way.**
- `gh pr merge` does not put a pull request into the queue on this repository (it asks for
  auto-merge, which is off); the forge's `enqueuePullRequest` call does.
- The queue names the squash commit after the pull request's title, and the runtime's title is
  `ofs: implement (task …)`. Until the delivery writes a better one, the foreman sets the title
  before the pull request enters the queue. This one was not set, and its commit on `main` has
  that name.
- **Not run:** two pull requests in the queue at once; a pull request the queue rejects, which
  the runtime does not yet send back to its implementer; a review posted by the App under its
  installation on the organization.

### Where reviewers separate: defects planted in this repository's own changes, 2026-12-22

A floor first: `claude-haiku-5-5` caught 10 of the 11 planted cases of the shipped suite with no
false alarm, for $0.07 in all. Cases the smallest model passes cannot rank a larger one.

Then cases of real size, kept outside the repository: two merged changes of this repository (30
KB and 83 KB of diff, the second cut at the review's limit of 60 KB) with their original request
and criteria, and defects planted in them. Where a test of the change gave a defect away, the
test was removed, as a change with the defect would not have shipped it. Five set-ups; every miss
below was read, not only counted.

**One defect alone does not separate them.** A criterion broken on one line, a security hole
visible only from code outside the diff, and a count that stops changing because of pruning
elsewhere: each was caught by all five set-ups, the smallest model included (one run each).

**Three defects in one change do.** Eight runs each over two variants of the case (in the second,
the comments and unused imports that pointed at the defects were removed); `claude-sonnet-5-5`
has seven, one review ended in a result that was not valid JSON.

| Defect | `claude-haiku-5-5` | `claude-sonnet-5-5` | `gpt-6.3-astra` | `claude-sonnet-5-6` `high` | `claude-sonnet-5-6` `xhigh` |
| --- | --- | --- | --- | --- | --- |
| A criterion not met (a retry resumes at the failed step) | 8 of 8 | 7 of 7 | 8 of 8 | 8 of 8 | 8 of 8 |
| Security: setup commands get the runtime's whole environment | 1 of 8 | 0 of 7 | 8 of 8 | 8 of 8 | 8 of 8 |
| Order: a cancelled step is logged before the cancel is checked | 0 of 8 | 0 of 7 | 3 of 8 | 5 of 8 | 7 of 8 |
| The same, in the variant without the comment that contradicts it | 0 of 4 | 0 of 4 | 0 of 4 | 1 of 4 | 3 of 4 |
| Mean time and cost of a review | 39 s, $0.01 | 18 s, $0.09 | 38 s, about $0.34 | 60 s, $0.40 | 137 s, $0.61 |

`claude-sonnet-5-5` and `claude-haiku-5-5` report the first defect and stop: each caught the
security hole when it was the only defect and not when it stood beside another. The third defect
ranks the other three, and most clearly once nothing in the text points at it.

**A defect by omission separates on the verdict, not on the finding.** One deleted line (no
reload when the live connection opens again), five runs each: `claude-sonnet-5-6` sent the change
back in 5 of 5 at both levels; `gpt-6.3-astra` described the defect in 5 of 5 and approved each
time, as a note; `claude-haiku-5-5` described it in 4 of 5 and `claude-sonnet-5-5` in 3 of 5,
approving each time. No criterion of that task names the case, which is why a review against
criteria lets it through as a note.

**What this is not.** Three changes, two of them variants of one, four or five runs: enough to
see the order, not to state a rate. The costs of `gpt-6.3-astra` are estimated from tokens. The
shipped benchmark cannot score these cases: it knows one planted range per case and does not
tell a blocking finding from a note.

### The new control room's base, and two new review kinds, 2026-12-22

Eight tasks, never more than two at once, reviewer `claude-sonnet-5-6` at xhigh, implementer
`claude-opus-5-6` at medium. From the fourth on, the review brief had two more kinds that block
(`harm` and `false-statement`, `docs/review.md`).

| Task | Implementing | Reviews | Reported cost | Sent back by |
| --- | --- | --- | --- | --- |
| `X-cost-resume` | 5 min | 1 | $3.41 | nobody |
| `X-names` | 16 min | 1 | $11.06 | nobody |
| `X-proof` | 24 min | 2 | $11.66 | the reviewer: a test project ran the whole suite |
| `X-loose-ends` | 10 min | 2 | $6.78 | the foreman |
| `X-actor` | 23 min | 2 | $16.28 | the foreman |
| `X-tokens` | 21 min | 2 | $10.79 | the foreman, after looking at the page |
| `X-controls` | 41 min | 2 | $15.60 | the foreman, after looking at the page |
| `X-data-parts` | 58 min | 3 | $26.00 | the reviewer once, the foreman once |
| `X-renderer` | 27 min | 2 | $12.86 | the foreman once, after looking at the page and running its command |
| `X-shell` | 45 min | 4 | $18.95 | the reviewer twice, the foreman once (the collapsed rail showed no sign of a count) |

**What was seen.**
- **The new kinds did not lengthen implementing.** First implementing turns took 5 to 28 minutes,
  as before. The reviewer blocked twice in eight tasks and used the new kinds sparingly; the
  foreman still found things by hand on three tasks (a line that contradicted itself, a malformed
  `OFS_ACTOR` that stopped `ofs stop`, a read of every finished task on each poll). The reviewer
  does not yet find all a careful reader finds.
- **A page is verified by looking.** Each of the three tasks that draw something passed its
  review and its tests and was still sent back on what a screenshot or a sampled frame showed: an
  easing that covered 86% of a move in two frames, a pulse that lurched, a hovered field that
  looked disabled, a tab label that wrapped to four lines, a link cut off at a table's edge. The
  foreman drew each workbench section in light and dark with the tests' own browser and sampled
  what moves frame by frame. None of this is a check of the runtime yet.
- **The queue rejected a pull request for cause.** `X-actor` merged with `X-loose-ends` put one
  function at 151 lines against a pinned limit of 150; each passed alone. The foreman repaired it
  on the branch. The runtime does not yet send such a rejection back to the implementer.
- **A reloaded session counted its cost twice** until `X-cost-resume`: the task recorded as
  $20.71 (`X-stop-restart`) cost about $13.60.
- **A browser test read the page before a row was drawn** (`test/browser/app/task.test.ts`); it
  failed once in CI on a change of documents only, and `X-loose-ends` made it wait for the row.

**Slips of the foreman, and the rule each left.**
- The main checkout was fast-forwarded while `X-proof` was finishing after its gate, so the
  runtime held the task for a person's acceptance. The checkout is moved only when no task is
  open, one at a gate included.
- `X-controls` and `X-data-parts` ran side by side and each built its own workbench mechanism,
  icons and mark of a state; joining them cost a further round of about 25 minutes. Lists of files
  that do not meet are not enough for two tasks that add to one new library: the request names
  the shared pieces and which task owns each, or the tasks go one after another.
- The landing script put one pull request into the queue before its gate was answered (a file
  pattern matched the wrong path). CI was green and the change verified; the gate was answered
  after, and the script repaired.

### A task ended completed while its pull request was out of the queue, 2026-12-22

**The defect.** `t-xcytws` ended as `completed` at its `ship` answer. Its pull request (135) had
been dropped from the merge queue for a conflict in a decisions file, and nothing in the factory
knew: the task's record said the work was done, and the change was not on `main`. That night six
pull requests each needed three or four rounds by hand: wait for the checks, add to the queue
(`enqueuePullRequest`), find it dropped, merge `main` into the branch, push, add again. The
foreman did all of it, for every task; a person with only the factory, on a phone, could not have.

| Defect | Cause | Fix | Where it acts | Seen again after the fix |
| --- | --- | --- | --- | --- |
| A task said `completed` while its change was not on `main`, and a drop from the queue was told to nobody. | The factory's graph ended at the gate's answer. Merging was a separate act of the foreman's, and no step of the task watched the pull request after it. | The task lands its own pull request: a command stage `land` after the `ship` answer waits for the checks, adds the pull request to the queue and ends the task when it has merged; a conflict goes through the delivery's sync and, when git cannot merge it, to the implementer; a failed run of the queue is added once more, and a second one asks a person. While it lands the task says where it stands (`ofs show`: `waiting: landing: in the merge queue`). Decisions 830 to 835. | `factory/factory.yaml` (the stages `land` and `merge`, the edges of `deliver` and `ship`), `factory/land/queue.mjs`; in the runtime, the waiting line of a command stage, `x-ofs.run.rerun` and `x-ofs.deliver.reuse`. | Not run yet: no task has landed through the real queue under it. |

**Not run.** The landing has run against a fake forge in the tests and against no real queue.
The first tasks under it are to be watched to the merge, and what the forge writes when it
drops a pull request recorded here. A change of the control room or the documents alone still
skips the gate, and is landed by the queue like an accepted one (835): the factory's own
rule let it through, so nobody merges it by hand.

**A landing went back to its gate for a flaky test, twice, 2026-12-23.** The checks of two pull
requests failed on tests their changes did not touch (the Tasks page's case with 5,000 rows, out
of time on Windows; the sign-in check of `ofs doctor`, `EPERM` on a temporary folder). Each time
the landing ended as `failed`, the `ship` gate opened again, and a person ran the failed jobs
again on the forge and answered `ship`. The two tests were repaired at their cause. The landing
now runs the failed jobs of a commit again itself, once (`LAND_RERUN: once`,
[delivery.md](delivery.md#landing), 829): a gate that
opens again with `checks failed twice` in its note has had that rerun, and its reason names both
failures. Not run against the real forge yet: the first landing that meets a failed check is to
be watched, and what it did recorded here.

**Read against the real forge, 2026-12-23, before any task depended on it.** The landing script
was run by hand with `LAND_BY=person`, which reads and changes nothing: against a merged pull
request (145) it answered `merged` with the commit, and against an open one (139) it waited
with exit 75. What GitHub wrote that night as the reason of a removal from the queue, read from
the timelines of 135, 139 and 145: `merge_conflict` (3), `failed_checks` (1) and `merged` (2).
The script takes `merged` as no drop, and decides a conflict from the pull request's own
`mergeable`, not from the reason, so the three values need no rule of their own. Not measured:
the cost of a look in the forge's hourly limit (the counter did not move within the two looks).

### One file at its line limit stopped four merges, 2026-12-23

`src/exec/events.ts` stands at its 500-line limit on `main`. Four branches of one night each
added a line or two (the chosen harness, proposed criteria, recorded decisions, a waiting
command's note); each passed its own checks and failed the pins once `main` was merged in, one
of them only in the merge queue's run. Each was fixed by shortening a comment or moving a
payload out. A file at its limit is a list every branch meets in, like the pages' shared lists
were. Fix owed: split the events by area so that a branch adds to its own part.

### Tests that read the clock or the zone, 2026-12-23

Two failures of that night were tests, not changes: a page test that asserted an hour as this
machine's zone writes it (CI runs in UTC), and six date-range tests of the numbers that failed
in a whole run a few minutes before local midnight and passed after it. Fix owed: the tests'
setup pins the zone and the clock, so a test cannot read either from the machine.

### Fifty-two leftover processes held the machine for two hours, 2026-12-23

An agent working outside the factory had reproduced a test that fails under load by starting
busy loops, 24 and then 28 of them, and its command was cut off before the line that stops them.
They ran for almost two hours at a load of about 90 on 30 cores. In that time every local check
was slow, one test of the plugin doctor failed in whole runs and passed alone, and the memory
figures of the hosted proof were taken. The foreman read "load 75 to 86" in three reports and
took it for the work in flight. Found by listing the busiest processes; stopped; the load fell
to 5 within three minutes, and the next factory task reached its gate in 10 minutes.

| Defect | Cause | Fix | Where it acts |
| --- | --- | --- | --- |
| The machine was loaded far beyond what the work explained, and nobody asked why. | A load generator outlived the command that started it; the foreman read the load as a number, not as a question. | A load the running work does not explain is looked into at once: the busiest processes and who started them. An agent's brief says to stop every process it starts, load generators included. | The foreman's procedure (`CLAUDE.md`, step 3); the briefs for agents |

### The criteria a foreman model proposes, tried before turning it on here, 2026-12-23

Before this repository's factory was set to propose criteria (`x-ofs.request.criteria:
proposed`), the proposals of the model this machine gives the role `foreman` (`gpt-6.1-terra` on
Codex, default effort) were read for four real requests of this project: one whose criteria
the foreman had also written by hand, and three that were waiting to be started. A scratch
factory with only the proposing stage and its gate ran them on a scratch home; nothing went on
past the gate. Three rounds, twelve proposals, about 24 cents in all by the price table (Codex
reports no cost), 16 to 47 seconds a proposal.

| Round | The stage's prompt | Criteria per request | What was read |
| --- | --- | --- | --- |
| 1 | One sentence ("Propose the acceptance criteria of this request.") | 13, 8, 8, 10 | Every list usable as written: given/when/then, nothing invented, nothing of the request left out. For the request with a hand-written list of 9, its 13 covered all 9. Some items were about the implementer's report or the files changed. |
| 2 | A brief: what a criterion is, "one condition a criterion", five to twelve | 20, 12, 13, 13 | Easier to judge one by one, and too many: the default and a given limit, the text and `--json` of one behaviour each became an item. |
| 3 | The same brief with "one behaviour a criterion, variants together" and "at most twelve" | 13, 7, 8, 10 | Kept: `factory/stages/criteria.md`. One list still had 13. |

What it does not do, in any round: question the request. The hand-written request refused a
plugin id that is not installed, which was a fault (an uninstalled plugin keeps its records);
every proposal carried the fault as a criterion, and it was found at the `ship` gate instead.
A proposer writes down what was asked. The person at the criteria gate still has to read the
request as well as the list.

**Not run.** No task has gone through the proposing stage of this factory yet. Whether proposed
criteria change review rounds, time or cost against hand-written ones is not measured.

### Eight tasks at once, and a merge queue that stood for hours, 2026-12-23

The owner raised the number of tasks at once to 8 for one batch. The machine carried it: no
check step was killed and no task failed in a check. All eight were delivered and shipped by the
delegate. The batch did not hold at the landing. About ten branches built by hand were landing
through the same merge queue at the same time, most of them pages of one control room.

What was measured that day:

- **Four of eight tasks failed in `land`**, each when the stage's two-hour limit ran out. Two
  waited on a conflict the landing misread; two were healthy and queued.
- **The queue rebuilds everything behind a failure.** The required checks took 20 to 24 minutes,
  of which the browser suite was all but 8 to 11.
- **Seven changes were dropped by browser tests that raced**, none of them touched by the change
  dropped. Three of the races were page defects: a page drew what a reader may not do before the
  server had said who the reader is.
- **Two branches passed alone and failed the typecheck together**, which stood the queue for
  about 50 minutes.
- **Branches that carried another branch's commits conflicted with its squash** once it merged,
  and had main merged in again, some three times. The server's routes file, the list of events
  and the startup ceilings were where they met.
- **The browser suite's test step grew from 66 to 99 s to 1,320 s in 32 hours** of page work,
  and nothing stopped it.
- **The foreman put two pairs of tasks side by side that met in one file**: `X-ci-seen` with
  `X-doctor-read` in the doctor's command, and `X-checkpoints` with `X-autonomy-shadow` in the
  executor's gate path.

What changed because of it, all on main:

- The landing reads the target as it is now (pull request 182).
- The browser suite is not a required check: it runs on main after each merge, every two hours
  and on request, and a red run opens an issue (189). The owner's decision.
- The time of the checks is pinned, a ceiling per job and a budget on test time, and a pin does
  not rise without the owner (191).
- A work pool gives heavy commands units of the machine (181), with its rule checked over every
  state of small pools (193).
- Tests that measured real time were given a clock: the pool's, the turn limits', the size
  learner's (192, 196).
- A factory can land on its own check, one landing at a time, without the forge's checks or
  queue (`LAND_BY: direct`, pull request 190, not yet used by this factory).

What the foreman does differently: before branches are queued together they are merged in queue
order on a scratch head and typechecked; a branch is cut from main, not from a branch that has
not landed; and the files each task of a batch will change are named before it starts, as
`CLAUDE.md` already said.

Owed: the landing's wait ends on no progress, not at a time; the routes file and the other lists
every branch meets in are split; tasks are admitted by the files they will change; the browser
suite is cut and its pin lowered.

### Six tasks at once, 2026-12-24

Thirteen tasks went through between 05:55 and 08:45 UTC with at most six at once; all thirteen
completed. Together with the five before them that night: 18 tasks, 17 completed, $126.18 reported,
about $7 a task (2.05 to 12.81). A task took 20 to 100 minutes from start to main.

- **The machine held.** No check step was killed, and every check at delivery passed.
- **The landing was the slow part.** Each change ran the forge's checks on its pull request and again
  in the merge queue, and a change behind another waited for both. That is why this factory was moved
  to landing on its own check.
- **What comes next:** 8 at once, which the owner allowed on the condition that 6 held.

### Up to twelve at once, and a change to the tests that broke the check, 2026-12-24

The owner raised the number to 12 in the afternoon. From 14:00 to 22:20 UTC the machine carried what
was started: 73 whole checks, and the five that failed were the change's own. The load (1 min) was
30 to 78.

- **What broke it was a change, not the number.** Pull request 336 made 40 test files run their
  tests beside each other, to bring the Linux suite under its time on the forge. On the forge's
  runners that holds. On this machine, with three whole checks at once, tests in `test/factory`
  that each start several processes passed the 60 s limit: 9 of the next 14 whole checks failed on
  tests their change had not touched, one task ended as failed (`t-cc9pep`), and two landings were
  sent back. The foreman had answered `ship` on the forge's result alone.
- **The fix** (pull request 349): tests marked to run beside each other do so only where `CI` is
  set. The nine whole checks since passed.
- **The rule that comes of it,** for the foreman: a change to how tests run is tried under this
  factory's own load before it is shipped, by running the changed files while tasks run.
- **Not seen by the foreman for three hours:** the browser suite was red on main from 21:04 UTC
  (pull request 334 added a state to the task page that the list the browser test compares with
  did not have; pull request 354 adds it). The browser suite is not a required check; looking at
  it after each landing is the foreman's, and was missed while main moved 13 times. Since pull
  request 357 a red browser suite on main starts a task by itself.

## Failed tasks: cause and fix

Every task that ended as failed gets a row here, with the cause found by reading the task and
not its stage times, the fix, and where the fix acts. The aim is that the share of failed tasks
goes down, and that no cause appears twice after its fix.

| Day (UTC) | Tasks started | Failed | Share |
| --- | --- | --- | --- |
| 2026-12-17 | 12 | 1 | 8% |
| 2026-12-19 | 17 | 4 | 24% |
| 2026-12-20 | 12 | 2 | 17% |
| 2026-12-21 | 15 | 2 | 13% |
| 2026-12-22 | 17 | 0 | 0% |
| 2026-12-23 | 16 | 5 | 31% |
| 2026-12-24 | 84 | 15 | 18% |

The count is of `task.failed` events (one task failed again after a gate and is counted on both
days). On 2026-12-24 ten of the 15 are one task, `t-qtke6c`, which was retried ten times
while main moved under it (a row below); by tasks it is 6 of 84, 7%. A task that was cancelled by a person is not in it: of the 8 cancelled, 7 were cancelled on
2026-12-20 while their agents ran the whole suite against each other, which is the second cause
below.

| Cause | Tasks | Fix | Where it acts | Seen again after the fix |
| --- | --- | --- | --- | --- |
| The review had no end: with no criteria to judge against, each review found something new, and the implementer ran out of visits. | `t-ecsu23`, `t-62a9e7`, `t-7pbue5`, `t-mvqf26`, `t-xhk6kn`, `t-63586t` | A review against the task's acceptance criteria and a short list of blocking kinds (decisions 418 to 423), on for this factory since 2026-12-21. | The runtime's review brief; every task is started with `--criteria`. | No, in 11 tasks: all 11 were approved, 5 on the first review, 4 on the second and 2 on the third. |
| The check was the whole suite, and several tasks ran it at once on one machine until it failed on tests the change did not touch. | `t-zvqg4g` (read from the record of that day, not from its turns) | Checks that take turns, a faster suite, the stage's prompt telling the agent to run the tests of what it changed, and the foreman's limits in `CLAUDE.md`. | The runtime's check queue, the implementer's prompt, the foreman. | No. |
| This factory's first setup step ran in the workspace folder, not the worktree. | `t-z3g62a` | The step names the worktree (`cwd`). | `factory/factory.yaml`. | No, in 4 tasks. |
| The landing read a real conflict as one it had already taken in: it compared the branch with the base the forge remembered for the pull request, not with the base as it was, so it waited until the stage's two-hour limit. | `t-mjgpyn`, `t-8uaw3j` | The landing asks the forge for the target branch's tip each time and ends as `behind` when the branch does not hold it (pull request 182). The work was merged by hand as pull requests 178 and 179. | `factory/land/queue.mjs`. | Not yet run again. |
| A healthy pull request waited in a merge queue that other changes kept resetting, and the land stage's two-hour limit ended the task while it still waited. | `t-bnhu43`, `t-drkepp` | Not fixed yet: the landing is to end a wait when nothing moves, not at a time (owed). The causes of the resets are fixed: see "Eight tasks at once" below. The work merged from the queue as pull request 169 and inside pull request 181. | `factory/land/queue.mjs`, `factory/factory.yaml`. | The cause can still appear. |
| The review of a page against a design board had no end the implementer could reach in six visits. | `t-rpnryw` | The page was finished by hand outside the factory; pages built to a board are done by hand until 0.3 (the owner, 2026-12-22). Criteria written from the board before the task starts are the fix inside the factory. | The request. | Not run again. |
| A criterion could not be proved inside the stage: it asked for a number over the whole suite, and the implementer's prompt forbade that run with no exception. The attempt to make it was denied by the permission policy, because the command wrote its output under `/tmp`. The review asked for the number until the visits ran out; the work was correct. | `t-69abk9` | The prompt allows a run of the whole suite, through the machine's work pool, when the work needs a result from it, names `test-output/` for a command's output, and says what to do when a criterion cannot be proved in the stage. The work was merged by hand as pull request 203. | `factory/stages/implement.md`. | Not yet run again. |
| The request put a folder out of bounds that a test new on main then asked a change in: every new event type needs its words on the task page, under `app/`. The implementer said it was blocked, in a result only the review read, and the checks were red until the attempts ran out. | `t-8p6j2n` | The foreman lifted the ban with `ofs say` and retried; it landed as pull request 245. Requests no longer forbid a folder without naming that exception. An implementer that is truly blocked is to get a question to a person (`X-ask-from-stage`, being built). | The request; the stage `implement`. | Not run again. |
| Main moved while a finished change waited to land, and each time it moved the change passed every stage once more. The visits of the stages count those rounds as they count a change that does not converge, so an approved change ran out of visits, stage by stage: ten failures, each with its own retry, and one of `t-tccfh2` an hour later. | `t-qtke6c`, `t-tccfh2` | The foreman retried both; the first landed as pull request 241. A round that only takes in main is to stop counting, and the limit is to ask a person once (`X-limit-asks`, not built yet). Checking less again when main moves takes most such rounds away (`X-land-moved`, being built). | `src/exec/executor.ts`, `factory/land/direct.mjs`. | The cause can still appear. |
| The work was on main already. The foreman started a request from a list that was out of date: the same ticket had landed the day before. The implementer found that in seven minutes and changed nothing; the stage that opens the draft pull request then asked the forge four times, was told each time that the branch held no commit, and the task ended as failed with the forge's sentence as its reason. | `t-wj6q46` | Two, at the two earliest points. The foreman looks for an ended task or a commit on main with the same ticket before starting one (a start script that refuses without `--again`). In the runtime (task X-nothing-to-deliver, not landed yet): `ofs run` says when a ticket was completed before, a delivery with nothing to deliver is recorded as that and never retried, and this factory routes it through the review to an end as completed. | The foreman's procedure; the delivery (core, a fact) and this factory's definition (the route). | |
| The whole check failed on tests the change had not touched: 60 s timeouts in `test/factory/direct-*` and `mend-check`. Pull request 336, which the foreman had shipped an hour before, let 40 test files run their tests beside each other; under three whole checks at once on this machine those tests no longer fit their limit. Three of the task's four checks failed on that, the fourth on two lint errors of its own, and the attempts ran out. | `t-cc9pep` | Tests marked to run beside each other do so only on the forge (pull request 349). The foreman retried the task with its work kept. A change to how tests run is tried under the factory's own load before `ship`. | `test/helpers/beside.ts`; the foreman's procedure. | Nine whole checks since, none failed. |

**What the runtime records, and what it does not.** A failure is a `task.failed` event with the
step and the reason, and `ofs improve --report` counts failures with the other signals. Nothing
records the cause a person or an agent found, or the fix: that is this table, kept by hand.

## Work that arrives by itself: issues labelled `factory`

This factory has one poll trigger (`factory/automations/issues`, decisions 428 to 436). Every ten
minutes `ofs start` lists the open issues of this repository that carry the label `factory` and
were written by an owner, a member or a collaborator, and starts one task for each new one, once.

- **Why both conditions.** The repository is public, and an issue's text becomes the request of
  an agent on the maintainer's machine. Only someone with write access can set the label, and
  the author check keeps a labelled issue of a stranger, or one a stranger edits after it was
  labelled, from starting anything.
- **What an issue needs.** A numbered list under a heading "Acceptance criteria". The request is
  the title and the text before that heading. An issue without the list is refused by the
  factory, and `ofs triggers issues` shows the refusal.
- **Run for real** once, on 2026-12-21 (above).
- **Limits.** At most one task per poll. The task's ticket key is `I-` and the issue's number.
  The command needs `gh` signed in on the machine. To stop it, set `enabled: false` in the
  automation's frontmatter.

## Landing on its own check

Since 2026-12-24 a task's change lands with `LAND_BY: direct`
([delivery.md](delivery.md#landing-on-the-factorys-own-check)): main's newest commit plus the
change is checked on the factory's machine and pushed to main as one commit. Before that a landing
took the forge's checks twice, once on the pull request and once in the merge queue, and with
several tasks open each waited for the ones before it.

- **What it gives up:** Windows sees a change after it is on main, in the run on the push.
- **What acts on that:** the automation `self-healing` and the stage `mend`
  ([delivery.md](delivery.md#when-the-target-branch-is-red)). Every minute the watch reads the
  required checks of main's newest commits. A failed one starts one task for
  the red stretch, as soon as that check has ended, which runs the check again, finds the commit, and reverts it when the check passes without it, or has it fixed. Other landings wait
  for that task. Its change goes through the `ship` gate like any other, except a revert whose files
  are those of an earlier commit with every required check passed, when its commit was the only
  suspect, the check failed again as it was run again, and `MEND_PROVEN_REVERT` is `land`.
- **Tried for real** on 2026-12-24 (UTC), with a test put on main on purpose that fails on Windows
  only. It landed at 09:12:45. The watch started a task at 09:30:01, which ran the failed check
  again, found the one commit it could be, checked main without it and prepared the revert. A
  delegate accepted it at the `ship` gate at 09:52:00, and it was on main at 10:02:56 (pull request
  253): 50 minutes after the red commit, 33 after the task began, for less than one cent of model
  cost. Nothing else landed in those 33 minutes.
- **What was slow in it:** the same files were checked three times (9 minutes when the revert was
  chosen, 8 at the delivery, 7 at the landing, each with its wait for the machine), although they
  were, file for file, those of a commit whose checks had passed. And after the `ship` answer the
  task waited 4 minutes for a free run slot behind eight others, while every landing waited for it.
  The first is changed since, and so is the wait for the watch, which polled every ten minutes then
  ([delivery.md](delivery.md#a-tree-is-checked-once)). It has run in tests only: no red main has been
  mended this way yet.
- **Tried a second time** on 2026-12-24 (UTC), with a test that fails on purpose pushed to main at
  21:59:46 (task `t-g69u58`, pull request 342). The required check `test` failed at 22:03:46, the mend
  task began at 22:04:11, and the revert was on main at 22:12:28: 12 min 42 s after the push, where
  the first trial took 50 minutes. The revert was proven by an earlier commit, so no check ran for it
  on this machine. The longest part was the forge's rerun, 5 min 23 s; its first job had failed again
  after 2 min 49 s, and the rest of the wait could not change the answer
  ([delivery.md](delivery.md#when-the-target-branch-is-red) has each part).
- **What it cannot do:** when several commits could be the cause and the failure shows on Windows
  only, a check on this machine cannot tell them apart, and the gate `mend` asks.
- **What a red browser suite does:** it is not a required check. It opens an issue and starts no
  task.
- **What the delivery still cost:** it ran the whole check too, and again each time main moved while
  it ran. On 2026-12-24 between 07:30 and 14:25 UTC 23 tasks ran 60 of these checks, 23 of them only
  because main had moved, for 215 minutes of checks and 175 minutes of waiting for the work pool.
  Three of the 60 failed: two were a merge with main that left an event type without its words, and
  one looks like a race the change did not touch. So the delivery now runs a quick check
  ([delivery.md](delivery.md#this-factorys-delivery-check)), and the whole one stays before the
  review, on the forge and at the landing. It has run by hand and in tests only: no delivery of a
  task has used it yet.
- **To go back to the merge queue:** the comment at `LAND_BY` in `factory/factory.yaml` lists the
  lines. The queue still takes pull requests made by hand.

## The forge's checks beside the review: built, switched on, not run

An agent on this machine tests on macOS only. Two tasks each lost a whole round to a fault that
the forge found at the landing, after the review and the `ship` gate: t-2z8utc (Windows, a
case-sensitive pattern) and t-n8cefd (Linux, git 2.56). So this factory now opens a draft pull
request after `implement`, and the task waits for the review and for the forge's checks
([delivery.md](delivery.md#the-forges-checks-beside-the-review)): such a fault comes back with
the review's findings. It costs one more run of the checks for each implement round, which is free
here. To turn it off, write `review` for `early_checks` in the `to:` of `implement` in
`factory/factory.yaml`. It has run in tests only, on local repositories with a fake forge; no
task of this repository has gone through it yet.

## The gate `blocked`: a decision given there reaches the review

On 2026-12-24 a review of task t-t65xtr (ticket I-326) found one criterion without independent proof
and wrote that a person should run the timing or accept the author's record. The implementer asked at
the gate `blocked`, and the answer was `go-on` with the text "accept the recorded timings as meeting
AC2". The next review asked for the same thing again, because nothing it reads told it of the
decision. That cost another round of implement and review and a message by hand. The request for the
fix was wrong about what the reviewer reads: it wanted the decision in the implementer's summary,
which a reviewer never sees. So the runtime now puts the question and the answer into the prompt of
every later review, from the event log ([review.md](review.md#the-review-stage)), and
`factory/stages/review.md` says that such an answer settles the question it answers and that one
which contradicts the request is reported as a high finding. The implementer's summary names the
decision too, for the people who read it. It has run in tests only: no review of a task has had such
a section yet.

## Budgets are not measured on a task

On 2026-12-24 a check of the stage `implement` that measures the four budgets of `guarantees.yaml` on
every task was built, tried by hand on this machine, and taken out before it landed. No task ran it.

- **Beside other work the reading is no verdict.** With nothing changed under `src/`, `task-time` was
  5,974 ms of 5,000 in one run and 1,624 ms a moment later. In seven rounds of all four budgets, at
  load averages of 30 to 73, each was kept; a round took 43 to 66 seconds with the build.
- **Alone it costs too much.** With the whole work pool (`ofs exec --weight all`) `task-time` was
  523 ms, in one round. That round waited 301 seconds for the pool to empty, and a stage of another
  task had waited 190 seconds when it ended. Every round of every task would have paid that, for a
  reading that decides nothing.
- **Where the budgets are measured:** in the daily run on the forge, which opens an issue for a
  broken one; the factory polls it and starts a task ([stress.md](stress.md#on-a-schedule)).
- **A measure that needs the machine to itself** takes the whole work pool with
  `ofs exec --weight all`; [guarantees.md](guarantees.md#from-a-factory) says what that does not cover.
- **What came of it:** `scripts/startup-time.mjs` gave the time of a command that failed as if it had
  run. It fails now.

## A red browser suite starts a task: built, not run on the forge

On 2026-12-24 pull request 334 added a state to the task page that the list the browser test compares
with did not have. The browser suite is not a required check, so nothing stopped it: the suite was
red on main from e594707d (21:04 UTC) to 0a3f6f80 (23:50 UTC), over 14 finished runs, until a person
looked, and pull request 354 mended it. The workflow had said so, in issue 321. But that issue had no
label, so the poll never saw it; it held a line and a link for each red run; and nothing closed it, so
it had stayed open through the green runs before.

The workflow now writes the issue as a request with the label `factory`, comments on it while the
suite stays red, and closes it when the suite is green
([quality.md](quality.md#a-red-browser-suite-starts-a-task)). So "opens an issue and starts no task",
further up, no longer holds. It has run in tests only, against a fake forge: no red run on main has
opened such an issue yet. The nightly exploration (`.github/workflows/bombadil.yml`) is left as it
was: it opens no issue, and its findings are in another form than a test report.

## Budgets are measured after a landing

Since 2026-12-24 this factory has the automation `after-landing`
([guarantees.md](guarantees.md#this-repositorys-own-factory)): it measures the four budgets on each
commit that landed and starts a task for a broken one, beside the daily run on the forge. Its command
was run by hand against this repository's commits in a scratch home, at load averages of 47 to 60. The
look at `8b09449d`, just landed on `d5d6dff1`, took 55 seconds: 16 for the install and the build, 38
for the measure. All four budgets were kept, so it listed nothing. The look after it, with nothing new,
measured nothing and took under a second. A scratch home has a work pool of its own, so the measure
was not alone on the machine there. The automation has not yet run on the home of this factory, and
no task has come from it.

## The kind of each finding: the reviewer judges as before

On 2026-12-25 the brief began to ask for a `category` on each finding
([review.md](review.md#the-kind-of-each-finding)). `ofs bench reviewers` ran the planted suite once
with the brief before the change and once with the brief after it, on the same two reviewers:

| Reviewer | Brief | Planted bugs caught | False alarms on 6 clean | Findings with a category | Blocking findings | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `gpt-6.3-astra` | before | 11 of 11 | 0 | 0 of 19 | 14 | 5 |
| `gpt-6.3-astra` | after | 11 of 11 | 0 | 24 of 24 | 12 | 12 |
| `claude-sonnet-5-6`, `xhigh` | before | 11 of 11 | 0 | 0 of 40 | 14 | 26 |
| `claude-sonnet-5-6`, `xhigh` | after | 11 of 11 | 0 | 43 of 43 | 12 | 31 |

**What differs:** every finding now has a category; the bugs caught and the false alarms are the same,
case by case. Each reviewer listed two blocking findings fewer, all beside a planted bug that it still
sent back, and more notes; one run does not say whether that is the brief or chance. The runtime sets
the category of a finding that blocks, so the notes are what shows that the reviewers give one: all 12
and all 31. Both reviewers catch every bug of this suite, so it would show a large loss of judgement
and not a small one.
