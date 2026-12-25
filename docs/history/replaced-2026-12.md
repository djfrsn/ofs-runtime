# Passages replaced on 2026-12-25

> **History.** When the plans and dated records moved here, single passages of the documents were
> corrected or cut. Each is here word for word, under the document and the heading it stood in.
> The document says what is true now. A passage in which only a link was pointed elsewhere is not here.

## `README.md`

**In "Control room":**

It listens on `127.0.0.1` only, answers only requests for its own address, and loads nothing from
another site. It acts as whoever started it, with the rights the command line gives them, through
one set of routes that ask for the page's own origin and a token of the session; every read opens
the state stores read-only. There is no login: any process on this computer can use it while it
runs. **`ofs ui --read-only`** changes nothing and shows the commands instead. See [`docs/ui.md`](../ui.md). This
repository was changed through its own factory while the page was built;
[`docs/dogfood.md`](../dogfood.md) is
the record, with the costs and what went wrong. A task of that factory
([`factory/`](../../factory/factory.yaml)) implements, has the diff reviewed on another model, lets the
runtime open the **pull request**, and then waits at its `ship` gate: answering `ship` means a
person merges that pull request, and `rework` sends the task back and updates the same one. The
gate decides whether to open from the base the runtime's own log holds, so a task cannot steer
past it by moving a ref in its worktree.

**In "Documentation":**

| | |
| --- | --- |
| [`docs/dogfood.md`](../dogfood.md) | The record of this repository changed through its own factory: tasks, costs, interventions, frictions |

| | |
| --- | --- |
| [`docs/roadmap.md`](../roadmap.md) | What remains, and a proposed order for 0.2.x and 0.3 |

| | |
| --- | --- |
| [`docs/design/contributions.md`](../design/contributions.md) | How a plugin adds to the control room: views from registered components (the schema and the renderer are built; the plugin host stores what a plugin declares and shows no view yet), and records the host draws (not built) |

| | |
| --- | --- |
| [`docs/design/agent-messaging.md`](agent-messaging.md) | A proposal for messages between agents, not planned; what the agent adapters do with a client's tools |

## `docs/config.md`

**In "Fields":**

| Field | Default | Meaning |
| --- | --- | --- |
| `sources` | `[]` | Component sources (`{ git, ref?, path? }` or `{ path }`). Kept for the resolver; not used yet. |

## `docs/delivery.md`

**In "What a factory declares":**

- in a factory whose task workspace holds several repositories
(`x-ofs/deliver-several-repositories`): this part delivers one repository per task, and the
part of 0.2.4 that builds stacks delivers a change that spans several.

**In "The push":**

- **Never forced.** A push the remote refuses as not fast-forward fails the stage's attempt with a
message that says the remote moved and names the branch. Take the remote's commits into the
branch (`git fetch` and merge) and let the stage run again. The force push with lease at a gate
of decision 234 is left for the part of 0.2.4 that needs it; this part never forces a push and
has no option to.

**In "A task on top of another task":**

- **What a child does not get: later commits of the parent.** Its branch is cut once, when its
workspace is prepared. A commit the parent makes after that is not in the child, and the
runtime does not fetch, rebase or merge it in — taking a target's commits in by a merge is
patch 0.2.6.

## `docs/design/contributions.md`

**In "The contribution contract":**

