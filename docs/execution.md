# Execution

How `src/exec` runs a blueprint, as implemented. The contract is SPEC §5.3 and
[`architecture.md`](architecture.md); this page adds what they leave open. Every
choice the spec does not make is marked **Choice**.

## Pieces

| File | What it does |
| --- | --- |
| `home.ts` | `$OFS_HOME` (default `~/.ofs`), factory id (`<slug>-<8 hex of sha256(abs root)>`), paths |
| `store.ts` | One SQLite database per factory (`node:sqlite`, WAL, busy timeout, migrations) |
| `events.ts`, `rebuild.ts`, `log.ts` | The event log, rebuilding state from it, renderers (`renderTrace` is the deterministic text view of a task's log). See [`events.md`](events.md) |
| `verify.ts` | A task's rows compared with the state its events lead to (`ofs verify`) |
| `executor.ts` | The step machine: `createTask`, `run` |
| `gates.ts` | `answerGate`, the only writer of gate answers |
| `interventions.ts` | `cancelTask`, `retryTask` |
| `workspace.ts` | `WorkspaceProvider` and the plain-folder provider |
| `fake-agent.ts` | A scripted `AgentDriver` for deterministic tests |
| `index.ts` | The module's entry: everything above in one import (the reading API in [`events.md`](events.md)) |

## Tasks and the state store

- A task is one run of the blueprint for one request. Statuses: `queued`,
  `running`, `waiting_gate`, `completed`, `failed`, `cancelled`.
- Task ids look like `t-k3m9qa`, gate ids like `g-x7cw2p`: six characters from
  an alphabet without look-alikes (no `0 o 1 l i`). They are random, checked for
  uniqueness in the factory's store, and short enough to type in `ofs answer`.
- `Store.open(factory)` opens `$OFS_HOME/factories/<id>/state.db`. There is no
  way to open a store by path. The database records its factory id; opening it
  for another factory fails. Two factories never share a file, so an id from one
  cannot be read or answered through the other's store.
- The log (`events` table) is the source of truth. `tasks`, `visits`,
  `stage_outputs` and `gates` are caches, updated from each event in the same
  transaction. `turns` holds the full transcript (prompt and reply per turn) for
  replay. `sessions` implements `SessionTable`. `leases` guards runners.

## The state kept twice, and `ofs verify`

A task's state is kept twice: as events, and as the rows the executor reads when
it continues the task. `projectEvent` (`projection.ts`) writes the rows from each
event inside the same transaction, and `rebuildTaskState` (`rebuild.ts`) builds
the same state from the events alone. Nothing but `Store.append` writes the rows
— but anything that runs as the user's OS account can write the database file, and
then a row says something no event does. The executor does not notice: a task
leaves a gate when the `gates` row says `answered`, with no `gate.answered` event
required ([`roadmap.md`](roadmap.md), E5).

`ofs verify <task>` ([`cli.md`](cli.md)) is what notices. It opens the store
read-only, rebuilds the task from its events, and compares the two, field by
field:

| Rows | Compared with the log's |
| --- | --- |
| `tasks.request`, `entry_stage` | `task.created` |
| `tasks.status` | the status of the last `step.committed` (and `task.cancelled`, `task.retried`) |
| `tasks.position` | the position of the last `step.committed` |
| `tasks.failure_reason`, `result` | `task.failed`, `task.completed` |
| `visits.count` | the last `visit.counted` per stage |
| `stage_outputs` | the last `output.accepted` per stage |
| `gates` (which gates, their stage, name and mode) | `gate.opened` |
| `gates` (status, choice, text, who answered, through which channel) | `gate.answered` |

Each difference names what the row holds, what the log leads to, and the sequence
number and type of the event that decides it. A text or a JSON value is reported
as `differs` with both lengths and digests, never its content.

It also checks the log's own numbering. The `events` table has triggers that
refuse an update and a delete, so a sequence number missing between a task's
first and last event means a row was removed by something that bypassed them.
What that check can show is bounded, and the report says so: the numbering
(`seq`) is per factory, not per task, so a gap found inside one task's range may
be a row of another task of the same factory; and a row deleted after the task's
last event leaves no gap to find.

`ofs verify` reports only. It repairs nothing, and it does not change how the
executor continues a task.

## The step machine

The executor keeps a durable **position**: a stack of scope runs (root first)
and a **phase**. Each step reads the committed position, does at most one
thing that takes time (an agent turn, a command, reading `HEAD`), then appends
the step's events plus a `step.committed` checkpoint (status and new position)
in one transaction. Nothing is awaited inside a transaction.

A step that asks an agent for a turn first appends one event on its own,
`turn.started`, so that a turn of twenty minutes is visible while it runs
([`events.md`](events.md)). It is the only event written before its step ends,
and it changes nothing: a turn that was started and never completed is asked
again on resume, exactly as before.

A turn runs for as long as the agent keeps working. Each turn carries its limits
to the driver: a stage turn those of its stage (`x-ofs.turn`, with
`stallSeconds` and `maxSeconds`), every other turn — an edge choice, a gate
decision, a judge, an improvement proposal — the factory's
(`x-ofs.defaults.turn`). A stage's value wins over the factory default, key by
key, and that over the built-in default (stall 1800 s, no maximum). What the
limits mean is in [`harness.md`](harness.md); what happens after a cut is
under [Crashes, leases and errors](#crashes-leases-and-errors).

| Phase | What the step does |
| --- | --- |
| `edges` | Choose the next stage from the scope's `start` or a stage's `to` |
| `enter` | Count the visit, check `maxVisits`, start a leaf or open a nested scope |
| `turn` | One stage turn; parse, validate, then go to checks or completion |
| `checks` | Run one check command |
| `gates` | Evaluate one gate |
| `wait` | Wait for a gate answer (no step until it is answered) |
| `done` | Finished (completed) |

**Choice:** a failed task keeps the position of the step that failed (with the
feedback the agent would have got next), so `retryTask` can continue from it.

### Scopes and workers

- The root scope is driven by its worker (the foreman). `start` picks the first
  stage.
- A leaf stage whose worker is the scope's worker runs **inline**; otherwise it
  is a **child run** with its own run id (`<task>/<stage>@<visit>`). A nested
  scope is entered through its own `start`; when it reaches `end`, the wrapper
  stage completes and the parent evaluates the wrapper's gates, then its `to`.
  `end` in the root scope completes the task. A wrapper stage runs no turn and
  no check of its own, which is why `x-ofs.checks` on it is refused at
  validation (see the `checks` step below).
- **Choice:** a nested scope driven by a different worker is a child run too:
  its stages and edge decisions carry the wrapper's child run id.
- Conversation key: `<task>:<worker>` (one conversation per task and worker).
  `x-ofs.session: fresh` makes it `<task>:<worker>:<stage>@<visit>`. Edge and
  gate decisions use the scope worker's `<task>:<worker>` key.
- **Choice:** a child run is only isolated by its context: it shares the
  `<task>:<worker>` conversation with other stages of the same worker in the
  task (decision 8). Use `session: fresh` to isolate a stage per visit.

### Edges

- A single edge is followed by code with no model call. **Choice:** this also
  holds for a list with one conditional edge (there is nothing to choose).
- A list of two or more: the scope worker gets an `edge` turn listing the edges
  numbered from 1 with their `when` text. Only a whole number in range is
  accepted. Otherwise the worker is asked again in the same conversation.
- **Choice:** the bound on re-asks is the `maxAttempts` of the stage the edges
  leave (for `start`, the factory default). After `maxAttempts` re-asks the task
  fails.
- An edge is a **kickback** when a human answered a gate of the stage it leaves
  in this visit, and its target was visited before. It is marked on the
  `edge.chosen` event.

### A leaf stage

After the stage turn, in this order:

1. Parse the last `ofs-result` block. Missing, not JSON, or the wrong shape:
   rejected.
2. `needs_gate`: only a gate declared on this stage is accepted, and **Choice:**
   each gate at most once per visit. A gate asked for mid-work opens at once
   and does **not** use up an attempt. After the answer the same conversation
   continues the stage (turn `meta.gate` names the gate, the attempt number
   stays). **Choice:** a gate answered mid-work is not evaluated again at
   completion in that visit.
3. Validate `outputs` against `x-ofs.outputSchema` (Ajv, all errors). Invalid:
   rejected with the errors. **Choice:** formats (`format: uri`, ...) are not
   checked.
4. Run each `x-ofs.checks` command in the task workspace (`sh` via
   `spawn(shell)`, async, own process group, killed at `timeoutSeconds`,
   default 600, with the cleaned environment of [`config.md`](config.md)). Only
   the exit code counts; the agent's claims count for nothing. A non-zero exit
   is a rejection; the output tail goes back to the stage. Each check is its own
   committed step. Only a **leaf** stage runs checks: a stage that holds nested
   stages ends with its gates, so `x-ofs.checks` on one is refused at
   `ofs validate` (`x-ofs/checks-on-scope-stage`) rather than skipped in
   silence.

A rejection sends the reason (and check output) to the same conversation and
asks again. The follow-up message is stored by digest (a blob when long), so
check output never sits inline in a logged position. `x-ofs.maxAttempts` (default 3, factory default
`x-ofs.defaults.maxAttempts`) is the number of **re-asks** per visit: a stage
gets at most `maxAttempts + 1` turns per visit. Then the task fails with the
stage, the count, the limit in its own words and the last reason: *stage
implement gave up after 3 attempts (x-ofs.maxAttempts 2 counts re-asks, so 3
attempts at most): …*. The count and the limit are different numbers on
purpose, so the message says both rather than reading as if the stage had run
one attempt more than it was allowed.

When the checks pass, the outputs are accepted (`output.accepted`), the stage
ends, and its gates are evaluated.

Before `stage.ended`, unless the factory sets `x-ofs.defaults.commit: off`, the
executor asks the workspace provider to commit the stage's work
(`WorkspaceProvider.commit`, optional; the plain-folder provider has none). The
git worktree provider runs `git add -A` and commits in each worktree of the task
that has changes, with the message `ofs: <stage> (task <id>)`, hooks off and no
signing, as the checkout's git identity or, when it has none, as
`ofs-runtime <ofs-runtime@localhost>` for that commit only. Each commit is a
`workspace.committed` event; `stage.ended.headCommit` is then the new commit. A
worktree without changes gets no commit (an agent that committed its own work
leaves nothing to commit). **Choice:** the commit is made before the step is
stored; after a crash in between, the stage's checks run again and find nothing
left to commit, so the commit exists without its event.

**Proof** ([`proof.md`](proof.md)). A stage with `x-ofs.evidence: collect` is refused at
`enter` (the task fails) unless the latest `proof.plan.recorded` has a `proof.plan.approved`.
After its commit, in the same step, the runtime proves every criterion of the approved plan in
clean checkouts and appends one `proof.evidence.collected` per criterion after
`output.accepted` and `workspace.committed`, before `stage.ended`; a failed criterion is a rejection like a failed check. A plan stage's plan is
validated after the output schema and recorded (`proof.plan.recorded`) with `output.accepted`.

### Gates

In declaration order, after the stage's work passed its checks:

| Gate | Decided by |
| --- | --- |
| no `when` (or an empty one) | opens |
| `x-ofs.openIf: { run }` | the command: exit 0 opens. No model call. **Choice:** takes precedence over `when`; a timeout counts as not open |
| `when` | the scope worker, in a `gate` turn answering `{ "open": true \| false }` (re-asked like edges, bounded by the stage's `maxAttempts`) |

An open gate is a row (and a `gate.opened` event with the prompt, the expected
outputs, the allowed answers and what the worker presented: the stage outputs,
or the question). The task becomes `waiting_gate`; `run` returns. Calling `run`
again while the gate is open does nothing and writes nothing.

`answerGate(store, gateId, { choice?, text?, channel? }, answeredBy)` checks the
gate is open and its task is not closed; with `x-ofs.answers` the choice must be
one of them; without, a choice or text is required. It appends `gate.answered`
in a transaction that also flips the gate row only if it is still open, so a
second answer is rejected. A refused answer is logged as
`gate.answer_rejected` with the human's words and the reason, then the error is
thrown. **Choice:** the task stays `waiting_gate` until the
next `run` picks the answer up.

Gate answers join the context of the scope run, keyed by stage and gate; edges
and later stages see the latest answer of each gate.

### Visits

`visit.counted` increments a counter per (task, stage) when a stage is entered.
Entering beyond `x-ofs.maxVisits` (default 5, factory default
`x-ofs.defaults.maxVisits`) fails the task. Counters are per task, across scope
runs, so they bound review loops even when a nested scope is entered again.

### Context of a stage turn

The prompt holds the task request, the stage description, its `inputs`, the
outputs of earlier stages and the gate answers, the stage prompt, its `outputs`,
and the result protocol (with the output schema and the gates it may ask for).
It never holds the worker's system prompt: the driver adds that.

**Choice:** "earlier stages" are those of every scope run on the stack, outer
first, latest visit each; a nested scope's stages see the plan made in the
parent. A new run of a nested scope starts with no outputs of its own.

`replayContext` is the transcript of earlier completed turns of the same
conversation key, for a driver that cannot resume. It is absent for a new key.

The result of a nested scope (and of the task) is
`{ stages: { <stage>: <latest outputs> }, endedAt: <stage that took end> }`.

## Crashes, leases and errors

- Every step is committed before the next starts. `run` on a task left
  `running` by a dead process continues from the last checkpoint; a turn that
  was in flight is issued again (its transcript row and events are only written
  with the step).
- One runner per task: `run` takes a lease (owner, expiry) and renews it on a
  heartbeat (TTL / 3) and on every commit. A commit checks ownership in its
  transaction and aborts if the lease was lost. A lease past its expiry is taken
  over; the takeover is logged (`runner.started` with `takeover`). A second
  live runner gets `TaskBusyError`.
- **Choice:** an error thrown by the driver (or the workspace provider) is
  logged as an `error` event, the position is left unchanged, the task stays
  `running`, the lease is released, and the error is rethrown. Calling `run`
  again retries the step. Configuration errors (bad `x-ofs`, unknown worker,
  invalid schema) fail the task instead.
- A **cut turn** is one of those errors. The runtime never cuts a turn for being
  long: it cuts one whose agent has sent nothing for `x-ofs.turn.stallSeconds`
  (default 1800), or, when a factory sets one, one that reaches the hard limit
  `x-ofs.turn.maxSeconds` on wall time ([harness.md](harness.md) for the
  settings and the cascade). After a cut the driver cancels the session, waits
  the grace period, kills the agent process if it has to, and the step is asked
  again on the next `run`, with the position unchanged.
- **Choice:** nothing bounded how often that could happen — the position does
  not move, so the same turn was asked again for as long as something kept
  calling `run` (six working turns of one dogfood run were cut and asked again).
  After **3 cut turns in a row in one stage visit**, with no turn completed in
  it between them, the task fails instead, with a reason that names the stage,
  the count, the limit and 3: *stage implement had 3 turns cut in a row in visit
  2 with none completed between them (3 is the limit); each was cut by
  x-ofs.turn.stallSeconds 1800 s, the agent showing no activity*. A cut turn
  that belongs to no stage (an edge choice, a gate decision) is not bounded this
  way; `maxAttempts` does not count cuts, because no turn returned.
- `SimulatedCrash` (thrown by the fake agent or a test's `onStep` hook) makes
  `run` exit as a killed process would: nothing is written and the lease is
  kept.

## Options for measurement

- `ExecutorOptions.stopAfterStage`: the task completes as soon as that stage is done (after
  its checks and gates, before its edges), with `{ stages: { <stage>: <outputs> }, endedAt: <stage> }`
  as its result. Benchmarks that target one stage use it with `createTask(request, { entryStage })`.
- `Store.open(factory, { area: 'bench' })`: a separate database, blobs and workspaces under
  `factories/<id>/bench/`, so benchmark trials never show in the factory's task list or gate
  inbox. See [`measure.md`](measure.md).

## Interventions

- `cancelTask(store, task, { by, channel, reason })`: any unfinished task. A
  runner working on it drops its current step at commit and stops.
- `retryTask(store, task, { by, channel, note })`: a failed task only. It
  continues from the failed step: attempts start again at 1, so a stage gets
  `maxAttempts + 1` more turns (the first carries the feedback it would have got
  next), and a stage that hit its visit limit may be
  entered once more. Status goes back to `queued`.
- `task.override` is a reserved event type; no function writes it yet.

## Workspaces

`WorkspaceProvider.prepare({ paths, repositories, taskId, request, recorded? })` returns
`{ cwd, git, baseCommit, repos? }` and must be idempotent (it is called on every `run`).
The plain-folder provider uses `$OFS_HOME/factories/<id>/workspaces/<task>`,
`git: false`, `baseCommit: null`. When `git` is true the executor records
`git rev-parse HEAD` at each stage start and end; otherwise `null`. The optional
`commit({ ...request, message })` commits the task's uncommitted work and returns
`[{ repository, dir, commit, paths, pathCount }]` (see above).

The base commits are kept in the task's log, not in a file (decisions 235 to
237). The executor calls `prepare` through `prepareWorkspace`
(`src/exec/workspace-record.ts`):

- The first time, before any agent turn, it logs what the provider reports in one
  `workspace.prepared` event: the base of a workspace that is one git work tree, and
  each git worktree (`repos`: repository, folder, branch, base).
- On every later run it hands the logged worktrees to the provider as `recorded`, and
  the provider's answer must agree with them (same base and folder for each
  repository, no repository the log does not hold). The `baseCommit` the executor
  then uses, and logs in `stage.started`, is the logged one.
- A task whose log has a `stage.started` or an agent turn but no
  `workspace.prepared` was started by an older version. Its base is the one its
  first `stage.started` logged, and the record is written with
  `from: stage.started`. Such a task with several repositories, or with an agent
  turn and no `stage.started`, has no logged base and is refused unless its
  workspace is a plain folder: cancel it and run the request again.

The git worktree provider keeps a manifest, `.ofs-workspace.json`, in the task's
workspace folder, one level above the agent's worktree. It records each worktree's
repository, folder, branch, base and the user's checkout, and `prepare`, `commit`,
`ofs clean` and the task listings read it to find the worktrees. The agent can write
it, so it is not trusted for the base: proof collection, the review diff and the risk
tier take repository, folder and base from the log, and the manifest must agree.
A manifest that is missing, unreadable, or disagrees with the log about a worktree's
base or folder is an error that names the task folder: an evidence stage fails the
task with it, a review stage stops the run with it (the task is not failed, so the
next `run` stops the same way until the file is restored or the task cancelled), and
a later `run` refuses to prepare the workspace. The runtime does not repair the
file. A logged worktree that is gone or has no HEAD is an error for the review diff.
`commit` uses the worktrees `prepare` returned in the same process, and the manifest
only when `prepare` was not called.

## Fake agent

`new FakeAgent(script, { sessions?, crashOnCalls? })`. A script maps a
`TurnRequest` to a reply (`result` rendered as the `ofs-result` block, or `raw`
text, `files` to write or delete in the workspace, `toolCalls`, `usage`,
`crash`, `delayMs`). `scriptTable(rules)` matches on kind, stage, gate, visit,
attempt, worker and scope start; `reply.done / needsGate / edge / gate / raw`
build replies. Replies should depend on the request only, never on call order,
so a re-issued turn gets the same reply.

## Notes

- `node:sqlite` on Node 24.18 prints no experimental warning; nothing is
  suppressed.
- Check and `openIf` commands get a cleaned environment, never the runtime's
  own: a fixed list of what a shell and the common tools need, the names the
  machine config passes through (`commands.env.pass`), and on top of those
  `ExecutorOptions.env`, `OFS_TASK_ID`, `OFS_STAGE` and the agent-session marker
  when the runtime carries one, which win. The list and the reason for each
  group are in `src/exec/command-env.ts`; what a command sees and why is in
  [`config.md`](config.md). The environment is never logged. Proof commands keep
  their own rule ([`proof.md`](proof.md)) and are not built from this one.