Status: version 0, approved by the owner on 2026-12-22. Built so far: the schema of a view, its
limits and what draws it ([The schema](../design/contributions.md#the-schema)); a plugin host that checks and keeps the views
a plugin declares, and takes and stores observations and the bodies of views
([`../plugins.md`](../plugins.md#what-a-plugin-may-answer); there an observation also has an `id`,
which the table below lacks, so that a repeated delivery replaces a row and adds none); the
places of the control room's pages that show them ([What is built](../design/contributions.md#what-is-built)); measures,
each group of them a tab on Metrics ([`../plugins.md`](../plugins.md#measures)); and signals, evidence
in the improvement report ([`../plugins.md`](../plugins.md#signals)). It says how
a plugin adds to the control room. It replaces the slot lists of
[`plugins.md`](../design/plugins.md) (section 7) and [`ui-transition.md`](ui-transition.md)
(section 14). While the version is 0 it is changed whenever a real plugin shows it is not
enough.

## `docs/design/direction.md`

**In "Direction":**

Status: the owner's decisions of 2026-12-22, with what follows from them. A row or section
marked *proposed* is the author's design and not yet the owner's word. This document is the first one to read before
designing or building the control room, the plugin host or anything that serves more than one
person. Where an older design document disagrees with it
([`ui-transition.md`](ui-transition.md), [`plugins.md`](../design/plugins.md)), this one holds, and the
older one says so at its top. Nothing here is built unless it says so.

**In "Order of work":**

| | Work | Depends on |
| --- | --- | --- |
| 3 | The proof of [`ui-transition.md`](ui-transition.md) (every library under the server's security rules), extended by: one command for the runner and the server; the hosted mode refusing to start without sign-in. Done: [`proof-results.md`](../design/proof-results.md), [`ui.md`](../ui.md#one-command-and-a-hosted-one) | |

| | Work | Depends on |
| --- | --- | --- |
| 5 | Tokens and components to [`language.md`](../design/language.md) and [`contributions.md`](../design/contributions.md); then the shell; then the pages, as `ui-transition.md` orders them | 3 |

The roadmap patches 0.3-a (run to a checkpoint) and 0.3-b (answering gates in the control
room) follow the pages, as before; 0.3-b no longer needs a PIN.

## `docs/design/language.md`

**In "The control room's design language":**

The design itself is a canvas kept outside this repository; this document states only what
[`ui-transition.md`](ui-transition.md) already records of it, and rules decided here.

**In "Tokens":**

A theme sets colours only. It cannot change layout, type or spacing, so no theme can break a
page and no page can break a theme. [`cli.md`](../cli.md) says what a person's own theme file may
hold; section 7 of [`ui-transition.md`](ui-transition.md) says how themes are tested.

**In "The frame":**

- **It only reads.** Where a person would act, it shows the command (`ofs start`).

**The pages of a factory are one list**, `navigation()` in
[`navigation.ts`](../../app/src/shell/navigation.ts), in the order of the design. An item has an id,
a label, an icon and, where something waits there, a count, which is `99+` over 99. An item without
an address is not built yet. A page of the runtime is a line of `OWN_PAGES`, its id in `PAGES` of
`address.ts`, a line of the list in `navigation.ts`, and an icon in the kit. A plugin's view that
attaches to `page` is an item before Factory definition, by id, from `pluginPages` of the shell's
services, with a mark that says which plugin it is from; nothing fills that list until the
plugin host serves views. What the sidebar says of each factory is put together in
[`groups.ts`](../../app/src/shell/groups.ts).

**The data of the frame** is read through one module, [`reads.ts`](../../app/src/data/reads.ts),
which knows the addresses of the API it reads; a page has its own reads, built on the same `Ask`. Two
things are asked for elsewhere: the live stream, opened in `main.tsx`, and the colours of a theme, read in
`theme/theme.ts`. A query names in `meta.follows` the changes that make it stale, each a factory and a
kind. A message of the live stream marks `tasks`, `task:<id>`, `gates`, `proposals` or `polls`
(`live.ts`), and a connection that came back or a factory that became readable marks everything (`stale.ts`).
The first reads of a page wait for the stream to begin, so they are made once (`firstReads`). A
query may also follow `plugin:<id>`, but no message names a plugin yet, so only what marks everything
refreshes it. No event tells that a runner died or a proposal was made, so the runner is also asked
for every 30 seconds and the proposals every minute. The frame's own reads are `/api/frame` (the
version, who is here, the tasks that changed last), `/api/frame/proposals` (how many proposals of
the factory await an answer) and `/api/frame/factories` (the branch and the state of each factory).
All are asked for only once the overview has answered. The last loads every factory's files, so it
is asked for again only when the stream connects again or a factory becomes readable, and otherwise every five minutes.

**In "Adding a page":**

**What a page must not touch**: the frame (`app/src/shell/`), the shared reads (`app/src/data/`),
another page's folder, and the files above that find the pages. It uses the kit and writes no size
and no colour of its own; what the kit lacks is added to the kit, with its state on the workbench. It
sends no request but a GET. Its id, its label and its icon are already in the navigation.

## `docs/design/plugins.md`

**In "OFS runtime plugins and post-delivery outcomes":**

**Status: proposed; the first part is built.** Version 0.1 of 2026-12-19, with the sections "Direction", "Other approaches" and "Speed" added on 2026-12-21. Built is what [`../plugins.md`](../plugins.md) describes: install from a folder or a tarball, link, enable, disable, uninstall, doctor, the SDK, and the operations `initialize`, `register` and `shutdown`. Where the two differ, that document says what the code does. Every other command, contract and screen below is a proposal. The interface is version 0: it will change while the project's own features are built on it.

## `docs/design/runtime-verification.md`

**In "Verifying the OFS execution protocol":**

**Proposed implementation plan.** The first question is whether a delayed runner can
commit work after another runner takes over. Start there, then cover the rest of the
durable execution protocol. Each section below describes a separately reviewable change
and the evidence needed to accept it. No new verification results are claimed here.

**In "3. Generate implementation tests and compare every durable prefix":**

Build a Vitest harness under `test/exec/` using fast-check as a development dependency.
Generate small valid factories, scripted outcomes and schedules, including rejected
actions. Start with the reference fixture. Generate actions through runtime APIs so
the executor writes its own events. Reserve direct row edits for explicit fault tests.

After each committed transaction compare the task fields shared by
[projection](../../src/exec/projection.ts) and [replay](../../src/exec/rebuild.ts).
Include status, position, visits, gate answers, accepted outputs, retry deadline and
resolution where applicable. Never split an atomic event batch. Check lease ownership
separately. Preserve logical identities when normalizing generated IDs and timestamps.

**Acceptance.** A deliberately omitted projection update fails at the first divergent
prefix. Print the seed, shrink path, factory and minimized action sequence on failure.
A fresh process can replay the minimized case without relying on random generation.

## `docs/dogfood.md`

**In "The setup":**

- **Models:** implementer Claude Opus; reviewer chosen by the review policy, every time Codex
`gpt-5.6-luna` (independence `different-family`); foreman Claude Sonnet; reporter Claude Haiku.
At most two tasks ran at once. Changed on 2026-12-19 and 2026-12-20, for tasks started after
the change: the foreman role on Codex `gpt-6.1-terra`, the reviewer candidate Codex
`gpt-6.2-sol`, the implementer at reasoning level `medium`, and up to six tasks at once. No
task has yet ended under the new roles, so nothing is known about them.

**In "How many tasks at once":**

| Tasks at once | Shown | Where |
| --- | --- | --- |
| 1 to 3 | held | The tasks of 2026-12-19 above |

| Tasks at once | Shown | Where |
| --- | --- | --- |
| 4 | held once, on 2026-12-21 | Batch 1 below |

| Tasks at once | Shown | Where |
| --- | --- | --- |
| 6 to 8 | broke on 2026-12-20, when agents ran the whole suite themselves and a run took 70 to 150 s | "0.2.5 and the tasks beside it" above |

| Tasks at once | Shown | Where |
| --- | --- | --- |
| 8 | did not hold on 2026-12-23: the machine carried it, the landing did not | Batch 8 below, and "Eight tasks at once" |

Since then the suite takes about 30 s, the implementer may not run the whole gate, and the
runtime runs it after each implementation turn and again at delivery. One task alone on
2026-12-21 (`t-k999kv`): the install and the gate after implementing took about 60 s together.

**A batch holds when** no check fails on a test the change did not touch, no check step is
killed, the checks stay near their time with one task running, and no turn passes the limits of
the procedure. When a batch held, the owner raises the number by one. When it did not, no more
tasks are started, one affected turn is read from start to end, and that cause is fixed before
the next batch; a queue for the runtime's own check steps (key `X-check-queue`) is one possible
answer and is not built.

**In "Batch 1: four tasks, 2026-12-21":**

- At delivery, a reporter's wording that the runtime refused (a key function the commit does not
hold) cost a second clean gate of 98 s on the same commit. The wording is to be checked before
the gate runs, not after.

**In "A task ended completed while its pull request was out of the queue, 2026-12-22":**

**Not run.** The landing has run against a fake forge in the tests and against no real queue.
The first tasks under it are to be watched to the merge, and what the forge writes when it
drops a pull request recorded here. A change of the control room or the documents alone still
skips the gate, and is landed by the queue like an accepted one (835): the factory's own
rule let it through, so nobody merges it by hand.

**In "Failed tasks: cause and fix":**

| Cause | Tasks | Fix | Where it acts | Seen again after the fix |
| --- | --- | --- | --- | --- |
| A healthy pull request waited in a merge queue that other changes kept resetting, and the land stage's two-hour limit ended the task while it still waited. | `t-bnhu43`, `t-drkepp` | Not fixed yet: the landing is to end a wait when nothing moves, not at a time (owed). The causes of the resets are fixed: see "Eight tasks at once" below. The work merged from the queue as pull request 169 and inside pull request 181. | `factory/land/queue.mjs`, `factory/factory.yaml`. | The cause can still appear. |

| Cause | Tasks | Fix | Where it acts | Seen again after the fix |
| --- | --- | --- | --- | --- |
| The request put a folder out of bounds that a test new on main then asked a change in: every new event type needs its words on the task page, under `app/`. The implementer said it was blocked, in a result only the review read, and the checks were red until the attempts ran out. | `t-8p6j2n` | The foreman lifted the ban with `ofs say` and retried; it landed as pull request 245. Requests no longer forbid a folder without naming that exception. An implementer that is truly blocked is to get a question to a person (`X-ask-from-stage`, being built). | The request; the stage `implement`. | Not run again. |

| Cause | Tasks | Fix | Where it acts | Seen again after the fix |
| --- | --- | --- | --- | --- |
| Main moved while a finished change waited to land, and each time it moved the change passed every stage once more. The visits of the stages count those rounds as they count a change that does not converge, so an approved change ran out of visits, stage by stage: ten failures, each with its own retry, and one of `t-tccfh2` an hour later. | `t-qtke6c`, `t-tccfh2` | The foreman retried both; the first landed as pull request 241. A round that only takes in main is to stop counting, and the limit is to ask a person once (`X-limit-asks`, not built yet). Checking less again when main moves takes most such rounds away (`X-land-moved`, being built). | `src/exec/executor.ts`, `factory/land/direct.mjs`. | The cause can still appear. |

| Cause | Tasks | Fix | Where it acts | Seen again after the fix |
| --- | --- | --- | --- | --- |
| The work was on main already. The foreman started a request from a list that was out of date: the same ticket had landed the day before. The implementer found that in seven minutes and changed nothing; the stage that opens the draft pull request then asked the forge four times, was told each time that the branch held no commit, and the task ended as failed with the forge's sentence as its reason. | `t-wj6q46` | Two, at the two earliest points. The foreman looks for an ended task or a commit on main with the same ticket before starting one (a start script that refuses without `--again`). In the runtime (task X-nothing-to-deliver, not landed yet): `ofs run` says when a ticket was completed before, a delivery with nothing to deliver is recorded as that and never retried, and this factory routes it through the review to an end as completed. | The foreman's procedure; the delivery (core, a fact) and this factory's definition (the route). | |

**In "Work that arrives by itself: issues labelled `factory`":**

- **Run for real** once, on 2026-12-21 (above).

**In "The gate `blocked`: a decision given there reaches the review":**

On 2026-12-24 a review of task t-t65xtr (ticket I-326) found one criterion without independent proof
and wrote that a person should run the timing or accept the author's record. The implementer asked at
the gate `blocked`, and the answer was `go-on` with the text "accept the recorded timings as meeting
AC2". The next review asked for the same thing again, because nothing it reads told it of the
decision. That cost another round of implement and review and a message by hand. The request for the
fix was wrong about what the reviewer reads: it wanted the decision in the implementer's summary,
which a reviewer never sees. So the runtime now puts the question and the answer into the prompt of
every later review, from the event log ([review.md](../review.md#the-review-stage)), and
`factory/stages/review.md` says that such an answer settles the question it answers and that one
which contradicts the request is reported as a high finding. The implementer's summary names the
decision too, for the people who read it. It has run in tests only: no review of a task has had such
a section yet.

## `docs/execution.md`

**In "The base a command is given":**

A check, a gate's `x-ofs.openIf` and a command stage are given **`OFS_TASK_BASE`**:
the full commit id the repository the command runs in was prepared at, as the
task's own log holds it (`workspace.prepared`, decision 235;
`src/exec/task-base.ts`). A condition over "what this task changed" is written
against it — `git diff "$OFS_TASK_BASE" HEAD` — and never against a ref of the
worktree such as `origin/HEAD`, which the task's agent can move (E6,
[roadmap.md](../roadmap.md)).

## `docs/plugins.md`

**In "A second example: notifier":**

- **One view**, `example.notifier/waiting`, a page of its own. The host keeps its declaration and does
not take a body. The body it is meant to have, a table of what waits, oldest first, with the
minutes it has waited, is made by a function of the example that its tests hold against the
[contribution contract](../design/contributions.md) and that nothing else calls. Until the host shows
views, `ofs plugin records example.notifier --factory <f>` lists the records, newest first and
without how long. It stops at 50, done ones included, and then says which `--limit` shows them all,
the longest wait among them.

## `docs/quality.md`

**In "The quality gate":**

A person runs it locally. This factory runs it after each implementation turn, and again
after clean installs on what a landing is about to push. Its delivery runs a quick check in between,
`npm run check:delivery` ([delivery.md](../delivery.md#this-factorys-delivery-check)).
CI runs its parts side by side on pull requests and merge groups ([What CI runs](../quality.md#what-ci-runs)). During implementation, use focused tests
and leave `npm run checkpoint` to the factory. See [Verification](../verification.md) for the policy,
measurements and adoption guide. Once dependencies are installed, the gate needs no model,
network or sign-in.

**In "Time is pinned":**

- **The median of ten runs of main** is held against the pin: the present run and the nine newest
finished ones whose report can be read, among the last 30 runs. Asked after each run of the two
series above, this opens no issue; with every figure half as high again it opens one at the
tenth run.

The earlier reports are the artifacts of those runs, fetched at the same time. That took 2.4 to 3.1 s
for each suite from one Mac on 2026-12-24, and the summary of each run on main says what it took there.
Reading them is given up after 45 seconds, because the job has a ceiling of two minutes.

- A permutation of formatting or of a view's state belongs in a component test of `app/`,
not in a browser test: see the performance study in
[Verification](verification-2026-12-20.md#performance-study). The browser keeps focus, layout, the
clipboard, streaming and accessibility.

## `docs/status.md`

**In "v0.2.8: setup steps, models newer than the agent, and a factory fed by its issues":**

- **Decisions in a file per change**, numbered once before a release by
`scripts/number-decisions.mjs`. This release is the first numbered that way: six rows, 442 to
447.

**In "Not done":**

See "Known limits" in the [README](../../README.md), and [`roadmap.md`](../roadmap.md) for everything
known to be missing, weak or unverified, with a proposed order. In short: local execution only; no
network policy, hooks or secret injection for agents (factories that declare them are rejected);
only poll triggers are fired; pull requests on GitHub only; on Windows only the deterministic
tests have run (CI).

## `docs/ui.md`

**In "Adding a page":**

Each page that is built has a document of its own, in [`docs/ui/`](../ui): the page whose folder is
`app/src/pages/<page id>/` is described in `docs/ui/<page id>.md`, and a test (`test/docs.test.ts`)
holds that every such folder has one.

**In "Security model":**

- **Treats all log text as untrusted.** The page writes it as text (React's text nodes); nothing
writes markup from a string (`app/quality/source-rules.ts` checks the source for every HTML sink). A URL in a log is
plain text: nothing is clickable or loaded. Blobs are served by SHA-256 only (64 lowercase hex
characters, inside the factory's blob folder) as `text/plain`, in pages.

**In "Acting from the page":**

**A factory file drafted on the page** has two acts, behind the same checks
([`ui-transition.md`](ui-transition.md), section 11.10). Both take `factory` and `scorer`,
the fields of a new scorer; neither takes a path or the text of a file. The server builds
`scorers/<slug>/scorer.md` from the fields with the function the page previews with
(`scorerFile`, `src/app/act-draft.ts`). `POST /api/act/draft/check` validates a copy of the
factory's folder, made under `$OFS_HOME`, with the file added, removes the copy, and answers with the diagnostics, each
marked as the draft's or as one the factory had before, and whether a file is already at the path.
A person or a delegate may ask it. `POST /api/act/draft/publish` is a person's alone and goes
through `publishDraft` (`src/runtime/draft.ts`): a new branch `ofs/draft-scorer-<slug>` from the
repository's target branch, in a worktree of the runtime's own under `$OFS_HOME`; the factory
validated there with the file; one commit of the one file, without the repository's hooks; the
branch pushed with the function a delivery pushes with, never forced; and a pull request opened
with `gh`. It refuses a file that exists, a branch that exists and a factory that does not
validate. Without a remote the branch is left and the answer says so; a push or a `gh` that fails
is said in the answer beside what was done. It never merges, and the person's working copy, its
branch and its index are not touched. The answer names the branch, the commit, the target branch
and the pull request, and no folder of the machine. **The owner decides** whether this stays: it
is the one act that runs `git push` and `gh` in the server's process and writes refs into the
factory's repository (`docs/decisions/acting-elsewhere.md`, 12 and 17).

**In "The rules, and what holds each":**

| Rule | Written in | Held by |
| --- | --- | --- |
| Listens on loopback only, unless told one address and given access control | [Security model](../ui.md#security-model); [`ui-transition.md`](ui-transition.md), section 10 | `test/ui/server.test.ts` ("binding"); `test/runtime/serve-host.test.ts` ("stays on loopback…", "starts on another address…") |

- **Requests from another site, once there is sign-in.** The acting routes check `Origin` and a
token in a header, which a page of another site cannot read or send. Sign-in brings a cookie,
which a browser sends with requests from any page, and with it the `SameSite` rule that section
10 of the plan names.

## `docs/ui/scorers.md`

**In "Scorers":**

- The head: the title, what the page is, and **New scorer** (off).

**In "The label walk":**

| Control | Where | Why |
| --- | --- | --- |
| **New scorer** | The head | The control room writes no file; the board's page for it is not built |

## `docs/verification.md`

**In "Verification in the OFS factory":**

**Since 2026-12-24 this repository's own factory runs that gate at the landing, and a quick check at
the delivery** ([delivery.md](../delivery.md#this-factorys-delivery-check), which also says what can stand for the
gate at a landing). Where this page speaks of
the full gate at delivery it describes the policy as it was studied, which is still the one for a
factory that does not land on its own check.

**Since decision 389 this repository's own factory also runs the whole gate after each
implementation turn**, on the implementer's installed packages, right after the checkpoint
(`npm run checkpoint && npm run check`). The gate takes about 45 s on the machine measured below.
A failure it finds after review costs another implementation visit, another review and another
delivery gate, and the old logs had 21 failed gates in 65. The rest of this page describes the
checkpoint-only policy as it was studied: its counts of full runs are one lower per implementation
submission than what this factory does now.

**In "Adopting the policy":**

| Owner | Decision in this repository |
| --- | --- |
| CI | Independently check every PR and every merge group, in parts that run side by side ([quality.md](../quality.md#what-ci-runs)); a push to main runs the browser suite only, since the queue passed the same commit. Linux runs coverage, floor tests and the page's check. Windows runs its existing platform steps. npm download caches use both lockfiles. |

Planning has no separate stage here. Reviewers consume the latest results per stage and name.
Earlier delivery results are history. Ship rework goes through the same path again.
The ship decision still controls human acceptance after delivery. A person merges.
No real-model tests were moved into CI or run in this study.

**In "Installation, evidence and interruption":**

There is **no cross-stage pass cache**. The benefit comes from deferring work. A dependency
directory, a task id, a stage name or a commit alone cannot establish validity. An opt-in
future cache would need a trusted record outside the worktree, a complete content snapshot
(including dirty, staged, untracked and relevant ignored inputs), definitions, config, exact
argv, cwd, toolchain, platform, permitted environment dependencies, lockfiles, installed
content and generated outputs. Unknown, secret-dependent, time-dependent or non-hermetic inputs
must force execution. Require expiration, explicit invalidation, output restoration and a
distinct reuse event referencing a successful execution and explaining the match. Show it
separately in the UI, review and PR. Reuse count and savings in this release are zero.

## `examples/plugins/notifier/README.md`

**In "What a notifier still needs from the host":**

And to show and keep the list as it should be:

- **A place for a view's body.** The host takes the declaration of the view and no body, and no page
shows it. `waitingView` in [`src/waits.js`](../../examples/plugins/notifier/src/waits.js) makes the body from the records: what
waits, oldest first, with the minutes it has waited. Only the tests call it.

Two things the host has since are not used here yet: a [setting](../plugins.md#settings)
could name the command to run, and [reading its own records](../plugins.md#reading-its-own-records)
would tell whether a task that completed had waited before. Today such a task gets a `wait.done`
record too.
