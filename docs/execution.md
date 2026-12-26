# Execution

How `src/exec` runs a blueprint, as implemented. The contract is SPEC §5.3 and
[`architecture.md`](architecture.md); this page adds what they leave open. Every
choice the spec does not make is marked **Choice**.

## Pieces

| File | What it does |
| --- | --- |
| `home.ts` | `$OFS_HOME` (default `~/.ofs`), factory id (`<slug>-<8 hex of sha256(abs root)>`), paths |
| `store.ts` | One SQLite database per factory (`node:sqlite`, WAL, busy timeout, migrations) |
| `events.ts` (with `event-payloads.ts` and the payloads by area in `events/`), `rebuild.ts`, `log.ts` | The event log, rebuilding state from it, renderers (`renderTrace` is the deterministic text view of a task's log). See [`events.md`](events.md) |
| `verify.ts` | A task's rows compared with the state its events lead to (`ofs verify`) |
| `executor.ts` | The step machine: `createTask`, `run` |
| `gates.ts` | `answerGate`, the only writer of gate answers |
| `interventions.ts` | `cancelTask`, `retryTask` |
| `gate-check.ts` | A task leaves a gate only when its log holds the answer (decision 254) |
| `factory-digest.ts`, `factory-accept.ts` | The digest of the factory a task runs under, the copy kept of it, and `ofs accept` (decision 256, D-own-files-1) |
| `factory-copy.ts`, `factory-folder.ts` | The factory of a task read back from its copy, and the files of the factory's folder that its commands run ([below](#which-files-a-command-runs)) |
| `hold-types.ts`, `hold-log.ts` | The events that hold a task until a person acts, and their lines in the text log |
| `commands.ts`, `shells.ts`, `command-stage.ts` | Running a command: checks and `openIf` through this machine's shell, a command stage through the shell its factory names |
| `retry.ts` | When the next run of a command stage is due and which limit ends the waiting (`x-ofs.run.retry`) |
| `finally-steps.ts`, `finally-run.ts` | The steps of `x-ofs.finally` and `x-ofs.setup`: reading them, their environment, running the ones an end still owes, and the setup steps a task still owes before its first stage |
| `edge-when.ts` | `x-ofs.when` on an edge, as the runtime reads it |
| `edge-output.ts` | Edges the runtime follows from a stage's outputs or from a gate's answer, and whether the task's work is the same as when a stage was last left with the same value ([below](#when-the-work-has-not-changed)) |
| `edge-gate.ts` | The gate answers such an edge reads, taken from the log alone (decision 254), and the texts of the answers that led the task to a stage, for its worker's prompt |
| `edge-log.ts` | How an edge was chosen, and what let a stage be entered, in one phrase each, for the text log |
| `visit-entry.ts` | Whether a stage may be entered once more, from the log: `maxVisits`, the rounds the target caused, and the one more round an `again` or a retry allows |
| `target-round.ts` | The rounds only the moved target caused: which entries the limit does not count, and `x-ofs.maxTargetRounds` |
| `visit-limit.ts`, `visit-limit-types.ts` | `x-ofs.atVisitLimit`: the gate the runtime opens at a stage's visit limit, what it shows, what each answer does, the round one `again` or a retry allows, and which stages are in the loop it covers |
| `run-to.ts`, `run-to-ahead.ts`, `run-to-stop.ts`, `run-to-types.ts` | How far an answer lets a task run: the target as the log says it, whether it is still ahead of the gate, and where the executor stops and which gates it answers ([below](#running-to-a-checkpoint)) |
| `workspace.ts` | `WorkspaceProvider` and the plain-folder provider |
| `scratch.ts` | The task's scratch folder: where it is, making it, the variables that name it and the note in a stage's prompt ([below](#the-scratch-folder-of-a-task)) |
| `fake-agent.ts` | A scripted `AgentDriver` for deterministic tests |
| `index.ts` | The module's entry: everything above in one import (the reading API in [`events.md`](events.md)) |

## Tasks and the state store

- A task is one run of the blueprint for one request. Statuses: `queued`,
  `running`, `waiting_gate`, `waiting_retry` (a command stage asked to be run
  again later, see [Running a command again later](#running-a-command-again-later),
  or its agent is [at its usage limit](#an-agent-at-its-usage-limit)),
  `completed`, `failed`, `cancelled`.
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
  `live_turns` holds the turn each runner is running right now, which only the
  times report, the page of a running visit and the messages of a task's page read ([events.md](events.md#the-turn-a-runner-is-running-now));
  nothing of a task's state is built from it, and it is created outside the
  migrations, so it leaves the schema version — and what a read-only open
  accepts — where it was.

## The state kept twice, and `ofs verify`

A task's state is kept twice: as events, and as the rows the executor reads when
it continues the task. `projectEvent` (`projection.ts`) writes the rows from each
event inside the same transaction, and `rebuildTaskState` (`rebuild.ts`) builds
the same state from the events alone. Nothing but `Store.append` writes the rows
— but anything that runs as the user's OS account can write the database file, and
then a row says something no event does. Most rows are read as they are. The
one that lets a task leave a gate is checked: see
[A gate's answer comes from the log](#a-gates-answer-comes-from-the-log).

`ofs verify <task>` ([`cli.md`](cli.md)) is what notices. It opens the store
read-only, rebuilds the task from its events, and compares the two, field by
field:

| Rows | Compared with the log's |
| --- | --- |
| `tasks.request`, `entry_stage`, `ticket`, `started_by` (the `trigger`), `factory_source` | `task.created` |
| `tasks.name`, `stand_in` (the name was derived from the request) | `task.created`, or the last `task.renamed` |
| `tasks.status` | the status of the last `step.committed` (and `task.cancelled`, `task.retried`, `task.reopened`) |
| `tasks.position` | the position of the last `step.committed` |
| `tasks.failure_reason`, `result` | `task.failed`, `task.completed` |
| `tasks.retry_due_at` | the last `command.retry_scheduled`, cleared by a `command.started`, a `task.retried`, a `task.reopened` and every end |
| `tasks.resolved` | the last `task.resolved`, cleared by a `task.retried` or a `task.reopened` after it (a person finished the task by hand, or the runtime found its work in its target branch; [`cli.md`](cli.md#resolved-by-the-runtime), decision 335) |
| `visits.count` | the last `visit.counted` per stage |
| `stage_outputs` | the last `output.accepted` per stage |
| `paused_tasks` | the last `task.paused`, cleared by a `task.resumed` and every end |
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

`ofs verify` reports only and repairs nothing. The executor runs the same
comparison for one gate before it lets a task leave it (next section).

### A gate's answer comes from the log

A task waiting at a gate continues when the gate's row says `answered`, and only
when the log agrees (decision 254, roadmap E5). Before it continues, the
executor compares the task's rows with its log the way `ofs verify` does
(`verifyGateAnswer` in `verify.ts`) and looks at two kinds of difference:

- the gate's own: its row says answered, or holds an answer, and the log holds no
  `gate.answered` event for this opening of the gate; or the row's answer (status,
  choice, text, who, channel) is not the event's; or the row's stage, name or mode
  is not its `gate.opened` event's;
- the log does not rebuild at all.

If there is any, the task does not continue. In the same step the executor
appends `gate.reopened` ([`events.md`](events.md)): the gate's row is open again
and its answer is cleared, the position stays where it was, and the status stays
`waiting_gate`. The event keeps what differed (`found`: `ofs verify`'s sentences,
as they were before the row was cleared; `ofs log <task>` shows them). Its
`reason` names the gate and the two commands a person runs: `ofs verify <task>` to
check the task's other rows against its log (the gate's own row agrees again once
it is cleared), then `ofs answer <gate>` to answer the gate again through the
human channel. Until that answer, `ofs show`,
`ofs tasks`, the summary after `ofs run`/`ofs resume` and the control room's
`/api/tasks` (field `holds`) say the task is held and why. Nothing has to be
edited in the state store to recover.

A legitimate answer is not kept when the row disagrees with it: the gate is asked
again, and the earlier answer stays in the log, where `ofs log` shows it.

If the log itself does not rebuild, every answer is followed by another reopening:
such a task can only be cancelled (`ofs cancel`), and `ofs verify` says what is
wrong with its log.

What this does not stop:

- a process that runs as the user's OS account can append a `gate.answered` event
  to the log itself (the append-only triggers refuse an update or a delete, not an
  insert). The rows and the log then agree, and the task continues. The log
  records `by`, `channel` and `interactive` as the writer gave them;
- a task row whose position or status is written past the gate: the executor reads
  the position from the row and never comes to the gate. `ofs verify` reports it
  (`task-position`, `task-status`); nothing stops it.

See [`cli.md`](cli.md#who-can-answer-a-gate).

## The factory a task runs under

A task runs to its end on the factory files it started with, so a factory can be edited or
updated while tasks run: an edit reaches the tasks started after it (D-own-files-1).

- **The copy.** `task.created` holds `factoryDigest`, the SHA-256 of the resolved factory in a
  canonical form. The text the digest is taken of is kept as `blobs/<digest>` in the factory's
  state each time the runtime builds the factory and each time a person accepts it: one file for
  each version of the files, shared by all its tasks, and part of the record as the other blobs are.
- **Every run is built from it** (`Runtime.useFor` in `src/runtime/runtime.ts`): prompts, graph,
  commands, permissions and the steps of `x-ofs.finally`, after a gate, a crash, a restart or a
  wait of days. No file of the factory is read for it, so files that are half-way through an edit,
  or that do not validate, stop no open task; they stop new ones.
- **The machine config is not in it** and applies as it is: roles, models and adapters at the next
  turn ([`config.md`](config.md#when-the-config-is-read)).
- **`ofs accept`** moves an unfinished task to the present files on purpose, for a person or a
  delegate they declared for this factory ([`cli.md`](cli.md)). The files are read and validated,
  a copy is kept, and `factory.accepted` records the new digest, who and the channel. The digest a
  task runs under is the last of `task.created`, `factory.digest_recorded` (old logs only) and
  `factory.accepted`.
- **`ofs show` and the task's page** say when an unfinished task runs on older files than the ones
  in the folder. They say nothing while the present files do not validate, nor for a task whose
  factory was read from a branch: it stays on its commit, which they name.

**A copy that cannot be read stops its task, and no other.** The copy holds the number of its
format (`format`, now 1; a copy without one counts as 1, and its task goes on under the digest it
recorded). A version of ofs that does not know the
format does not guess: the task stops with a message to run it with the version that started it, or
to move it with `ofs accept`. An unfinished task with no copy, or none recorded, stops with a
message to cancel it and run the request again. `ofs run`, `ofs resume` and `ofs answer` print the
message and exit 1; `ofs start` prints it, goes on with other tasks and looks again after its retry
delay; the task's log has it once, as an `error`; `ofs show` prints it. A finished task that still
owes steps and has no such copy is named once by each `ofs start`, and nothing is written to its log.

A process keeps one build for each copy its tasks run on, and closes it when no run uses it any
more. When this machine cannot run the files of one copy (a role it does not map), `ofs start` sets
aside the tasks on that copy alone.

### Which files a command runs

A command is a check, an `openIf`, a command stage, or a step of `x-ofs.setup` or `x-ofs.finally`.
Its text is in the copy. What it runs depends on how it names the file:

| The command names | It runs |
| --- | --- |
| a relative path (`node tools/check.mjs`) | the file in the folder the command runs in: the task's own worktree or workspace. It is the task's version, with the task's changes |
| the factory's folder by its absolute path (`sh /srv/web-factory/scripts/check.sh`) | the script **as it was when the task started**. The whole folder is kept with the copy, so files beside the script are kept too |
| any other absolute path, or a program on the `PATH` | the file as it is now |

A folder is kept only when a command, its `cwd` or its `env` names it, by the path it is registered
under or by its real path. Its files are then part of the digest: an edited script is a change of
the factory. They are written to `factory-files/` in the factory's state, and the task's commands
name that folder instead. For a factory read from a branch they are the files of the commit.

- `.git` is left out. A `node_modules` folder and a linked folder stay links to where they are, so
  what is behind them is not kept.
- A folder of more than 2000 files or 20 MB is refused when a task is started, and not by
  `ofs validate`, with the advice to keep the factory and its
  scripts in a folder of their own.
- A script that leaves the folder (`../`) finds nothing there.
- **A command that writes to the factory's folder writes to the kept one**, by an absolute path too,
  and not to the folder a person sees. The tasks of the same copy share it, and a kept file that was
  changed or lost makes the next build or `ofs cancel` write the whole folder again, without what
  commands added. So a command writes to its worktree or to a folder outside the factory's.
- **Every file is kept, also one git ignores**, such as a `.env` with secrets. The kept files and
  their blobs are readable by the user alone, and they stay when the original is deleted: keep
  secrets outside the folder.
- Not kept: hook scripts, skills and programs of MCP servers. A worker uses them as they are now. A
  prompt that names the folder names the folder as it is now.

### Where the files come from

A registered factory is read from its **working tree** or from a **branch**
([`config.md`](config.md#where-a-factory-is-read-from), decisions 414 to 417).
`task.created` records which in `factorySource`: the source (`worktree` or `branch`), the
commit, and

- for a branch: the branch named, and `fetchFailed` when the fetch of a remote-tracking branch
  failed and the commit already there was used (it names the remote and git's exit code, not
  git's output);
- for the working tree: the branch checked out (`checkedOut`, absent on a detached HEAD), its
  `upstream` and how many commits it is `behind` that upstream as last fetched (absent without
  one), and whether the factory's folder had uncommitted changes (`dirty`, untracked files
  included). A folder outside git records only the source; a repository with no commit yet
  records no commit and no upstream, and the rest as above.

`ofs show` says it in one line (`factory read from:`), and `--json`, the MCP task record and the
control room's `/api/task/<id>` carry it as `factorySource`. A task created before this was
recorded has none: it reads as "not recorded", `ofs verify` finds nothing to say about it, and it
runs on the working tree.

A later commit on the branch, or a change of the setting (another branch, or back to the working
tree), affects new tasks only. `ofs accept` reads the task's **own source** again: the registered
folder for a working-tree task, the recorded commit for a branch task. The digest of a commit
changes only when something outside its files does: the harness the machine chose, or a shared
component a source resolves to another version.

What the digest covers: the factory as `validateFactory` resolves it from its
files, before this machine's roles are applied — the effective graph after
`extends` and imports (scopes, stages, edges, gates, prompts with their files
read, the text of a review's rules file, `x-ofs` settings of the factory, of every stage, gate and edge, among them
checks, `openIf`, answers, turn limits, the review and proof settings and the
factory's `x-ofs.permissions`), every effective worker (prompt, harness, hooks,
MCP servers, secrets' names, `x-*` fields), the repositories and code forges, the
resolved shared components by reference and version, the scorer files
(frontmatter and rubric) and `scorerDefaults`. The canonical form is JSON with the keys of every object
sorted and arrays in order, so the same files give the same digest wherever the
factory folder is, and a YAML file whose keys are written in another order gives
the same digest.

What it does not cover:

- the machine config (`$OFS_HOME/config.yaml`): adapters, the role mappings
  (`x-role` is digested, the adapter and model a machine maps it to are not), the
  permission rules of the machine, `commands.env.pass`, limits. They are the
  machine owner's. One exception: a worker that names only a `model` gets its
  adapter type from the harness the machine chose while the factory is resolved,
  so changing that choice (`defaultHarness`, `OFS_HARNESSES`, or setting up an agent that
  comes earlier in the order) changes the digest of such a factory, and reaches its open tasks
  with `ofs accept`;
- files a factory only names by path, but for the ones [kept for its
  commands](#which-files-a-command-runs): hook scripts, skills (`SKILL.md`), anything in the task's
  repositories;
- benchmarks, automations, runners and webhooks, which no step of a task reads;
- the runtime's own code and its built-in prompts.

What this does not stop: a process that runs as the user's OS account can append a
`factory.accepted` event to the log itself, or edit the copy and the log together. A copy whose
content is not what its digest says is not used, but the state is not locked.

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
decision, a judge — the factory's
(`x-ofs.defaults.turn`). A stage's value wins over the factory default, key by
key, and that over the built-in default (stall 1800 s, no maximum). What the
limits mean is in [`harness.md`](harness.md); what happens after a cut is
under [Crashes, leases and errors](#crashes-leases-and-errors).

| Phase | What the step does |
| --- | --- |
| `edges` | Choose the next stage from the scope's `start` or a stage's `to` |
| `enter` | Count the visit, check `maxVisits`, start a leaf or open a nested scope |
| `turn` | One stage turn; parse, validate, then go to checks or completion |
| `command` | Run the command of a command stage (`x-ofs.run`), or wait for the time its next run is due |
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
  in this visit and the edge sends the work back to be done again: its target
  is a stage the task entered no later than the stage it leaves (that stage
  itself included), or the answer is one the gate declares as a rework
  (`x-ofs.rework`, below). A stage the task has been in is not back for that
  alone: one it first entered after the stage the edge leaves is the next step
  taken once more, such as a landing that failed, returned the task to the gate
  and is tried again, and that is no kickback (1003). It is
  marked on the `edge.chosen` event. A delegate's answer counts as a human's
  here (334): it is the same decision, made on the person's standing word.
- An `edge` turn only picks an edge: it may read and search the workspace and
  nothing else, and a change it makes anyway is undone and the edge is asked
  again (next section).

### Turns that may not change files

An `edge` turn, a `gate` turn (the scope worker deciding a conditional gate), a
`judge` turn, every turn of a review stage (`x-ofs.review`,
[review.md](review.md)), every turn of a delivering stage (`x-ofs.deliver`,
[delivery.md](delivery.md)) and every turn of a stage a factory declares
**read-only** (`x-ofs.readOnly: true`) may not change the task's files. A
delivering stage's turn writes the pull request's description and nothing else, so
what is delivered is the commit the review saw (305). Two things hold them to it;
a judge turn only the first, because it runs outside the executor's turns, in a
folder of its own (285), empty or with a
[copy of the code](measure.md#the-copy-of-the-code). So does the turn that writes a task's title,
in an empty folder; it may not even read ([cli.md](cli.md#a-title-written-by-a-model)).

A stage that proposes a task's criteria (`x-ofs.proposeCriteria`,
[review.md](review.md#criteria-the-factory-proposes)), one that proposes an improvement
(`x-ofs.proposeChange`, [improve.md](improve.md#the-stage-that-proposes)) and one that checks a merged
change (`x-ofs.checkMerged`, [review.md](review.md#an-agent-that-checks-after-the-merge)) are held to
the rules of a read-only stage.

**`x-ofs.readOnly`** is the general form of this for a stage that works for an
agent: a stage that plans, reads or judges and whose change belongs to the stage
that follows it (decision 364). It is a boolean on a leaf stage an
agent works, and nothing else of the stage changes: its outputs, its schema, its
checks, its gates and its session are what the factory writes.

```yaml
plan_fix:
  worker: planner
  prompt: Write the plan of the fix. Change no file.
  outputs: The plan, and the acceptance criteria under "x-proof".
  x-ofs:
    readOnly: true
```

`ofs validate` refuses it on a stage that holds nested stages
(`x-ofs/read-only-on-scope-stage`) and beside `x-ofs.run`
(`x-ofs/read-only-with-run`): neither runs a turn, so the setting would hold
nothing back. A review stage's and a delivering stage's turns are held to the same
rule by their own settings, so `readOnly` beside one of them changes nothing, and
`ofs validate` warns of it (`x-ofs/read-only-without-effect`).
[`examples/review-loop-factory`](../examples/review-loop-factory) uses it for the stage that plans a fix from a review ([review-loop.md](review-loop.md)).

**The permission rules of the turn's kind** ([harness.md](harness.md#permission-policy)).
The driver decides each permission request by the turn in flight: an edge, gate
or judge turn may read and search inside the workspace and nothing else; the turn
of a review stage, of a delivering stage or of a read-only one may not edit, delete or
move, except in [the task's scratch folder](#the-scratch-folder-of-a-task) and the machine's
temporary folder: a reviewer can build a copy of the old code there and measure it. An
override cannot loosen this. These
rules only reach an agent that asks; Codex and OpenCode, as configured by the
built-in presets, do not ask ([harness.md](harness.md#what-each-adapter-asks-about)),
and the command rules let a reviewer's command write files (`sed -i`, a redirect
inside the workspace, `git commit`).

**The guard by result** (285). Before such a turn the executor records
each git worktree of the task (`WorkspaceProvider.snapshot`; the git worktree
provider has it, a plain folder has nothing to guard): HEAD, the branch, and
whether the tree has changes. That is one `git status --porcelain=v2 --branch`
per worktree; only a worktree that already has changes (`commit: off`, or the
second attempt of a turn) is also written as a git tree object through a
temporary index, so its exact content, untracked files included, can be compared
and put back. The record goes into the turn's own `turn.started` (`trees`). After
the turn (also a turn that failed or was cut) the executor compares: one more
`git status` for a clean worktree. Ignored files are not looked at: they are not
what the runtime commits. When the turn changed a worktree or moved its HEAD or
branch:

1. `turn.changes_undone` is written in a transaction of its own, before
   anything is undone: who (the envelope's worker, adapter, model and stage, the
   payload's kind and session key), which files, and the patch from the state
   before the turn to the state after it as a blob ([events.md](events.md#agent-turns)).
2. Each worktree is put back: HEAD and the branch where they were, the content
   and the index as recorded (`git read-tree -u --reset`, then the recorded
   index), and every untracked file the turn created removed with the folders it
   leaves empty. Files that were untracked before the turn are in the recorded
   content and come back as they were. Putting back that does not reach the
   recorded state is an error of the run (an `error` event; the run stops), and
   the next turn of the task tries again (below).
3. The turn of a review stage, of a delivering stage or of a read-only stage is
   rejected like a failed check: it uses an attempt and the next attempt is told
   which files it changed and that they were undone. A reviewer is told to report
   what should change as findings instead; a delivering stage is told that the
   commit which is pushed is the one the review saw, and to let the task go back to
   the stage that makes the change; a read-only stage is told to write what should
   change into its outputs. An edge or gate turn is asked again the way an answer
   that cannot be read is (`edge.rejected`, `gate.rejected`, bounded by
   `maxAttempts`; 286).

`turn.started` carries which kind of turn it was (`deliver`, `readOnly`), so a
crash is put back and reported with the right reason.

**A crash between the turn and the putting back** (287). The next turn
of the task, whatever its kind, first looks at the task's latest `turn.started`:
when it carries `trees` and no `turn.completed` came after it, the worktrees are
compared with those trees and put back the same way, with `interrupted: true` on
the event. A crashed turn's step was never stored, so after a resume the next
turn is that same turn asked again, and it runs on the tree as it was before the
crashed one; the next stage's commit never sees the change. A crash after the
event and before the putting back logs the change a second time.

### Edges decided by a stage's output or by a gate's answer

An edge can carry a condition in its own `x-ofs`, beside the `when` sentence
other tools read. It reads a stage's output:

```yaml
to:
  - stage: report
    when: The command measured a small change.
    x-ofs:
      when: { output: size, equals: small }
  - stage: review
    when: The command measured a large change.
    x-ofs:
      when: { output: size, in: [large] }
```

or the answer a person gave at one of the stage's gates:

```yaml
to:
  - stage: implement
    when: The ship gate was answered 'rework'.
    x-ofs:
      when: { gate: ship, equals: rework }
  - stage: end
    when: The ship gate was answered 'ship', or the ship gate did not open.
```

- A condition reads an `output` or a `gate`, never both and never neither
  (`x-ofs/when-gate-or-output`).
- `output` is a **top-level key** of a stage's outputs. `of` names the stage
  whose outputs, or whose gate, is read; left out, it is the stage the edge
  leaves, so an edge of a scope's `start` has to name one. A named stage must be
  of the same scope, and its **latest outputs in this task** are read. A stage
  that delivers has the output `delivered: nothing` when there was nothing to
  deliver, written by the runtime; a comparison of it with any other value is
  refused (`x-ofs/when-delivered`,
  [delivery.md](delivery.md#nothing-to-deliver)).
- `gate` is a gate that stage declares (`x-ofs/when-unknown-gate`), and the value
  compared is one of the answers the gate declares
  (`x-ofs/when-unknown-answer`). The value read is **the choice of the last
  answer to that gate in this visit of that stage**, taken from the
  `gate.answered` events of the task's log and from nothing else: never the
  gate's row in the state store, and never a file an agent can write
  (decision 254). A gate that did not open in this visit, one that is still open,
  and one answered with free text and no choice give no value, exactly as an
  output the stage did not write gives none (321).
- Exactly one of `equals` and `in`. Values are JSON scalars and are compared
  strictly: the number `404` is not the string `"404"`, and a key the stage did
  not write satisfies nothing.
- When an edge list carries conditions, **the runtime follows the list itself**:
  the first edge in order whose condition holds; else the edge that carries no
  condition, if there is one; else the task fails with a reason that lists each
  condition and the value it saw. No foreman turn is made, whatever the list's
  length. A list may mix output conditions and gate conditions.
- `edge.chosen` says `how: "output"` for either form, with the key or the gate,
  the stage and the value ([events.md](events.md)); a value longer than 200
  characters goes in by digest and length. `ofs log` and `ofs show` say
  `by output <stage>.<key> = <value>` or `by gate <name> = <answer>`.
- In one list every edge with a `when` carries an `x-ofs.when`, except at most
  **the last one**: that edge is the one the runtime takes when no condition
  held, which is also what a gate that did not open falls to. Any earlier edge
  without a condition is refused at `ofs validate`
  (`x-ofs/when-mixed-list`), so a list is never followed half by the runtime and
  half by the foreman (322).
- A list that decides on a gate and covers only some of the answers the gate
  declares, with no edge without a condition, is a warning
  (`x-ofs/when-answers-uncovered`): an answer no condition covers would fail the
  task (323).
- The **kickback** rule and the visit limits are the same as for an edge the
  foreman chose: an edge is a kickback when a human answered a gate of the stage
  it leaves in this visit and its target is a stage the task entered no later
  than that one, a delegate's answer included (334). A condition on a gate's answer reads a delegate's answer
  like any other: the choice is the choice, whoever gave it.

#### When the work has not changed

A condition on an output can ask one more thing, `workUnchanged: true`
(1103): that the task's work is the same as it was when the stage was
last left with this value. A review loop that cannot end is then a route of the
blueprint, and not a failure at the visit limit:

```yaml
review:
  worker: reviewer
  prompt: ...
  x-ofs: { review: true }
  to:
    - stage: stuck
      when: The review requested changes again and the work has not changed since it last did.
      x-ofs:
        when: { output: verdict, equals: changes_requested, workUnchanged: true }
    - stage: implement
      when: The review requested changes.
      x-ofs:
        when: { output: verdict, equals: changes_requested }
    - stage: deliver
      when: The review approved the change.
      x-ofs:
        when: { output: verdict, equals: approved }

stuck:
  worker: foreman
  prompt: Write a short note for the person who decides.
  x-ofs: { readOnly: true }
  gates:
    stuck:
      prompt: The review and the implementer do not agree. What now?
      outputs: "'again' (with a text for the implementer), 'accept' or 'stop'."
      x-ofs: { answers: [again, accept, stop] }
  to:
    - stage: implement
      when: Answered again.
      x-ofs: { when: { gate: stuck, equals: again } }
    - stage: deliver
      when: Answered accept.
      x-ofs: { when: { gate: stuck, equals: accept } }
    - stage: end
      when: Answered stop.
      x-ofs: { when: { gate: stuck, equals: stop } }
```

[`examples/deliver-factory`](../examples/deliver-factory/factory.yaml) has this
route in a whole factory.

- **What is compared** is the head commit of the task's branch at the end of two
  visits of the stage: this one, and the last one after which the stage was left
  with the value the output has now. Changes nobody committed do not count (with
  `x-ofs.defaults.commit: auto` the runtime commits a stage's work), and a merge
  of the target branch into the task's branch does.
- **One round without a change is not it.** When the implementer changes nothing
  and the review then approves, the value is another one and the condition does
  not hold. When there is a commit between two reviews that both ask for changes,
  it does not hold either.
- The condition holds again at every later visit that asks on the same commit, so
  a person whose `again` changed nothing is asked again.
- Where the log holds no commit the runtime cannot tell, and the condition never
  holds: a task without a repository, and one with several (1104).
- It stands beside `output` and is about the stage the edge leaves: no `gate`, no
  `of`, no other value than `true`. An edge after one that takes the same value
  would never be reached, so the narrower edge comes first. `ofs validate`
  refuses each of these and names the edge (`x-ofs/when-work-unchanged`).
- `edge.chosen` says in `condition.workUnchanged` which earlier visit and which
  commit it saw ([events.md](events.md)), and `ofs log` adds `, the work unchanged
  since visit <n>` to the edge's line.

### A leaf stage

After the stage turn, in this order:

1. Parse the last `ofs-result` block. Missing, not JSON, or the wrong shape:
   rejected.
2. `needs_gate`: only a gate declared on this stage is accepted, and **Choice:**
   each gate at most once per visit. A gate asked for mid-work opens at once
   and does **not** use up an attempt. After the answer the same conversation
   continues the stage (turn `meta.gate` names the gate, the attempt number
   stays). **Choice:** a gate answered mid-work is not evaluated again at
   completion in that visit. What the agent changed before it asked is committed
   in the step that opens the gate, as at the end of a stage (below), and no
   check runs. An answer the gate lists in `x-ofs.cancel` ends the task instead
   ([Gates](#gates)).
3. Validate `outputs` against `x-ofs.outputSchema` (Ajv, all errors). Invalid:
   rejected with the errors. **Choice:** formats (`format: uri`, ...) are not
   checked.
   What the result says in `complaints` is recorded with the accepted outputs and decides nothing
   ([`complaints.md`](complaints.md)). So is the line in `try`, where the stage is asked for one
   ([below](#marking-a-version-done)).
4. Run each `x-ofs.checks` command in the task workspace (this machine's
   shell via `spawn(shell)`: `/bin/sh`, and `cmd.exe` on Windows, where a check
   written for `sh` does not run; async, killed with what it started at
   `timeoutSeconds` as a command stage is (below), default 600, with the cleaned
   environment of [`config.md`](config.md) and the task's base
   ([The base a command is given](#the-base-a-command-is-given))). Only
   the exit code counts; the agent's claims count for nothing. A non-zero exit
   is a rejection; the output tail goes back to the stage. When that tail holds
   Playwright's error of a browser that did not start, the reason says *no
   browser could be started* before it names the command, and the output in the
   log begins with it. Each check is its own
   committed step. Only a **leaf** stage runs checks: a stage that holds nested
   stages ends with its gates, so `x-ofs.checks` on one is refused at
   `ofs validate` (`x-ofs/checks-on-scope-stage`) rather than skipped in
   silence.

With [delivery rework](delivery.md#delivery-rework), a failed check rejects the delivery
and starts a repair visit. Otherwise a rejection sends the reason (and check output) to the same conversation and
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
`workspace.committed` event, with its paths, its size in lines and its subject;
`stage.ended.headCommit` is then the new commit. A
worktree without changes gets no commit (an agent that committed its own work
leaves nothing to commit). **Choice:** the commit is made before the step is
stored; after a crash in between, the stage's checks run again and find nothing
left to commit, so the commit exists without its event. What a turn that may not
change files changed is undone before the next stage starts ([Turns that may not
change files](#turns-that-may-not-change-files)), so this commit holds only the
work of the stage's own turns.

**Proof** ([`proof.md`](proof.md)). A stage with `x-ofs.evidence: collect` is refused at
`enter` (the task fails) unless the latest `proof.plan.recorded` has a `proof.plan.approved`.
After its commit, in the same step, the runtime proves every criterion of the approved plan in
clean checkouts and appends one `proof.evidence.collected` per criterion after
`output.accepted` and `workspace.committed`, before `stage.ended`; a failed criterion is a rejection like a failed check. A plan stage's plan is
validated after the output schema and recorded (`proof.plan.recorded`) with `output.accepted`.

**Documents** (see [Documents of a task](#documents-of-a-task) below). A stage with
`x-ofs.documents` has each listed file read and attached in the same step, after its
commit and before `stage.ended`. A file of a kind or size the runtime does not accept
fails the attempt of an agent's stage like a failed check, and is left out, with the reason in the
log, on a command stage; a file that is not there is logged and is no error.

**Delivery** ([`delivery.md`](delivery.md)). A stage with `x-ofs.deliver` is delivered by the
runtime in the same step, last: the task's branch is pushed and the pull request is opened, or the
one that is open is updated. A delivery that cannot be finished fails the attempt like a failed
check, with a message that names the cause and what to do, and the task at once when a new try
[cannot change the error](delivery.md#what-is-tried-again). It comes after the checks, the commit,
the evidence and the documents because it is the one step of a stage that reaches outside this
machine: everything that can still reject the attempt has happened by then. The stage's own turn
supplies only the words of the description and may not change files, so what is delivered is the
commit the review saw; no agent pushes or runs `gh`.

### Recorded decisions

An agent that meets something the request does not settle decides and goes on. Said in prose,
the decision is lost: the runtime reads only the result block. A leaf stage can declare that
its outputs carry those decisions:

```yaml
stages:
  implement:
    worker: implementer
    x-ofs:
      decisions: true
```

- **The output.** The stage's outputs then hold a list `decisions`, which the runtime adds to
  the stage's output schema as a required output (to `x-ofs.outputSchema` when the stage
  declares one; a property `decisions` of that schema is replaced by the runtime's): at most 20
  entries a visit,
  each `{ unclear, chosen, alternative, where?, changes? }`, texts of at most 600 characters
  (`where` 200). An empty list is valid and is the usual case. A list of another shape, a
  missing one, and a `changes` that names no open decision of the task are rejected like any
  invalid output, and the stage is asked again.
- **The prompt.** The stage's prompt gets one section before the result protocol, "Decisions
  the request did not settle". It says what belongs in the list (what the request and the
  criteria do not settle, where another reasonable person might choose differently and the
  choice changes behaviour or scope), what does not (ordinary implementation choices; what a
  criterion settles; questions: a decision is made, not asked), and that a turn never ends with
  an offer or a question in prose. From the second recording visit on it lists the task's open
  decisions with their ids, one line each. The section is 770 characters and the list's schema
  in the result protocol 1,430: about 2,200 characters more in the stage's prompt, and the
  schema again in each re-ask.
- **The record.** When the outputs are accepted, each entry has an id: `D1`, `D2`, ... in the
  order recorded, counted over the whole task and never given twice. The ids are in
  `outputs.decisions` of the stage's `output.accepted`, which carries `decisions: true`; who
  decided is that event's `worker`, `adapter` and `model` ([`events.md`](events.md)): the
  worker as this task runs it and the model it is configured with. A model name the agent
  itself reported is on the visit's `turn.completed`. No other event is written, and an attempt
  that is rejected uses up no id.
- **A decision that is changed.** A later visit records only new decisions. One that replaces
  an earlier decision names it: `"changes": "D2"`. `D2` is then no longer open, and both stay
  in the task's list (`changedBy` on the old one, `changes` on the new one). Nothing else
  closes a decision.
- **Shown.** The task's open decisions are listed to the reviewer ([`review.md`](review.md)),
  under the question of every gate a finished stage opens after them (in the `prompt` of its
  `gate.opened`, so `ofs gates`, `ofs show`, the MCP records and the control room show them
  with no field of their own; a gate a worker asks for mid-work and the gate at a visit limit
  keep their own question), and whole in the task's record: `decisions` of `ofs show --json`,
  of `get_task` and of the control room's task read, every one with its stage, visit, time and
  who decided. `ofs show` prints them.
- **A person's answer.** There is no answer kind for a decision. A person who wants one changed
  names its id in the text of an answer that sends the task back
  (`ofs answer <gate> rework --text "D2: retry takes the flag too"`); the next visit is given
  that text and the list. The record notes the gates whose answer named a decision (`namedIn`).

The numbers report counts them per task and per group: decisions recorded, and how many an
answer named ([`ui.md`](ui.md), "Numbers").

A stage that does not declare the setting is as it was: its prompt, its outputs and its events
are unchanged, and an output it happens to call `decisions` is no record. The setting is refused
on a stage that holds nested stages and beside `x-ofs.run`, `x-ofs.review` and `x-ofs.deliver`
(`x-ofs/decisions-misplaced`): none of them has a turn with outputs of its own.

### A command stage

A leaf stage can carry `x-ofs.run`. The runtime then runs a command instead of
asking an agent for a turn. The stage is still valid OFS: it keeps a `worker` and
a `prompt` because the spec requires them, and the prompt says in words what the
command does, for a reader and for other tools. It is **never sent to an agent**:
no session is opened for such a stage and no cost is recorded for it.

```yaml
measure:
  worker: foreman
  prompt: The runtime counts the lines the task changed and writes the size to its outputs file.
  outputs: '{ "size": "small" or "large" }, written by the command.'
  x-ofs:
    run:
      shell: sh
      command: printf '{"size":"small"}' > "$OFS_OUTPUTS_FILE"
      timeoutSeconds: 120
      env:
        CHANGE: "{{outputs.implement.summary}}"
```

**What runs.** `shell` is required and is one of `sh`, `bash`, `pwsh`,
`powershell`, `cmd`; there is no default, so a factory says which shell its
command is written for. The named program is started with the command as one
argument, never through `spawn(..., { shell: true })`, so the shell cannot be the
machine's default instead of the factory's:

| `shell` | Started as | A variable in the command |
| --- | --- | --- |
| `sh`, `bash` | `sh -c <command>` | `"$OFS_OUTPUTS_FILE"` |
| `pwsh`, `powershell` | `pwsh -NoProfile -NonInteractive -EncodedCommand <base64>` | `$env:OFS_OUTPUTS_FILE` |
| `cmd` | `cmd.exe /d /s /c "<command>"`, passed as written | `"%OFS_OUTPUTS_FILE%"` |

PowerShell gets the command as `-EncodedCommand` (base64 of UTF-16LE), because
`-Command <text>` passes through two quoting rules on Windows and loses double
quotes. A few lines follow the command so the exit code is the command's:
`-Command` exits 1 for a native program's non-zero code whatever the code was;
here a native program's code is kept, a last statement that succeeded exits 0,
and a failed cmdlet exits 1. `cmd` gets the command in one pair of quotes that
`/s` strips, without Node's quoting (`windowsVerbatimArguments`), as Node starts
`cmd` for a check. A command for `cmd` is one line: a new line ends it, so join
commands with `&`.

On Windows `sh` and `bash` mean Git for Windows': they are looked for on `PATH`
outside `System32` and `WindowsApps`, whose `bash.exe` starts WSL, a Linux
machine of its own, and then in Git's install folders (`Git\bin`,
`Git\usr\bin` under `ProgramFiles` and `LOCALAPPDATA\Programs`). When only
WSL's is there, the shell counts as not found.

**Stopping a command.** At `timeoutSeconds` (default 600, the checks' default)
the command is killed with what it started, as a check is. On macOS and Linux it
has a process group of its own, and the group is killed. Windows has no process
groups: the runtime runs `taskkill /pid <pid> /t /f`, which ends the shell and
every process whose chain of parents leads to it, and kills the shell alone when
`taskkill` cannot run. A process whose parent had already exited is not in that
chain and keeps running; only a job object (which kills every process started in
it when it closes) would catch it, and Node has no way to make one without native
code.

**A command does not outlive its runner** on macOS and Linux (647): a stage's
command, a check, a gate's `openIf`, a setup or `finally` step, a proof command and a poll. When
the process that started it is gone, however it ended (`kill -9` too), the command's process
group is asked to end and what is left of it is killed two seconds later. A program that left
that group (a daemon) goes on. On Windows a killed runner's commands go on to their end. What
the next runner does with the stage is the crash rule below. A step of `x-ofs.finally` is cut
off with its runner too, and its own crash rule holds: it is not run again.

`cwd` is a path relative to the folder a check of that stage would run in (an absolute
one is allowed); without it, that folder. A shell this machine does not have is
reported **before the task starts** — by the check the runtime runs before every
run, and so by `ofs doctor` for a registered factory — with the stage and the
shell named (`commands/shell-missing`). Each of the five runs in the tests on
every machine that has it: the Windows job of CI has all five, and macOS and
Linux run `sh`, `bash` and `pwsh` where it is installed.

**The environment.** Values of the task never become part of the command's text.
An earlier stage's output is written by an agent, and text spliced into a command
would let that agent choose what the runtime runs; so `{{` anywhere in `command`
or `cwd` is refused at `ofs validate`, with a message that says to use `env`.
What the command gets instead:

| Variable | Value |
| --- | --- |
| `OFS_TASK_ID` | The task |
| `OFS_STAGE` | The stage |
| `OFS_TASK_BRANCH` | The task's branch, or empty when the task has no git worktree |
| `OFS_OUTPUTS_FILE` | The outputs file of this run (see below) |
| `OFS_VISIT_STARTED_AT` | When this visit of the stage started, by this machine's clock: the ISO time of its `visit.counted` event. The same for every run of one visit ([Running a command again later](#running-a-command-again-later)), so a command can tell what happened in this visit from what an earlier one left (893) |
| `OFS_STAGE_TIMEOUT_SECONDS` | The stage's `timeoutSeconds`: how long this run may last before it is killed |
| `OFS_TASK_BASE` | The task's base ([below](#the-base-a-command-is-given)); absent when the log holds none for the repository the command runs in |
| `OFS_HOME` | The home of the runtime that runs the command |
| `OFS_SCRATCH` | [The task's scratch folder](#the-scratch-folder-of-a-task) |
| `TMPDIR`, `TMP`, `TEMP` | The scratch folder too |
| `PATH` | The machine's, with a folder first that holds the runtime's own CLI as `ofs` ([config.md](config.md#what-a-command-the-runtime-runs-sees-and-why)) |

`x-ofs.run.env` **adds** more; it cannot replace the variables above other than `PATH` and the three of
the temporary folder, nor
the agent-session marker (decision 222); a `PATH` it sets still gets that folder first. Naming one of them is refused at
`ofs validate` (`x-ofs/run-reserved-env-name`), and the runtime sets its own
values after the stage's, so a graph that reaches the executor without that check
still cannot move `OFS_OUTPUTS_FILE`, invent a base or clear the marker. Each value is a literal
string or **exactly one** reference, written with no spaces inside the braces:
`{{task.id}}`, `{{task.branch}}`, `{{task.target}}` (the branch the task's log says it lands on,
[`delivery.md`](delivery.md#the-branch-of-a-task); empty when it names none) or
`{{outputs.<stage>.<key>}}`, where `<key>` is
a top-level key of that stage's latest outputs in this task (a value that is not
a string is given as its JSON text; the reference splits at the last dot, so a
stage name may hold one and a key may not). A reference to a stage the blueprint
does not have is refused at `ofs validate`; a key that is missing when the stage
runs fails the stage with a reason that names it, before the command is started
(for the `pullRequest` of a delivery that had nothing to deliver, the reason says that).
Everything else is the cleaned environment of [`config.md`](config.md) — the same
rule as a check's, `commands.env.pass` included (decisions 221 and 243).

**Outputs.** The runtime creates an empty file for each run of the command,
outside the task's worktrees
(`$OFS_HOME/factories/<id>/commands/<task>/<stage>-<visit>.json`), and passes its
path as `OFS_OUTPUTS_FILE`. After a successful exit the file's content is the
stage's outputs: one JSON object. A missing file, an empty one, or one that holds only
blanks (the newline that `echo >` leaves) is `{}`. Anything else
fails the task: not JSON, not an object, larger than 1 MiB, or no longer a
regular file the runtime can read (a command that put a folder there, or took the
right to read it away, fails the stage rather than throwing out of the step).
Standard output and standard error go to the log as a blob, as a check's output
does, and are **never** read as outputs. With `x-ofs.outputSchema` the outputs are validated
against it, and a mismatch fails the task.

**The result.** `exitCodes` maps an exit code to `success`, `fail` or `retry`
(see below), and the key `default` covers every code the map does not list; the
default map is `{ 0: success }`, and without a `default` entry a code that is not
listed fails. A code mapped to `success` completes the stage: the runtime commits
its work as after any leaf stage, the completion gates are evaluated as usual, and
the task goes on along the stage's edges. Any other end — a code mapped to `fail`,
one that is not listed, a timeout, a shell that cannot be started, outputs that
are not outputs — **fails the task**, with a reason that says which of those it
was, the exit code, the last line the command printed for a code that fails (one
line, at most 300 characters), and where the output is (the blob of the `command.ended`
event). On macOS and Linux a command that does not go through the work pool (`weight: 0`) and
whose own process a signal ended has no exit code: the task fails, and no entry applies, nor
`default`. Through the pool the shell that measures it reports 128 plus the signal's number,
which is read like any other code. There is nobody to ask again, so `x-ofs.maxAttempts` does not apply to a
command stage. A command that needs the task routed on its result exits with a
code mapped to success and writes the result to its outputs file, where an edge
condition can read it.

**A file to show on the task.** A command stage can list files its command writes in
`x-ofs.documents`, beside `run`: a report, a chart, a recording inside an HTML page. They are
attached when the command ended the stage, never for a run that asks to be run again later
([Documents of a task](#documents-of-a-task)).

**A crash while the command ran.** `command.started` is logged before the command
starts and `command.ended` after it ends. When a task is continued and the log
holds a start with no end for the current visit, the runtime does **not** run the
command again by itself: it may have had effects. The task fails with a reason
that says so, and `ofs retry` runs it again (decision 244).

A stage with `run` cannot be combined with `x-ofs.checks`, `x-ofs.review`,
`x-ofs.evidence`, `x-ofs.turn` or nested stages; each is its own diagnostic
([validation.md](validation.md)). It can declare gates, and they are completion
gates only: there is no worker turn that could ask for one.

These commands are the factory author's, like checks. They are not under the
agents' permission policy ([harness.md](harness.md)).

### The base a command is given

A check, a gate's `x-ofs.openIf` and a command stage are given **`OFS_TASK_BASE`**:
the full commit id the repository the command runs in was prepared at, as the
task's own log holds it (`workspace.prepared`, decision 235;
`src/exec/task-base.ts`). A condition over "what this task changed" is written
against it — `git diff "$OFS_TASK_BASE" HEAD` — and never against a ref of the
worktree such as `origin/HEAD`, which the task's agent can move (E6 of
[the old roadmap](history/roadmap-2026-12.md#enforcement-where-the-code-does-less-than-the-documents-say)).

- **Which repository.** The folder the command runs in: the task's workspace, or
  the folder a command stage's `cwd` names under it. A task with several
  worktrees gets the base of the one the command works in, and a command that
  runs outside all of them gets no base.
- **Absent, not empty**, when the task's log holds no base for that repository (a
  plain-folder workspace, a folder outside the worktrees). A command that reads
  it sees an unset variable and decides what that means; the `openIf` of
  [`factory/`](../factory/factory.yaml) opens its gate.
- **The runtime's alone.** It is set, or taken away, **after** the cleaned
  environment is built, so neither the machine's own environment nor a
  `commands.env.pass` entry that names it
  ([config.md](config.md#what-a-command-the-runtime-runs-sees-and-why)) nor an
  `x-ofs.run.env` of the stage can give a command a base of its own
  (decision 351). Every spelling of the name goes before the runtime's own is
  set, whatever its case: Windows resolves a variable without regard to case, so
  a name that differs only in case would be a second answer to
  `%OFS_TASK_BASE%` there.
- A proof command keeps its own rule ([proof.md](proof.md)) and is not given it:
  it runs in a clean checkout of its own, which is not the task's workspace.
- **After a target sync** ([delivery.md](delivery.md#syncing-with-the-target-branch)) it is
  measured from the target the task's log says it last synced with, so the target's commits a
  merge brought in are not the task's change and `git diff "$OFS_TASK_BASE" HEAD` stays the
  task's own. It is the merge base of that target and `HEAD`: once `HEAD` holds the target, the
  target itself. It never moves back: a merge base the recorded base already holds (after a first
  conflict, the recorded base itself) gives the recorded base, while one that is not in the
  recorded base's history is taken — whether it descends from the recorded base, or shares no
  line with it, as when the task's parent was squash-merged into the target: after a later
  conflict that is the earlier target the branch already holds. For a task that never synced it
  is the recorded base (decision 409). A last look before the push that names a target the
  checks did not run with runs them again, so the value they were given is the published one's.

### Documents of a task

A **document** is a spec, a design or a mock-up that belongs to one task: a
self-contained HTML page, Markdown or plain text. It is shown on the task page of
the control room ([ui.md](ui.md#documents-of-a-task)) and given to the task's
stages as text.

**Where one comes from.**

1. *The person who starts the task.* `ofs run --attach <file>` (repeatable), and
   the MCP tool `start_task` with `documents: [{ name, content }]`
   ([cli.md](cli.md), [mcp.md](mcp.md)). Both record the documents with
   `task.created`, as `by: { kind: "person" }`.
2. *A stage.* A leaf stage declares `x-ofs.documents`: a list of
   `{ path, name? }`, where `path` is a file of the folder the stage works in
   (not absolute, no `..` segment). When the stage completes — after its checks
   pass, with the stage's commit, so the file is in that commit — the runtime
   reads each listed file and attaches it, as
   `by: { kind: "stage", stage, visit }`. A [command stage](#a-command-stage)
   does the same with the files its command wrote (below).

```yaml
design:
  worker: designer
  prompt: Write the design of the change as one self-contained HTML page, design.html.
  outputs: A one-line summary; the design is in design.html.
  x-ofs:
    documents:
      - path: design.html
      - path: docs/open-questions.md
        name: questions.md
```

**The rules**, the same for every attacher: the file ends in `.html`, `.htm`,
`.md` or `.txt`; it holds at most **2 MiB**, and every document of one task at
most **8 MiB** together (every version counted); its name in the task is a plain
file name of letters, digits, `.`, `_` and `-`, at most 120 characters (the
file's name unless `name` says otherwise, and `--attach` has no `--title`: the
title is read from the text). What a document is follows the file it was read
from, not the name a stage gives it: `path: design.html` under `name: design`
is an HTML document. For `ofs run` and `start_task` a file that breaks
one of these is a usage error naming the file and the rule, before the task
exists. For a stage an agent works it fails the stage's **attempt** with a message the agent can
act on, the way a failed check does, so the agent can write a shorter or a
differently named one. A listed file that is **not there** is no error — the
stage may have had nothing to write — and is logged as `document.not_found`
(decision 263). An **empty** file is a document like any other: the rules are
the kind, the name and the size, and nothing else.

**Only files of that folder are read.** A stage's path is checked as written (not
absolute, no `..` segment) *and* with every symlink resolved: the runtime reads
the file only when its real path is inside the real folder the stage works in, so
a link the stage made inside its own workspace cannot reach a file outside it. A
path that resolves to nothing is "not found" (decision 268).

**The documents of a command stage.** The files are read once the command ended the
stage: its exit code is mapped to `success` and its outputs are accepted. A run that asks to be
run again later (exit 75 in the example [below](#running-a-command-again-later)) attaches nothing,
and neither does one that fails the task. The paths are relative to the task's workspace,
also when `run.cwd` names another folder. The end of the command and its documents are
recorded in one step: a runner killed before that step leaves neither in the log, the crash rule of
the stage decides whether the command runs again, and its document is attached once. A
listed file is in the stage's commit unless the repository ignores its path; an ignored one is
attached all the same.

A command cannot be asked for a shorter file, so a file that breaks a rule does not
stop the task (1026). Each file is judged by itself, in the order listed: one that is
too large, of another kind, outside the folder, unreadable or over the 8 MiB of the task is left
out, `document.refused` records its path and the rule, and the others are attached. A person sees
what is missing and why, a file that was not there included, in `ofs show <task>` (*documents not
attached*, `documentsLeftOut` with `--json`) and among the Artifacts of the task's page, until a
later visit of the stage attaches it. A factory for which the file is needed lets the
command check it and exit with a code that fails.

`x-ofs.documents` on a stage that holds nested stages is a validation error with its own code
([validation.md](validation.md)): the runtime reads the files where a leaf stage completes.

**How it is stored.** One `document.attached` event per attachment, with the
name, title, kind, size, sha256, version and who attached it
([events.md](events.md#documents)). The text is a blob of the factory's store and
is never in the event. Attaching a name again adds a **version**; the earlier one
stays in the log and can still be read. Nothing is ever deleted, and nothing
caches the list: the events are the list (decision 262). `ofs show <task>`
lists them and `ofs document <task> <name> [--version n]` writes one out.

**What the stages get.** Every stage's first prompt in a session carries a section
**"Documents attached to this task"**: for each document its name, title, version,
who attached it and its text. The section says that this is *material of the
task, like the request*, and stands beside the request, apart from the stage's own
instructions (decision 264). For an HTML document the text is what a reader
sees, not the markup: `script` and `style` elements are dropped whole, headings,
list items, table cells and link targets stay readable, and the character
references are decoded last, so a reference that spells a tag stays text
(`src/documents/html-text.ts`, no dependency). Decoded: every numeric reference
and every named one of HTML 4.01 — `&eacute;`, `&reg;`, `&trade;`, the arrows,
the Greek letters — matched exactly, as HTML matches them; a name the table does
not hold stays as the page wrote it (decision 269). The spaces a reader
cannot tell from a space become one, and the marks a reader does not see at all
(a soft hyphen, a zero-width joiner) go (decision 270). The **newest version** of a name is
the one given. At most **60,000 characters** of documents go into one prompt:
beyond that the later documents, and then the tail of the last one, are cut, and
the section says exactly what was cut and that `ofs document` writes the rest.

A document attached **after** a session's first prompt (a stage of the same
worker attached one in between) is given in the next prompt of that session,
**once**: the prompt carries the documents attached since the session's last
completed turn, which is all of them for a session that has had none
(decision 265). A re-ask after a failed check therefore carries no document
again.

**The files.** The text does not show a drawing, so a stage's agents can also open the
document itself. Before each turn of a stage, a re-ask included, the runtime puts the newest
version of every document of the task into `documents/` of
[the task's scratch folder](#the-scratch-folder-of-a-task), under its name in the task
(`src/documents/copies.ts`), and where the prompt gives a document's text it names that file
(D-document-files-1). A task without documents gets no such folder.

- They are **copies**. What an agent writes to one changes no document of the task, and
  the next turn of a stage finds the document's own content again. A file that holds it already is
  left alone, and so are other files in the folder. To change a document a stage attaches a new
  version (`x-ofs.documents`). A runner that is killed while it writes a copy can leave its draft
  there, a file named `.<document>.<random id>`; the next turn does not need it (D-document-files-3).
- **No link is followed.** A link at `documents` or at a document's name is removed and a copy
  put in its place. A file at `documents` or a folder at a document's name stays, and the
  document is not written (D-document-files-2).
- **A document that cannot be written stops no turn.** `document.not_written` says which and why
  ([events.md](events.md#documents)), and a prompt that gives its text names no file for it.

### Running a command again later

A command stage can ask to be run again instead of ending the stage. A **wait**
is that mechanism with a map that retries on everything but success: the command
runs on an interval until it succeeds. A wait is not a kind of stage of its own
(decision 273).

```yaml
wait_for_build:
  worker: foreman
  prompt: The runtime asks whether the build is ready, every 30 seconds until it is.
  outputs: '{ "runs": <how many runs it took> }, written by the command.'
  x-ofs:
    run:
      shell: sh
      command: build-ready || exit 75
      exitCodes: { 0: success, default: retry }
      retry:
        intervalSeconds: 30
        maxRuns: 20
        timeoutSeconds: 1800
```

**The settings.** A stage whose `exitCodes` maps anything to `retry` must carry
`x-ofs.run.retry`, and one that carries it must map something to `retry`: each
without the other is refused at `ofs validate`, as is an `intervalSeconds` under
one second and a `retry` block with none of `maxRuns`, `timeoutSeconds` and
`unchangedSeconds` ([validation.md](validation.md)). `maxRuns` is how many times the
command may run in **one visit** of the stage; `timeoutSeconds` is counted from the
first start of the command in that visit, and when the next run would start after it
the stage fails instead of waiting. Several may be given; the first one reached ends
the waiting.

**A wait that ends when nothing moves.** `x-ofs.run.retry.unchangedSeconds` ends the wait when
the line the command says it waits for (`waiting`, below) has stayed the same for that long. Each
change of the line starts the count again, so a wait whose line keeps changing goes on until
`maxRuns` or `timeoutSeconds` ends it, or for as long as it changes when neither is set. The line
is compared as it is recorded; a command that never writes one counts as unchanged from its first
run on. The count is looked at when a run ends, so the wait ends with the first run that still
says the same line after that time, up to one interval later. It starts at the recorded time of
the first run that said the line, so a restart does not start it again; `ofs retry` does. A
command written for this bound keeps out of its line what changes while nothing moves, such as a
time (984).

**An interval that grows.** `x-ofs.run.retry.backoff: { factor, maxSeconds }` makes the wait
after run `n` of a visit `intervalSeconds * factor^(n-1)` seconds, rounded, and at most
`maxSeconds`: a wait that asks a remote service looks often while an answer is likely soon and
seldom later. `factor` is above 1 and at most 10, and `maxSeconds` is not under
`intervalSeconds`; anything else is refused. Left out, every wait is `intervalSeconds`. The
interval a wait was given is in its `command.retry_scheduled` (`intervalSeconds`), and a new
visit and `ofs retry` start from the first interval again (836).

**While it waits.** A run that ends with a code mapped to `retry` is logged
(`command.ended` with `result: retry`) together with the time the next run is due
(`command.retry_scheduled`), and the task becomes **`waiting_retry`**: not
`running` and not `waiting_gate` (decision 274). Its outputs file is emptied
before the next run, so only the outputs of the run that succeeds become the
stage's outputs (decision 277); standard output and error of **every** run go
to the log as a blob, as they do for any command. The task holds no run slot while
it waits (`limits.parallelRuns`), so a factory with many waiting tasks still runs
others (decision 275).

**What it waits for.** A run that asks to be run again may write `{ "waiting": "<one line>" }`
to its outputs file. The runtime keeps the text, as one line of at most 200 characters, in
`command.retry_scheduled` (`note`), and a task that is `waiting_retry` shows the newest one:
`ofs show` and `ofs tasks` print `waiting: <the line>`, and the task's record carries it as
`waiting` in `--json`, in the MCP server and in the control room's API (830). The words
are the command's own, so the runtime knows nothing of what is waited for. Nothing else of the
file is read after such a run, and a file that is not one JSON object gives no note; the wait
goes on either way.

**The due time is durable.** It is in the event log and in the task's row, and a
process that starts later reads it from there: `ofs start` runs the command of
each waiting task whose time has come and looks again at its next poll for the
others, and `ofs resume` and `ofs run` (not detached) wait in the foreground until
that time, saying so on standard error with the time ([cli.md](cli.md)). A process
restarted in the middle of a wait resumes at the recorded time, **not** a full
interval after its own start, and a due time already in the past runs the command
once, not once per missed interval.

**When the limit is reached** the task fails with a reason that names which limit
it was, how many runs were made, over how long, and the last exit code: *stage
wait_for_build stopped waiting after 20 runs over 570s:
x-ofs.run.retry.maxRuns 20 is reached; the last run ended with exit code 75*.
On a stage with `unchangedSeconds` it also says what the last line was, whichever limit it was.
`ofs retry` starts the stage's command again with fresh limits: the runs made and
the due time of that visit are dropped. `ofs cancel` of a waiting task takes
effect at once and no later run happens.

**Three limits, three different things.** `x-ofs.maxAttempts` counts the turns of
one visit of a stage an agent works, and a command stage has none.
`x-ofs.maxVisits` counts how often a task **enters** a stage, over the whole task.
`x-ofs.run.retry.maxRuns` counts the runs of the command inside **one visit**: a
wait that polls twenty times is one visit with one attempt, and neither of the
other two limits is touched by it (decision 276).

**The crash rule of 0.2.2 still holds.** A `command.started` with no
`command.ended` after it is a command that may have had effects, and the runtime
does not run it again by itself whatever the retry settings say. A recorded wait
with **no** run in flight is not such a case: the log's last command event is an
end, and the task continues by itself at the due time.

**A command that may be run again.** `x-ofs.run.rerun: true` is the factory's word that a run
the runtime did not see end may simply be repeated: the command decides each run from what is
there (a forge's state, a file), so a second run does nothing twice. A task continued after a
crash or a stop in the middle of such a run starts the command again instead of failing, and the
log holds two `command.started` for one `command.ended` (831). Off unless set; it is
what lets a landing ([delivery.md](delivery.md#landing)) survive a restart without `ofs retry`.

### Checks and commands under the work pool (`weight`)

A stage's checks and a command stage's command wait for the machine's work pool before they
start ([`work-pool.md`](work-pool.md)): heavy commands of every task on the machine share a
number of work units, so that many tasks can run and only as many test runs as the machine
carries. A factory says how heavy a command is:

```yaml
x-ofs:
  checks:
    - name: suite
      run: npm test
      weight: 10          # ten processes busy: the suite's own worker count
  run:
    shell: sh
    command: node land.mjs
    weight: 0             # waits on a remote service: not through the pool
```

`weight` is a whole number of units, `all` (the whole pool, alone) or `0` (not through the
pool). Left out it is 1, which waits only on a machine that is full. Once the runtime has
measured a command three times it charges what the command took (processor time over wall
time) when that is more than the factory said; `all` and `0` are kept. A measurement is a mean
over the run, so declare a command by its widest moment. The command gets `OFS_UNITS`, the units it holds, which a
factory may hand to its tool (`make -j$OFS_UNITS`); `x-ofs.run.env` may not set that name.

The wait is before the command starts: it is in neither the check's `timeoutSeconds` nor its
`durationMs`, a turn's limits do not count the time the task's commands (an agent's `ofs exec`
too) waited, and a runner stopped while a command waits has started nothing. A wait writes
`work.waited` (that of an `ofs exec` when its step is over), and while it lasts the task's `waiting` field says for how many units. Setup
steps, `openIf` commands, proof commands and poll triggers do not go through the pool.

### Checks and commands that print findings (`findings`)

An entry of `x-ofs.checks` and `x-ofs.run` can say `findings: true`: what the command prints on
standard output is the answer of a guarantees checker, in the format of
[`guarantees.md`](guarantees.md#a-finding). Each run then writes one `findings.recorded`
([`events.md`](events.md#findings)), a run mapped to `retry` too, and the task carries the last
run's as `findings`. An output that is not that format, or is longer than 131,072 characters, is
recorded as not readable. Nothing else changes: the exit code decides, and a command stage's
outputs still come from its outputs file. A failed check sends its output back as any check does;
when the kept end of that output no longer holds the whole answer, the agent is sent the message of
each finding that is not kept instead. How a blueprint routes on a broken guarantee is in
[`guarantees.md`](guarantees.md#from-a-factory).

### Steps that run when the task ends (`x-ofs.finally`)

The blueprint can carry a list of steps the runtime runs once **each time the task
reaches an end** — `completed`, `failed` or `cancelled`:

```yaml
blueprint:
  worker: foreman
  x-ofs:
    finally:
      - name: note-the-end
        shell: sh
        command: printf '%s %s\n' "$OFS_TASK_ID" "$OFS_TASK_STATUS" >> "$OFS_HOME/ended.log"
        timeoutSeconds: 30
        env:
          SUMMARY: "{{outputs.implement.summary}}"
  start: { to: implement }
  stages: ...
```

A step has a `name` (unique in the list, the same characters as a stage name and
not `start`, `end` or `foreman` either) and the fields of `x-ofs.run` without
`exitCodes`, `retry` and the outputs file: `shell`, `command`, `cwd`,
`timeoutSeconds` (default 600) and `env`. `{{` in `command` or `cwd` is refused
exactly as for a command stage, and `env` takes the same references, each
naming a stage the blueprint has; a reference to a stage that never ran is the
**empty string** rather than a failure, because a cleanup step runs after any
end, early ones included — a reference to a stage the blueprint does not have
at all is refused at validate instead (`x-ofs/run-unknown-env-stage`).
**Choice:** the list lives on the blueprint and on no other `x-ofs` — not a stage,
a gate, an edge, an MCP server entry, the factory, a worker, a scorer or a
benchmark task — because the steps belong to the whole task. Every other place is
refused by name, so a cleanup step that would never run is an error and not a
silence (`x-ofs/finally-not-on-blueprint`, decision 278).

**When they run.** In order, after the event of that end is in the log and before
the task's run slot is released, each with the cleaned environment of
[`config.md`](config.md) plus these four (decision 279):

| Variable | Value |
| --- | --- |
| `OFS_TASK_ID` | The task |
| `OFS_TASK_BRANCH` | The task's branch, or empty when the task has no git worktree |
| `OFS_TASK_STATUS` | The end reached: `completed`, `failed` or `cancelled` |
| `OFS_TASK_REASON` | The failure or cancel reason, cut to 1000 characters; empty when completed |

**Where a step starts.** A step of `x-ofs.finally` or `x-ofs.setup` starts in the folder the
task's checks run in: with one repository its worktree, else the task's workspace folder, which
with several repositories holds a worktree for each, named after it. `cwd` is relative to that
folder, or absolute (decision `D-steps-start-1`).

- With one repository, a `cwd` that begins with the name of its folder is read from the workspace
  folder, as it was when every step started there. So `cwd: web-app` in a factory of `web-app` is
  the repository's folder, also when the repository holds a folder of that name (that one is
  `web-app/web-app`). `ofs validate` says that such a line is not needed
  (`x-ofs/step-cwd-not-needed`).
- When the worktree is not there, because the workspace could not be prepared or was removed, a
  finally step starts in the workspace folder.
- A task whose workspace an earlier version of the runtime prepared ends as it began: its steps
  start in the workspace folder, and every `cwd` is relative to it.
- With one repository, a command written for the workspace folder has to change: `cd web-app && npm ci`
  is now `npm ci`, and `--prefix web-app/app` is `--prefix app`. `ofs validate` looks only at `cwd` for
  this, and says nothing of such a command.
- With one repository, a file that a step writes by a relative path is in the worktree. Unless git
  ignores it, it is committed with the task's work when the task goes on, after `ofs retry` for one.
  Write a log under `$OFS_HOME`, as the example above does.

**A step changes nothing.** One that fails, times out or cannot be started is
logged (`finally.ended` with its exit code and where its output is) and the
**next step still runs**; the task's status, result and failure reason stay what
the end made them. `ofs show <task>` and the control room's API report the steps
that did not succeed, so a failed cleanup is not silent (decision 280).

**Each end gets its own run.** A task that ends, is retried with `ofs retry` and
ends again runs the steps again, and so does one opened again with `ofs reopen`; every run is logged with the sequence number of
the end event it belongs to. A task cancelled with `ofs cancel` while no runtime
process holds it runs the steps in the `ofs cancel` process, which holds the task while they run: a
task retried in that time goes on after them.

**Crash rule.** An end whose steps did not all finish is completed by the next
process that looks at the factory (`ofs start`, `ofs resume`), except a step with
a `finally.started` and no `finally.ended`: that one is **not** run again, and
`ofs show` says so (decision 281, the crash rule of decision 244).

**An end owes the steps of the factory the task ran under, and no others.** The steps are
commands of the factory's files, so the rule of [the factory a task runs
under](#the-factory-a-task-runs-under) holds for them too: a step declared or changed after the
task ended is never run for it, so a factory that gains a step does not run it for every task it
ever finished. When a process stopped before it started steps the end owed, the next process that
looks at the factory runs them as the task's copy declares them, and so does `ofs cancel`. Without
a copy this version can read, none is run: `ofs start` and `ofs resume` say so when `finally.owed`
in the log names a step that was not run.

**Where `ofs start` looks for tasks to run.** Among the tasks that have not ended, and the ended
ones in the table `ends_to_check`: an end puts its task there, and the runner takes it out when it
finds that the end owes no step. So this look does not take longer as tasks end. (The runner's
other work, such as a poll or the search for work that landed elsewhere, reads what it needs of the
ended tasks.) The table is working data, which `ofs verify` does not compare: a runner that stops
before it takes a task out looks at that task once more. A store from an earlier version starts with
every ended task in it. Stop an `ofs start` or an MCP server of an earlier version before the store
is used with this one: a process that already has the store open goes on, and the rows it writes lack
the ticket, the name and the trigger, which `ofs verify` then reports.

### Steps that run once before the first stage (`x-ofs.setup`)

The blueprint can carry a second list of steps, which the runtime runs **once per task** (once per [round](#rounds) of one that was opened again),
after it prepared the task's workspace and before the first stage starts — the place for what
every agent of the factory would otherwise do itself in its first minute, such as installing
dependencies:

```yaml
repositories:
  - { owner: example-org, name: web-app }
blueprint:
  worker: foreman
  x-ofs:
    setup:
      - name: install
        shell: sh
        command: npm ci --no-audit --no-fund
        timeoutSeconds: 900
  start: { to: implement }
  stages: ...
```

**Declared as `x-ofs.finally` is.** The same keys, the same validation (with codes of its own,
`x-ofs/setup-*`, whose messages name the step), the same place (the blueprint and nowhere
else), the same command environment, the same
[folder it starts in](#steps-that-run-when-the-task-ends-x-ofsfinally) and the same variables;
`OFS_TASK_STATUS` is `running` and `OFS_TASK_REASON` is empty. The runtime
knows nothing about what a step does. An agent is sent nothing about the setup.

**When they run.** In order, once, after `workspace.prepared` and before the first
`stage.started`. Never again for the same task: not after a gate is answered, not after the
runtime restarts, not on a later visit of a stage. Each step that ran is one `setup.ran` event
([events.md](events.md)) with its result, exit code, duration and its output kept as a check's
is; the log is what says the setup is done, and a later run of the task reads it from there.
`ofs log` shows each step with whether it passed and how long it took, and the time it took is
counted as the runtime's commands in a task's times.

**A failure ends the setup and fails the task.** A step that exits non-zero, passes its
`timeoutSeconds` or cannot be started stops the setup: the steps after it do not run, no stage
starts, and the task fails with a reason that names the step, says what happened (the exit
code, or that it timed out) and holds the tail of its output. The steps of `x-ofs.finally`
run for that task as for any other failed task. `ofs retry` runs the setup again **from its
first step**; when it passes, the first stage starts. A process that dies while a step runs
leaves no `setup.ran` for it, so the next run runs that step again (decision 441).

A factory without `x-ofs.setup` runs nothing and logs no new event.

**What it costs**, and what this does not solve:

- **Every task pays the setup**, also one that changes only documents: the steps run before
  anything is known about the task's change.
- **It is not repeated when the task changes what a step read.** A task that edits a lockfile
  still works on the packages installed before its first stage; a check of the stage, not the
  setup, is what judges the change.
- **A clean install in a delivery check stays what it is.** The setup does not replace it, and
  the delivery check does not reuse what the setup installed.

### Gates

In declaration order, after the stage's work passed its checks:

| Gate | Decided by |
| --- | --- |
| no `when` (or an empty one) | opens |
| `x-ofs.openIf: { run }` | the command: exit 0 opens. No model call. It is given the task's base ([above](#the-base-a-command-is-given)). **Choice:** takes precedence over `when`; a timeout counts as not open |
| `x-ofs.openIf: requested` | the stage's agent, by asking for it in the middle of its work. Passed over when the stage is done: nothing runs, no model is asked and no `gate.evaluated` is written (544) |
| `when` | the scope worker, in a `gate` turn answering `{ "open": true \| false }` (re-asked like edges, bounded by the stage's `maxAttempts`) |

An open gate is a row (and a `gate.opened` event with the prompt, the expected
outputs, the allowed answers and what the worker presented: the stage outputs).
A gate an agent asked for in the middle of its work has the agent's question as its
prompt and presents nothing: the declared `prompt` is what the agent was told about
when to ask (542). The task becomes `waiting_gate`; `run` returns. Calling `run`
again while the gate is open does nothing and writes nothing.

A gate may have a policy (`x-ofs.autonomy`, [autonomy.md](autonomy.md)). When such a
gate is about to open, the runtime records what the policy would have done, for which
it may ask a judge for some turns first; the gate then opens all the same.

Two gates are the runtime's own and are declared by no factory: `visit-limit`, which
opens when a stage reaches its limit
([The gate at a visit limit](#the-gate-at-a-visit-limit)), and `run-to`, which opens
where a task has run as far as an answer said
([Running to a checkpoint](#running-to-a-checkpoint)).

`x-ofs.preApprovable: <answer>` on a gate lets an approval given at an earlier gate
answer it while the task runs to a target
([Running to a checkpoint](#running-to-a-checkpoint)). A gate without it always stops
the task.

`x-ofs.answeredBy: person` on a gate says that **only a person** may answer it,
never a delegate of one ([cli.md](cli.md#who-can-answer-a-gate)). `person` is the
only value `ofs validate` accepts; left out, anyone the machine allows may
answer. It is recorded on `gate.opened`, so the gate is answered under the rule
it opened with whatever the factory's files say later (332).

`x-ofs.rework` on a gate lists the answers, among its `x-ofs.answers`, that
**send the task back to work wherever their edge leads**:

```yaml
gates:
  ship:
    prompt: Ship it?
    outputs: ship or rework
    x-ofs:
      answers: [ship, rework]
      rework: [rework]
to:
  - stage: fix
    when: Answered rework.
    x-ofs: { when: { gate: ship, equals: rework } }
  - stage: end
```

Without it the runtime reads "back" from the log alone: an answer sends the task
back when its edge leads to a stage the task entered no later than the gate's
own. That cannot tell a repair stage of its own, entered only from this gate,
from the next step: both come after the gate's stage, on their first use and on
every later one, so undeclared neither is back (a next step that failed and is
taken once more is no rework, 1003). With the declaration such
an answer may carry new criteria (`ofs answer --criteria`, [cli.md](cli.md)),
and the edge taken after it is a kickback, whoever chose that edge, unless it
leads to `end`. For
new criteria the edge must also be one the runtime follows itself (`x-ofs.when`
on the gate, or a single edge), as without the declaration. `ofs validate`
refuses an entry that is not one of the gate's answers
(`gate/rework-unknown-answer`).

`x-ofs.cancel` on a gate lists the answers, among its `x-ofs.answers`, that **cancel the
task** (541):

```yaml
gates:
  blocked:
    prompt: Only when no choice of your own can finish the task.
    outputs: "'go-on' with the decision, or 'stop'."
    x-ofs:
      answers: [go-on, stop]
      cancel: [stop]
      openIf: requested
```

The task ends as `cancelled` when the next `run` picks the answer up: no edge is followed,
and an agent that asked in the middle of its work gets no other turn. The reason of
`task.cancelled` holds the answer, who gave it and its text, and the question of such an agent.
Without the key an answer to an agent's question always goes back to the agent, whatever it
says. An edge list that decides on the gate needs no condition for such an answer. `ofs
validate` refuses an entry that is not one of the gate's answers, or that is in
`x-ofs.rework` too (`gate/cancel-answer`).

`answerGate(store, gateId, { choice?, text?, channel?, delegate?, rule?, to? }, answeredBy)`
checks the gate is open and its task is not closed; with `x-ofs.answers` the
choice must be one of them; without, a choice or text is required. It appends
`gate.answered` in a transaction that also flips the gate row only if it is
still open, so a second answer is rejected. A refused answer is logged as
`gate.answer_rejected` with the answerer's words and the reason, then the error
is thrown. **Choice:** the task stays `waiting_gate` until the
next `run` picks the answer up.

Whether a delegate may answer at all is decided before `answerGate` is called
(`src/runtime/delegate.ts`); `answerGate` itself records who answered and does
not judge it.

Gate answers join the context of the scope run, keyed by stage and gate; edges
and later stages see the latest answer of each gate. An edge can also be decided
by an answer in code, with no model call
([above](#edges-decided-by-a-stages-output-or-by-a-gates-answer)).

**The text of an answer reaches the worker it sends the task to.** The first prompt of the
stage the task enters after an answer holds the answer's text and who gave it: the actor its
event records, or its `by` in a log without one. The runtime reads both from the task's log
(`edge-gate.ts`, 477). This holds for every gate a finished stage waits at, the
runtime's own two included, and for a gate of a nested scope that ended with the answer:

- A stage's prompt has it in its context, on the line of that gate's answer. The answers at the
  `visit-limit` gate and in a scope that has ended join no context, so only this one prompt has
  their line, and only when the answer has a text.
- A review stage's prompt has no context, so the line stands at the end of it, under *Answers that
  sent the task to this stage*. A review the risk tier skips has no turn that could read it.
- A delivering stage with `x-ofs.deliver.reuse` makes a turn after such an answer, also at the
  commit it delivered last.
- After an answer that leads to a command stage no worker gets the text this way. A later stage of
  the same scope run still sees a factory gate's answer in its context.

A question a stage asked in the middle of its work is answered in that stage's own conversation.

### Visits

`visit.counted` increments a counter per (task, stage) when a stage is entered.
Entering beyond `x-ofs.maxVisits` (default 5, factory default
`x-ofs.defaults.maxVisits`) fails the task. Counters are per task, across scope
runs, and the limit counts anew in each [round](#rounds) of a task that was opened again, so they bound review loops even when a nested scope is entered again.

**What counts toward the limit.** Every entry does, with one exception: a round that only the
**target branch** caused (1106). Such a round starts when

- a delivery goes back through [`x-ofs.deliver.rework`](delivery.md#syncing-with-the-target-branch)
  because its target moved and conflicts with the work, or would overwrite files in the worktree
  that git does not track; or
- the task takes an edge the factory marks `x-ofs: { targetMoved: true }`, as the way back of a
  [landing](delivery.md#landing) whose pull request conflicts with its target. The mark does
  nothing on an edge of `start` or to `end`.

In it, the first entry of each stage is not counted, up to and with the stage that sent the task
back. So with `implement`, `review` and `deliver` all at their limits, a conflict is repaired,
reviewed and delivered. The round is over early when something else sends the work back: an edge to
a stage the task entered earlier, such as a review that asks for changes, or a delivery that failed for
another reason. What follows counts again. A failed check always counts, also when the target's
new commits broke it, and so does a target that shares no history with the branch.

`x-ofs.maxTargetRounds` of a stage (default 3, at least 1) is how many of these rounds may start at
it in one task. One conflict is ordinary where several tasks land beside each other, and two happen;
at a fourth the task keeps losing the same race, and another round of the same kind does not change
that (1107). Past the bound a stage with `atVisitLimit` asks a person (below). In a
stage without it the entry counts toward `maxVisits` like any other, so the bound never fails a task
sooner than `maxVisits` alone would.

The number of a visit stays the number of entries, everywhere it is shown. When the limit counts
fewer, `visit.counted` says how many in `towardLimit`, and marks an entry it leaves out with
`targetMoved`. A log written before these fields existed counts every entry it holds.

**What a retry allows.** `ofs retry` of a task that failed at a visit limit allows one more round of
the whole loop (1109): the stage that ended the task, and each other stage of the loop,
may be entered once past its limit (`afterRetry` on `visit.counted`) until the task is back at
the stage that ended it, or has left the loop. There a second round fails it as before. The loop of
a retry holds every way back to that stage, through an answered gate and through
`x-ofs.deliver.rework` too.

A **cancelled** task reached no limit, so its retry moves none (1020). It goes on in the
visit it was cancelled in, and the attempt that was cut is asked again under the number it had: the
cancel and the retry use up no attempt and no visit, and give none back. Only the limits
of a command stage that waits to be run again start afresh, as after a failure.

### The gate at a visit limit

A stage can ask for a **person** at its limit instead of failing the task:

```yaml
implement:
  worker: implementer
  prompt: ...
  x-ofs:
    maxVisits: 4
    atVisitLimit:
      accept: ship
```

Naming the `accept` target opens the gate. Left out, or `{ gate: false }`, the task fails at the
limit. `gate: true` beside `accept` means the same as `accept` alone; `gate: true` without
`accept`, and `accept` beside `gate: false`, are refused
(decision 337, D-options-small-1; `x-ofs/at-visit-limit-gate-accept`). `accept` is a stage of
the limited stage's own scope, or `end`, and never that stage itself
(`x-ofs/at-visit-limit-accept-unknown`, `x-ofs/at-visit-limit-accept-self`).

With the gate, an edge that would enter the stage one more time than
`maxVisits` allows ([what counts](#visits)) is **held before it is taken** (decision 338): no
`edge.chosen` is written, and the runtime opens a gate named **`visit-limit`** on
the stage the edge **leaves**, with the answers `accept`, `again` and `stop`. It
is the runtime's own gate — `mode: limit`, a mode and a name no factory may
declare ([events.md](events.md#gates), decision 341) — and **no turn of any
agent is made to open it**: everything it shows comes from the task's log.

What the person sees:

- the stage that reached its limit, and the limit;
- the edge that was about to be taken and who or what chose it: code, a condition
  on an output or on a gate's answer, or the scope worker with the reason it gave;
- the outputs of the stage the edge leaves, as they are in the log — for a review
  stage, its verdict and findings. An edge that leaves a scope's `start` leaves no
  stage, so it opens the gate on the limited stage itself (decision 340).

The three answers:

| Answer | What the task does |
| --- | --- |
| `accept` | Goes on as if the stage the edge leaves had chosen the **forward edge** the limited stage names (`accept`). `edge.chosen` says `how: limit` |
| `again` | Takes the edge that was held and allows **one more round** (below): the limited stage is entered once more, `visit.counted` records that extra visit (`atLimitGate: true`), and `ofs log` shows *visit implement #5 of 4, allowed at the visit-limit gate*. The limit itself is unchanged, so reaching it again opens the gate again |
| `stop` | The task fails with the reason it fails with today, plus *after the visit-limit gate*. `ofs retry` continues from the step the gate replaced: the edge is chosen again and, with the limit still reached, the gate opens again for a new decision |

**When nobody may accept** (1108). The gate has only the answers `again` and `stop` in
two cases:

- **A delivery's return**: a delivery that would send the task back through `x-ofs.deliver.rework`
  into the stage past its limit. The gate opens on the delivering stage, says what sent the task back (the
  failed check, or the conflict with its files) and shows the last 4000 characters of what the
  delivery reported. `again` enters the stage with the repair the delivery wrote, and `stop` fails
  the task; `ofs retry` then opens the gate again.
- **The bound of rounds the target caused** (`x-ofs.maxTargetRounds`): one more such round, by a
  delivery's return or by an edge marked `targetMoved`, also when `maxVisits` is not reached. The
  bound stays, so the next conflict asks again.

Such work failed its check or does not merge, so no answer takes it on. A stage without
`atVisitLimit` fails as it always did.

**What one more round covers** (478). The round starts with the extra visit of the
limited stage. Until it is over, each other stage the task comes to, nested ones included, may be
entered **once** past its own limit: its `visit-limit` gate does not open, the task does not fail,
and the visit is recorded like the first (`atLimitGate: true`). So with `implement` and `review`
both at their limits, one `again` at `implement` lets both run.

The round is over when the task comes back to the limited stage, whose gate then opens again, or
when it leaves the loop (1105). **In the loop** is a stage from which the blueprint's
edges lead back to the limited stage without a gate that has to be answered on the way, and a stage
nested in the limited one. Every other stage is outside, however often the task has been in it: its
own limit holds as if no `again` had been given, and entering it ends the round. So with a `land`
after the review whose way back to `implement` goes through the answer at a `ship` gate, `again` at
`implement` covers `review` and not `land`. A gate that always opens has to be answered whatever
edge follows; one with a `when` or an `x-ofs.openIf` only for an edge whose condition reads it. The
return of a delivery (`x-ofs.deliver.rework`) is not an edge and is not followed. After `again` at
a gate that held such a return, the loop is the whole one, as after a retry ([above](#visits)):
those ways are followed too. A stage the task comes to a second time in one round is held to its limit there: its gate
opens, or the task fails. After the round every limit is as before, and the visits made in it
count. An `again` at another stage's gate during a round starts a new round, of that stage.

The edge taken after the answer carries `atVisitLimit` on its `edge.chosen`: the
answer, the stage that had reached its limit, the visit and the limit. After a
delivery's return no edge is taken, and `gate.resumed` carries it. The
answer is **not** a gate answer of the stage it was shown on: no edge condition
reads it, and it does not make the edge a kickback (decision 339). The
task leaves the gate on the event in the log like any other gate (decision 254),
and a **delegate** may answer it when a rule of the machine's `delegates` covers
the gate name `visit-limit` ([cli.md](cli.md#who-can-answer-a-gate)).

`x-ofs.maxVisits` is never changed by an answer, and no other limit is touched:
`maxAttempts`, `x-ofs.run.retry.maxRuns` and the kickback count are what they
were.

### Running to a checkpoint

An answer at a gate can say **how far the task runs** (`ofs answer <gate> <answer> --to
<target>`, [cli.md](cli.md#how-far-a-task-runs-ofs-answer---to)). The targets:

| Target | The task stops at the end of |
| --- | --- |
| `next` | the next stage that ends and holds no nested stages. For a question a stage asked in the middle of its work, that is the stage that asked |
| the name of a checkpoint | the stage the checkpoint names |
| `pull-request` | the next stage with `x-ofs.deliver` that ends. Offered only by a factory that has such a stage |

A factory names its checkpoints on the blueprint, **in the order a task reaches them**, and marks
the gates an approval may answer ahead of time with the answer it gives there:

```yaml
blueprint:
  x-ofs:
    checkpoints:
      - { name: planned, stage: plan }
      - { name: built, stage: implement }
      - { name: reviewed, stage: review }
  stages:
    implement:
      gates:
        looks_right:
          prompt: Is the change what was asked?
          outputs: "'yes' or 'no'."
          x-ofs:
            answers: ["yes", "no"]
            preApprovable: "yes"
```

**The target has to be ahead.** `ofs answer` follows the blueprint from the gate, in the runtime's
copy of the factory the task runs under, and refuses a target the task would not stop at:

- **The task has not been there.** The target is taken when a way leads to it with this answer, or
  to a checkpoint listed after it, where the task then stops.
- **The task has been there** (its stage has ended before). A way has to lead to it again, and one
  of these has to hold: every way does; or the task goes back to a stage it first came to before
  the target's. The target's own stage, at its own gate, also needs the answer to be in the gate's
  `x-ofs.rework` for the second. Where a worker chooses the edge, an answer in `x-ofs.rework` is
  enough, and so is a target whose stage the task first came to after the gate's.

A stage that asks in the middle of its work has still to end, so it is ahead of that gate.

So `yes` at the gate `looks_right` above does not take `--to built`, in the first round or a later
one: stage `implement` has ended by then. `--to next` stops after the stage that comes next,
whichever it is; it is refused only when no stage can come any more.

**The stop.** At the end of the target's stage, after that stage's own checks and gates and before
its edges, the runtime opens a gate of its own named **`run-to`** on that stage. No turn is made to
open it. It shows the stage's outputs, the approval that brought the task there and the gates that
approval answered on the way. It opens also when an answer at the stage's own gate sends the work
back, before that edge is followed: `continue --to` the same checkpoint, where the rule above takes
it, then does the rework and stops there again. Its answers:

| Answer | What the task does |
| --- | --- |
| `continue` | Goes on to the stage's edges. With `--to` it runs to a new target; without it no target stands any more, and the task stops at the next gate that opens |
| `iterate` | Enters the stage again with the answer's text as a note, which is required, and stops at the same place again. The visit is counted, and allowed past `x-ofs.maxVisits`. It takes no `--to` and no criteria |

The note reaches the stage's prompt like the text of any answer
([Gates](#gates)). A command stage runs its command again and has no turn that could read it. When
the stage holds nested stages, the first of them that is entered gets the note, a review stage too.

**A checkpoint the route does not pass.** The task stops at the first checkpoint it reaches that
the factory lists **at or after** the target. When it meets none of those, it runs on until a gate
that is not answered ahead of time, or to its end. `next` and `pull-request` pass every checkpoint.

**Gates on the way.** While a target stands:

- a gate **without** `x-ofs.preApprovable` stops the task for an answer. An answer there without
  `--to` leaves the target as it is, and the task goes on towards it; one with `--to` replaces it;
- a gate **with** it is answered with the answer it names. `gate.opened` and `gate.answered` are
  written in one step, so the gate is never seen waiting, and a process that dies there leaves
  neither or both. The answer is recorded as the approval's, not a person's: `by: approval`, the
  gate the approval was given at, and the runtime as its actor ([events.md](events.md#how-far-a-task-runs));
- a question a stage asks in the middle of its work, and the `visit-limit` gate, always wait;
- a failed check sends the stage back or fails the task as it does without a target. A task that
  failed or was cancelled keeps its target: after `ofs retry` it goes on towards it.

`ofs validate` refuses a `preApprovable` answer the gate does not allow or that is a rework, and one
on the gate that approves a proof plan or proposed criteria: a person has to read those first.

Only a **person** says how far a task runs: `--to` is refused with `--as`, since it answers gates
that no rule of the delegate may cover. A delegate may answer the `run-to` gate itself when a rule
covers that name.

The target is kept nowhere but in the log (`run-to.ts`): it is what the last `gate.answered` with a
`to` says, until the task stopped there and went on. `ofs show` and the MCP tool `get_task` show it.
The numbers count the approval as one gate answer and leave out the answers it gave on the way:
nobody acted at those gates.

### Rounds

A task that ended can be opened again (`ofs reopen`, [`cli.md`](cli.md)): it stays the same task, and its
next **round** begins at one stage. That stage and every stage that can follow it without going back run
again, with their gates. What the stages before it gave stands, also inside a stage with stages of its own.

A stage whose only way on leads back, as `fix` in a loop `deliver → review → fix → deliver`, is followed
there, so a round that begins at `fix` runs `deliver` and `review` again. A stage that may go on or back, as a
review does, counts for the way on. Its way back may still be taken, as in any round: the stage it leads to
then runs again too, though it was not listed.

A stage that runs again and also leads to the one the round begins at, as `review` leads to `fix` in that
loop, has given what that stage works with. Its outputs, and the proof plan it had approved, stand until it
runs again; its gates ask again. So after a merge a `fix` that proves an approved plan begins with that plan,
and a red/green test the plan names must fail on the commit the round starts from. When the plan does not fit
what is wrong now, begin at the stage that plans.

One event, `task.reopened` ([`events.md`](events.md)), begins the round and holds all it needs, so a
process that stops around it leaves the task in one round or the other. Everything after it belongs to
the round, until the next one. The end of the round before stays in the log as it was.

**What the round is given.** Its agents read, after the request, a section with the reason and what the
round before did, in short: how it ended, its pull request, what the stage that changed the work said, the
findings of its last review and its commits. The request itself does not change.

**The branch.** When the log says that the change landed (a stage's outputs with `result: merged`, a merge
that was recorded or noticed, or a resolution with a commit), the branch is spent. The round then has a new
one, `<branch>-r<round>`, from the newest commit of the branch the change landed on, and its delivery makes
a new pull request. What was not committed in the worktree is first committed to the old branch. The
worktree is made again where `ofs clean` removed it. A round after a change that did not land goes on with
the branch and the pull request the task has. What the log says of a spent branch (its deliveries, reviews
and commits) is no longer read as the task's work. What it landed stays the task's: `ofs qa`, `ofs qa check`
and `--caused-by` take it, whatever became of the round after it. They take the commit of the last round
that landed: when the log names none for that one, there is none, and never that of an earlier round.

**What counts for the round, and what for the task:**

| | Counted |
| --- | --- |
| The limits of visits, of rounds the target caused, and of a command's runs | From the start of the round |
| The number of a visit | On over the whole task, so that no two visits have one number; `towardLimit` says what counts |
| `x-ofs.setup` | Runs again in each round, before its first stage |
| `x-ofs.finally` | Runs at the end of each round |
| How far the task runs (`ofs answer --to`) | Ends with the round it was said in |
| Cost and time | For each round and for the whole task; the time between two rounds is in neither. `ofs show --times` goes from the first event to the last, and has that time as `approval` |
| Finished tasks | Once, by its last end; while a round goes on it is no finished task |

`ofs show` lists the rounds with the end, time, cost and pull request of each (`rounds` with `--json`),
and `ofs log` says where each began.

### States of a task

A factory can sum up its stages in a few named states that a person follows a task by. It names
them on the factory, in the order a task reaches them; the runtime has no state of its own, and a
factory that names none reads everywhere as it did before.

```yaml
x-ofs:
  states:
    - name: Tested
      stages:                       # stages of the blueprint, at any depth
        - build
        - { stage: review, to: [land] }   # it can also ask for changes: only this way counts
    - name: Merged
      stages: [{ stage: land, to: [end] }]
    - name: Done
      marks: [main-checks]          # said from outside the task, by anyone
      personMarks: [tried]          # said by a person, or a delegate with the right
```

A stage with **several ways out** says in `to` which of them mean that its work is good. A review
approves or asks for changes, a landing merges or fails, and the runtime cannot tell which edge is
which, so validation refuses such a stage without `to`. It holds targets of the stage's edges, where
`end` is the end of the scope the stage is in, or the target of `accept` at the
[visit limit](#the-gate-at-a-visit-limit) of one of them. An edge back to the stage itself is no way
out. Two edges to the same target cannot be told apart.

A state is **reached** when all of its parts are green and every state before it is reached. A part
is one of these:

| It is | A stage | A mark |
| --- | --- | --- |
| `green` | the task left it, with its gates answered, by a way out that counts | the last one given is green |
| `running`, `waiting` | the task is at it, or goes to it next; it waits at a gate, for a runner or for a retry | |
| `failed` | the task failed at it, or left it by a way out that does not count | the last one given is red |
| `open` | not come to yet, or the task was cancelled at it, or it ended there without a way out (`ofs run --stage`) and the state names its ways out with `to` | not given yet |
| `not-needed` | the task's route leaves it out: no edge leads to it any more, or the task has ended | |

A part that is not needed does not count, neither as green nor as missing. A state none of whose
parts is needed is never called reached, and holds no later one back.

When the work of a stage is done again, that stage and every stage the task came to after it are open
again, and with them the states they are in. One that the new route leaves out is not needed, also
when it was green before. The marks are taken away with them: they were given to what came of that
work. A task that a person finished by hand (`ofs resolve`) keeps its parts as it
left them.

`ofs show` and `ofs tasks`, the control room's API and the MCP tools say how far a task is
(field `states`). It is read from the task's log (`task-states.ts`) and, for what its route leaves
out, from the edges of the factory version it runs under (`state-routes.ts`). The states are recorded
with the task, in `task.created`, and again by `ofs accept`, so an old task keeps the ones it had. Once
a task of the factory has states, one from before them says in `ofs show` that none are recorded.
[`examples/wait-factory`](../examples/wait-factory/factory.yaml) names three.

For the control room's list this costs no read: the stages and the marks are folded with the rest of
its index. `ofs tasks` and `list_tasks` read the stage events of each task, and the edges of each
factory version once: about 15 ms more for 300 tasks of 15 stage visits each, measured on a laptop.

#### Marks

[`ofs mark`](cli.md#ofs-mark-mark-greenred---commit-sha---task-task----link-url---note-text---factory-f---as-delegate---json)
says that a mark is green or red for a commit. No plugin and no code forge takes part: any CI or
script on this machine can run it.

- **Green** goes to every task of the factory that landed with that commit or an older one, and does
  not have the mark yet. What a task landed is what its log says: a stage that ended with
  `result: merged` and a `commit`, a merge the runtime noticed, or the commit of `ofs resolve`.
  Whether a commit is older is asked of git, in the checkout this machine maps for the repository.
- **Red** goes to the tasks the caller names, and to no task without a name. Finding out which one
  caused it is not the runtime's work. A later green one for a commit that holds the red one's
  takes its place; a green one for an older commit does not.

What was said of a commit is kept, with a task or without (`commit-marks.ts`); `ofs mark` without
arguments lists it. A task's own marks are in its log as `mark.given`.

#### Marking a version done

A person tries a released version and not one task after another. So when a factory has a mark under
`personMarks` and releases a version, its [Inbox](ui/inbox.md#a-version) has one entry for the version,
with the tasks in it that lack such a mark, and
[`ofs done`](cli.md#ofs-done-version---wrong-tasktext----factory-f---as-delegate---json) lists the same.

**A version** is what a task's log says was released: an accepted output with `result: released`, a
`version` and a `commit`, as a landing says `result: merged`. A command stage or an agent can write it;
no plugin and no code forge takes part. A version that was released in no task of the factory is not seen.
Nothing is stored of it, so what waits is read from the logs and from git each time (`versions.ts`).

**A task waits** in a version when all of this holds:

- it completed or failed, and landed a change, as [a green mark](#marks) asks for;
- the version's commit is that of its landed change or a newer one;
- a mark under `personMarks` of its own recorded states is missing, or was given red for a commit the
  version holds.

Only the newest version whose commit this machine's checkout has is shown, one for each checkout. It
holds what the one before it held, so a version nobody answered gives its tasks to the next. The
exception is a release from an older branch: it shows the tasks it holds, and the others are back with
the next version that has them. A version whose commit was not fetched is passed over until it is; git
is asked for it again after 30 seconds.

**What to try** is one line for each task, 120 characters at most. In a factory with a mark under
`personMarks` the prompt of a stage that changes files asks for it, as `try` beside the `outputs` of the
result. It is recorded as `mark.try_suggested` and can never refuse a result. Without one the
line is the first criterion the [proof plan](proof.md) shows with a screenshot or a video, else
the task's first criterion.

**The answer** calls each task done or says what is wrong with it. A task that is done gets every mark
under `personMarks` it lacks, green, for the version's commit. One with a note is opened again with the note as
the reason, as `ofs reopen` does, at the stage that command would choose; it runs when a runner takes it, or with
`ofs resume`. It is all written in one transaction in which each task is looked at once more:

- stopped halfway, nothing was written;
- the same answer again, or from a second window, changes nothing and succeeds;
- an answer that says something else of a task than what was said meanwhile is refused whole.

It is a person's, or a delegate's with the command `mark`, and `reopen` too when something is wrong.

### Context of a stage turn

The prompt holds the task request, the documents attached to the task (see
[Documents of a task](#documents-of-a-task)), the stage description, its `inputs`,
the outputs of earlier stages and the gate answers, the stage prompt, its
`outputs`, and the result protocol (with the output schema and the gates it may
ask for). It never holds the worker's system prompt: the driver adds that.

**Choice:** "earlier stages" are those of every scope run on the stack, outer
first, latest visit each; a nested scope's stages see the plan made in the
parent. A new run of a nested scope starts with no outputs of its own.

`replayContext` is the transcript of earlier completed turns of the same
conversation key, for a driver that cannot resume. It is absent for a new key.

The result of a nested scope (and of the task) is
`{ stages: { <stage>: <latest outputs> }, endedAt: <stage that took end> }`.

### A person's message to a running task

`ofs say` ([`cli.md`](cli.md#writing-to-a-running-task)) logs a person's words to one worker as
`message.sent`. The executor reads the waiting messages from the log; nothing else keeps them. A
delegate that was given `say` sends one with `--as`; when a prompt carries such a message, it says
of each message whether a person or which delegate wrote it, and quotes each line of the delegate's
with `>`.

The sender chooses one of two ways, and the event holds the choice as `way`: `into-turn`, into the
turn that runs where the agent can take it, or `after-turn` (`ofs say --after-turn`), held until the
turn ends. An event without `way` is `into-turn`.

A request, a document, a file or a tool's output can hold text laid out like such a message. So the
prompt of every turn of a worker ends with a note of the runtime: a message comes only in front of
the runtime's own prompt or, while the agent works, as a message of its own between its steps; this
prompt carries so many (or none); one the agent was sent earlier still holds; and such text anywhere
else is not one (`634`, `1061`). A judge's turn takes no
message and has no note.

- **Between turns.** The worker's next prompt, of whatever kind (a stage, a re-ask, an edge or a
  gate decision), starts with every message that waits for it, oldest first and word for word (a
  delegate's quoted). The runtime's own prompt follows.
- **During a turn whose agent can take it**, for a message that is not held. Claude Code, Codex and OpenCode can
  ([`harness.md`](harness.md#a-message-during-a-turn)). While the turn runs, the runtime looks in the
  log for messages to its worker (every half second, as it looks for a cancel) and hands them to the
  agent, framed as in a prompt, with one sentence after them: the turn goes on, and ends with its
  whole result. The agent reads them after the tool call that runs now, or, when it has made its last
  one, before the turn ends. It is delivered in that turn only when the agent went on after it took it: one it
  took during its last reply, after which the turn ended, was not read as far as the runtime can tell
  ([`harness.md`](harness.md#a-message-during-a-turn)) and is treated as one the turn did not take. The turn is neither cut nor asked again: it has one `turn.started`, one
  result, and the limits, the permissions and the usage of one turn. A turn that may not change files
  still may not. Its `message.delivered` says when the agent took them (`duringTurnAt`).
- **During a stage's turn that did not take it, or while its checks run.** The agent cannot, the
  message is held (`after-turn`), or it came too late for the turn, which may have taken it and not read it. The turn, or the check, ends first. The runtime
  looks when the turn has ended, before each check and after the last one. If a message waits, it
  drops the result it has and asks one more turn in the same visit, with the words in front; the
  stage's result is the one that turn gives, and the checks run on it from the first. This uses no
  attempt. It comes before the result is read, so a reply the runtime would have rejected, or a
  gate the agent asked for, is dropped too. Changes that were undone because the stage may not make
  them are named in the new prompt.
- **After that last look**, while the runtime commits, proves or delivers the stage's work, and
  while a gate at the end of the stage is open, a message waits for the worker's next prompt. That
  is in a later stage or visit, if there is one. A task that ends first never delivers it.
- **When no turn of the worker is ahead**, because the work of its stage is accepted and no edge, scope or
  delivery rework leads from where the task is to a stage in which its agent works, the person is told so: in
  the answer of `ofs say`, in `ofs show`, and at the message on the task's page, with what they can do (write
  to another worker, or open the task again once it has ended). The message is logged and waits: opened again
  at a stage of that worker, the task gives it with that worker's first prompt. A way that is seldom
  taken counts as ahead, and so does every scope the task is in for the worker that drives it, which may be
  asked at any edge or gate (`src/exec/message-ahead.ts`).
- **A visit without a turn** (a review the risk tier skipped) gets no extra turn for a message.

A message is for the worker, not for one session: when a stage with `x-ofs.session: fresh` has
ended, a message sent to its conversation goes to that worker's next one.

`message.delivered` is committed with the turn that carried the words, in its prompt or while it ran. A message
the agent took too late to read gets none for that turn.
Until then only the runner's record of the turn that runs says that the agent has them (`messages` of
its row in `live_turns`, their ids; [events.md](events.md#the-turn-a-runner-is-running-now)): the
task's page reads it to say "Received".
After a crash before that commit the same turn is asked again with the words in its prompt; after it
they are not sent again. So the
log counts each message as delivered once, although an agent whose turn died may have read it before.

## Poll triggers

A task usually starts when a person or an agent starts it. A **poll trigger** starts work that
arrives by itself: `ofs start` runs a command on a schedule, the command lists items (open issues
with a label, pull requests to review), and each new item becomes one task, once
([`examples/poll-factory`](../examples/poll-factory)). One that starts work when a change has landed
is in [`guarantees.md`](guarantees.md#after-a-landing).

A poll trigger is an automation (`automations/<name>/automation.md`) with a trigger of
`provider: schedule` and, in the automation's own `x-ofs`, `poll`:

```yaml
---
triggers:
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "*/15 * * * *"
x-ofs:
  poll:
    run: node inbox/list.mjs   # required, or `watch` (improve.md) or `landed` (review.md) in its place
    timeoutSeconds: 60         # default 120
    maxItems: 10               # default 20
    # maxOpen: 1               # optional: most tasks of this automation open at once
    # urgent: true             # optional: its tasks go first, "Tasks that go first" below
    # claim: node inbox/claim.mjs   # optional: "Work sources and the claim" below
---
An issue of the tracker is labelled ready. Make the change it asks for.
```

**What is polled.** An automation with `x-ofs.poll` (and not `enabled: false`; one that says it is a
loop, `x-ofs.loop`, only with `enabled: true`). With `watch` in place of `run` it looks for a problem that
repeats in the factory's own log and runs no command: [improve.md](improve.md#loops-that-start-tasks). With
`landed` it has merged changes checked: [review.md](review.md#the-loop-that-checks-what-landed). One with a schedule
and no poll [starts one task](#schedules-that-start-a-task) instead; event triggers and webhooks are
validated and never fired. Only `ofs start` polls: `ofs run`, `ofs resume` and the MCP server never
run a poll command.

**The schedule** is the `cron` of each schedule trigger, read in UTC: five fields (minute, hour,
day of the month, month, day of the week) with numbers, `*`, lists, ranges and steps, or
`@hourly`, `@daily` and `@weekly`. When both day fields are restricted, a day matching either
one is due, as in cron. With several schedule triggers the poll is due at the first of them. A
cron this runtime cannot read (`@every 1h`, `@monthly`, names such as `JAN`, a value out of
range, a date that never comes) is an error of `ofs validate`
(`automations/poll-cron-unreadable`), as are a poll with nothing to list items from
(`automations/poll-without-command`) and one without a schedule trigger
(`automations/poll-without-schedule`); see [validation.md](validation.md). The cron code is
reported also for a cron the spec's own pattern refuses (four fields), beside the schema's
error. The runtime reads `poll` and `loop` in an automation's `x-ofs`: any other key does nothing, and
`ofs validate` warns of it (`automations/unknown-setting`).

**When it runs.** On the runtime's clock, the same clock the event times and the waits of
[a command stage](#running-a-command-again-later) use, which a test replaces. The first time
`ofs start` sees a trigger it records that time (`trigger_armed`), and the trigger is first due
at the next time of its schedule after it. After that it is due at the next time after its last
poll. A poll that was due while no runtime ran is run **once** when `ofs start` starts, not once
per missed time. A poll that `ofs start` finds switched off in its file, or gone, is forgotten, and so is one that is
switched on from [the control room](ui/automations.md#what-it-does): it is then counted from when `ofs start` sees it
on, and no time that passed meanwhile is made up. One that is switched off and on again by hand while nothing
read the files is as one that was on all the time. One poll of an automation runs at a time; polls run beside the tasks and hold
no run slot. The factory's automations are read again at most once a minute of that clock.

**The command** runs like a command stage's: the machine's shell, the folder the factory's files
are read from as its directory, and the cleaned command environment. For a factory read from
the working tree that is its registered folder; for one read from a branch it is the copy of
the branch's commit, never the working tree, so a script there that nobody committed does not
run. The poll reads its trigger from that same copy, holds it until the command ends, and
creates its tasks on that commit
([config.md](config.md)), with nothing of a task. Its output is data and never an instruction:
only the fields below are read from it. It prints one JSON object per line on standard output:

| Field | |
| --- | --- |
| `key` | Required, a non-empty string of at most 256 characters: what the item is (an issue number, a pull request's URL). A key starts a task **once ever** for that automation of that factory. |
| `request` | Required, a non-empty string. The task's request is the automation's own text (its body), a blank line, then this. |
| `title` | Optional, a string: the item's title in its source. It is the task's name, unchanged, when it is one line of at most 256 characters and not blank. Otherwise the name is derived from `request` above, without the automation's text, as [`ofs run`](cli.md#ofs-run-request---factory-f---stage-s---risk-lowmediumhigh---effort-l---criteria-file---name-n---ticket-k---onto-t---branch-b---lands-in-b---caused-by-t---attach-file---detach---json) does. |
| `ticket` | Optional: the task's ticket key, as with `ofs run --ticket`. |
| `criteria` | Optional, a list of strings: the task's acceptance criteria, as with `start_task`'s `criteria`; an entry that is itself a list becomes its items ([review.md](review.md#a-list-in-one-entry)). |

Blank lines are left out. A key listed twice in one poll is one item.

**A poll that fails** — a non-zero exit, a timeout, more than a million characters of output, or
one line that is not a valid item — starts nothing, not even the valid items of the same
listing, is logged with the reason and the tail of its output, and is tried again at the next
due time. No item of a failed poll is marked seen. Its record still counts what it listed: the
valid items it printed (also those after a line that is not one; the reason names the first
such line) and how many of them were new.

**A poll that lists nothing can say why.** What its command wrote to standard error is kept in the
poll's record as `output`, its last 4,000 characters, and shown in the control room's history of the
polls. What a poll wrote there that listed an item is not kept: the item says what it is about.

**What a poll starts.** The items whose key no task of the automation carries yet are new. Each
new one is started as `ofs run --detach` starts a task: created `queued` at the blueprint's
start (or at the automation's `stage`), through the same checks, and picked up by `ofs start`
within the limit of tasks at once. At most `maxItems` start in one poll, and with `maxOpen` no more than
leave that many tasks of the automation open (not completed, failed or cancelled); the other new items
are logged as **held** and, not being seen, start at a later poll. An item the factory refuses
(no `criteria` where the factory requires them, a ticket key that is not valid, an entry stage
it does not have) starts nothing, is logged with its key and the reason, is not marked seen, and
is logged again only when its reason changes. The reason each item still refused was last logged
with is kept beside the poll log, one row per item (`trigger_refusals`), apart from the records'
lifetime: the row stays until the item's key starts a task, also while listings leave the item
out. Each poll, the first one of an `ofs start` process included, looks up only the keys it
lists, so that read grows with the listing, not with the number of polls behind it. A store
written before this table has its rows filled once from its poll records when a runtime first
opens it to write.

**Tasks that go first.** With `urgent: true` (a boolean, default `false`; anything else is an
error of `ofs validate`) the tasks the trigger starts go first: such a task gets the next free
run slot before every ordinary task of every factory that shares its slots, whichever process asks
(`ofs start`, `ofs run`, `ofs resume`), or at once one of those
[its factory keeps for repairs](queue.md#pauses-and-slots), and its commands get the next free units of the work
pool. Nothing that runs is stopped. Of two such tasks the one that began to wait first gets the
slot, and in the pool they take turns as others do. What it can and cannot do to the other tasks is in [work-pool.md](work-pool.md#a-task-that-goes-first). It is
for work that others wait for, such as mending a branch no change can land on. The setting is
read when a task is created and recorded on it (`trigger.urgent`), so a later edit changes no
task that exists. Only the automation's file sets it: `ofs run` and `start_task` have no such
option, and nothing an item, a request or a stage's output says is read for it.

**What is recorded.** Which keys have started a task is read from the tasks: a task a
trigger started records `trigger: { automation, key }` on its `task.created`
([events.md](events.md)), which its row holds too, and `ofs show` and `ofs log` name both ([cli.md](cli.md)). Every poll
goes into the factory's **poll log**, a table of the state store beside the event log
(`trigger_polls`; a record is never changed), with its automation, its start time, `result`
(`ok` or `failed`), the `reason` of a failed one, its `exitCode`, how many `items` it listed, how
many were `new`, the tasks it `started` with their keys, the keys it `held`, the `output` of a poll that listed nothing (below), the items it
`refused` with their reasons, and for a trigger with a claim the items it `skipped` because
another runtime holds them and what it did for the `claims` of its own tasks
([below](#work-sources-and-the-claim)). The poll log holds no state of a task and nothing is rebuilt from
it; a store written by an earlier version has none, and reads as one without polls.

**How long a poll's record is kept.** A poll's record is working data
([principles.md](principles.md)): it is kept **30 days**, and the last **50** polls of each
automation are kept whatever their age, so a trigger that polls rarely keeps its recent history.
When the runtime records a poll it removes, in the same transaction, the records of that
automation that are both older than the kept days and not among its last kept polls; no command
has to be run. Neither number is a setting, and `ofs doctor` names both. Nothing else is removed: no
task, no event, no key. Which keys have started a task does not depend on these records: it is
read from the tasks, so a key whose poll's record is gone still starts no second task.

`ofs start` prints one line per poll:

```console
poll poll-factory/issues: 2 items, 2 new; started t-k3m9qa (issue-1), t-x7cw2p (issue-2)
poll poll-factory/issues failed: the command exited with code 3; nothing started, polled again at its next due time
```

**Seeing the triggers.** `ofs triggers` lists each poll trigger, and each schedule that starts a
task, with its schedule, its last run and when it is next due, and `ofs triggers <automation>` the
last runs of one, newest first
([cli.md](cli.md#ofs-triggers-automation---factory-f---limit-n---failed---json)); the control room shows
the same on the factory's page ([ui.md](ui.md)). Both read the poll log, `trigger_armed` and
`trigger_schedules` read-only and never poll. The next due time they give is the one the scheduler above computes:
for a poll, the first time of the schedule after the later of the last poll and when the trigger was
armed; for a schedule that starts a task, the first one after the moment it is
[counted from](#schedules-that-start-a-task) (`trigger_schedules`). One that `ofs start` has not seen
yet is counted from now. It holds only while an `ofs start` process
runs; without one they say that no trigger fires, and give no due time.

## Schedules that start a task

An automation with a schedule and no `x-ofs.poll` starts **one task** at each time of its schedule,
with its text as the request and its `stage` as the entry stage. Without a `stage` it starts
at the blueprint's start, or, in a factory with `x-ofs.request.criteria: proposed`, at the stage that
proposes the criteria:

```yaml
---
stage: implement
triggers:
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "0 3 * * 1"
---
Update the dependencies and make the tests pass.
```

**It starts paid work without a person.** Only `ofs start` fires a schedule. To stop it:

- `enabled: false` in the automation's file switches that automation off; the runner reads the files
  again at most once a minute.
- [`ofs stop`](cli.md) ends the runner, and with it every schedule and poll of the machine.
- [`ofs cancel <task>`](cli.md) ends a task that was started.

**Before you upgrade:** an earlier version loaded such an automation and never fired it. Now it
fires. Before the runner is started on the new version, read the files in `automations/` of each
registered factory and write `enabled: false` in every one that should not start work. The new
version's `ofs triggers` lists those that fire by themselves, also while the old runner is on; an earlier
version's lists only the polls.

**When it is due.** The schedule is read in UTC, as a poll's. It is counted from when a runner first
sees it as it is written, so a schedule that is new, edited or switched on again is first due at its
next time and never for one that has passed. Times missed while no runner was on start one late task
when a runner starts, not one each. The runner takes the time in the same transaction that creates
the task, so a time starts at most one task, also when the runner is started again or two run. With a
`cron` this runtime cannot read, none of the automation's schedules fires, and `ofs validate` warns
(`automations/schedule-cron-unreadable`).

**What starts.** The task is created `queued` through the same checks as `ofs run --detach` and runs
within the limit of tasks at once. A start that is refused (the factory requires acceptance criteria,
which an automation cannot give; it has them proposed, and the automation names another stage than the one
that proposes them; the file has no text; the stage is not there) starts nothing, is
recorded with its reason, and is tried again at the next time. A schedule does not look at whether
its last task has ended. What the file says of a `worker`, a `model` or a `harness` is not applied.

**What is recorded.** `trigger: { automation, key, by: "schedule" }` on the task's `task.created`,
where `key` is the time that was due; the actor is the runtime. The start is also a record of the
[poll log](#poll-triggers), with `ran: "task"`, kept as long as a poll's.

### Running an automation now

[`ofs triggers run <automation>`](cli.md#ofs-triggers-run-automation---factory-f---json), and **Run now** or **Poll now** on the control room's
[Automations page](ui/automations.md), run any automation once: a poll polls, any other starts its one
task. It works for one with `enabled: false` too, because a person asked.

The request is kept in the factory's state (`trigger_asks`) and the runner takes it at its next look.
Without a runner nothing starts until one is on, which the command and the page say. One request
waits for each automation: asking again before it is taken changes nothing. Only a request the
runner would refuse, an agent's for an automation that was switched off meanwhile, gives way to a person's:
it is recorded as refused. A request for a task that the factory would refuse, such as one at a stage it may not start
at, is refused when it is made. A request cannot be taken back; the task it starts can be cancelled.

Who asked is recorded: as the actor of the task's `task.created` (with
`trigger: { automation, key, by: "asked" }`, where `key` is when it was asked for), and as `asked` in
the poll log. The tasks of a poll that was asked for have the poll as their actor, as every poll's. An
agent may ask, as it may start a task with `ofs run`, and is recorded as an agent; an automation that
its file switches off it may not run.

## Work sources and the claim

A **work source** is where the items a poll trigger starts tasks for come from: the issues of a
tracker, the pull requests of a forge. The runtime knows no tracker and no forge. A source is
commands of the factory's own files, each run like the poll's `run` and answering in JSON on
standard output, so a second kind of source is another set of scripts and no change of the
runtime ([`examples/claim-factory`](../examples/claim-factory) holds the one for GitHub issues):

| What a source does | How |
| --- | --- |
| It **lists** its items | `x-ofs.poll.run` ([above](#poll-triggers)): `key`, `request`, `title`, `ticket`, `criteria`. An item's `ticket` is its task's ticket, and the request carries the item's link |
| It **claims** one item for one runtime, and **renews** that claim | `x-ofs.poll.claim`, run with `OFS_CLAIM_ACTION=claim`. Optional |
| It is **told the end** of the item's task, and releases the claim or writes the outcome back | The same command, run with `OFS_CLAIM_ACTION=end` |

**Why a claim.** Several people may each run a runtime on their own machine against one
repository ([`design/direction.md`](design/direction.md)). "A key starts a task once" is read
from one machine's event log, so two runtimes that poll the same issues each start every one of
them. With a claim, a runtime first writes into the source that the item is its own, where the
other runtimes read it, and only the one the source names as the holder starts a task.

```yaml
x-ofs:
  poll:
    run: node source/list.mjs
    claim: node source/claim.mjs   # optional; without it nothing is claimed
    # or, to say how long a claim stands:
    # claim:
    #   run: node source/claim.mjs
    #   leaseSeconds: 86400        # the default: 24 hours; at least 60
```

**Off unless a factory turns it on.** A trigger without `claim` is polled exactly as before: no
claim command runs, no variable is added to the list command, the task's branch and its record
are what they were. A claim writes into a tracker other people read, with nobody at the
keyboard; the line in the factory's files is where a person said so.

**A claim is a lease.** It stands for `leaseSeconds` after it was last made, and the runtime that
holds it makes it again at every poll while the item's task has not ended. So a claim whose
runtime is up never runs out, however long its task waits at a gate, and a claim whose runtime
is gone runs out by itself: nobody holds an item forever by not answering. The default is 24
hours because the lease is counted only while the holder's runtime is *down*: it is how long a
machine may be closed (a night, a day off) before its items are another runtime's to take. A
shorter lease hands work over sooner and takes it from a laptop that was shut for lunch. A lease
should be several times the trigger's schedule: it is renewed only at a poll.

**The claim command** runs in the folder and on the commit the poll's `run` ran in, with the same
timeout and the cleaned command environment, plus:

| Variable | Value |
| --- | --- |
| `OFS_CLAIM_ACTION` | `claim` or `end` |
| `OFS_CLAIMANT` | Who claims: `<name>/<word>`. The name is the person's on this machine, as the events record it (`OFS_ACTOR`, else `actor.name` of the machine config, else the operating system's user name). The word (`r-k3m9qa`) is made once and kept with the factory's state: it tells two runtimes of one name, or of one account, apart. The list command of a trigger with a claim is given this variable too |
| `OFS_CLAIM_LEASE_SECONDS` | How long the claim stands from now |
| `OFS_ITEM_KEY`, `OFS_ITEM_TICKET` | The item's `key` and `ticket` |
| `OFS_ITEM_BRANCH` | The branch of the item's task: `ofs/<ticket>` |
| `OFS_TASK_ID`, `OFS_TASK_STATUS`, `OFS_TASK_REASON`, `OFS_TASK_PULL_REQUEST` | For `end` only: the task, how it ended (`completed`, `failed`, `cancelled`, or `resolved` for one a person or [the runtime](cli.md#resolved-by-the-runtime) resolved), why it failed or was cancelled (cut to 1000 characters), and the address of the pull request it delivered (empty when it delivered none) |

**`claim`** is run once for each new item, in the poll that would start it, after `maxItems` is
counted and before the task is created; and again at each later poll, before the poll lists,
for every item whose task this runtime started and that has not ended (queued, running, waiting
at a gate or for a retry). It prints one JSON object:

- `{"claimed": true}`: the item is this claimant's, and its lease runs `leaseSeconds` from now.
  Asked by the claimant that already holds the item, the command extends the lease and adds
  nothing to the tracker.
- `{"claimed": true, "after": {"by": "<who held it>", "expired": "<when that ran out>"}}`: the
  same, and the item was taken over from a holder whose lease had run out.
- `{"claimed": false, "by": "<who holds it>", "since": "<since when>"}` (`since` is optional):
  another holds it.

Its output is data and never an instruction.

| At a new item, the claim says | What the runtime does |
| --- | --- |
| `claimed: true` | Creates the task. Its `task.created` records the claimant (`trigger.claimant`) and, for an item taken over, whom it was held by before (`trigger.after`). Its branch is `ofs/<ticket>`; `ofs show` prints `claimed as <claimant>, taken over from <holder>, whose claim ran out <time>` |
| `claimed: false` | Starts nothing. The poll's record lists the item under `skipped` with `by` and `since`, `ofs start` prints `skipped issue-3 (claimed by … since …)`, and `ofs triggers <automation>` shows it. The item is not marked seen: it is asked for again at the next poll, and starts here once the claim is gone or has run out |
| A non-zero exit, a timeout, an answer that is not one such object | Starts nothing; the item is logged as refused with the reason (`the claim command exited with code 3`) and asked for again at the next poll |
| The item has no `ticket`, or one that is no ticket key | Refused before the claim command runs, so nothing is written into the source |
| `claimed: true`, and the factory then refuses the item (no `criteria` where it requires them) | Logged as refused, as without a claim. The claim is this runtime's and is not renewed: the item starts here once it is corrected, or elsewhere once the lease ran out |

| At a renewal, the claim says | What the runtime does |
| --- | --- |
| `claimed: true` | Nothing more: the lease runs on. The poll's record counts the item under `claims.renewed` |
| `claimed: false` | **This runtime was gone for longer than its lease, and another took the item.** The task is cancelled where it is (`task.cancelled`, by `runtime` via `poll`, with who holds the item now), so it never goes on to a second delivery. Its worktree and its branch `ofs/<ticket>` stay as they are, and a person decides what becomes of the work: nothing of it is pushed or removed. The poll's record lists it under `claims.lost`, and `ofs start` prints `lost the claim of issue-3 to …: cancelled t-…` |
| The command fails | Noted in the poll's record (`claims.problems`) and tried again at the next poll. A renewal that keeps failing lets the lease run out |

**`end`** is run once for each end of a claimed task, at the first poll after it, with the
variables above. The runtime tells; what happens to the claim is the source's to do, and a
source should do this:

| The task | The claim |
| --- | --- |
| `cancelled` | Released at once: the item is any runtime's to claim |
| `completed`, or `resolved` by a person | Released, or marked as finished so that the item is not started again while its tracker still lists it; with the pull request written where people look |
| `failed` | **Kept.** The runtime does not renew the claim of a failed task, so the lease runs out `leaseSeconds` after it was last made, and until then the item is its owner's to `ofs retry`. A retried task has not ended, and is renewed again; if its lease ran out meanwhile and another runtime took the item, its next renewal cancels it, as above |

A task that is retried and ends again is told again. An `end` that fails is noted
(`claims.problems`) and told again at the next poll; nothing is printed by it that the runtime
reads. Both `claim` at a renewal and `end` run at a poll, so a release reaches the tracker at
the trigger's next due time and not at the moment the task ends.

A skipped item has no task, so it is in no task's events: the poll log is where it is recorded.

**Whose clock.** The runtime measures no lease: it tells the command a duration, and the source
decides when a claim has run out, on the tracker's own times where the tracker has them (for
GitHub issues, the times GitHub gives the claim's comment). Two machines whose clocks disagree
then agree on every claim. A source that can only use the machine's clock hands an item over
early, or late, by the difference between the clocks; with a lease of a day that is noise, and
it is one more reason not to set a lease of a minute.

**What a claim guarantees is the source's to say.** The runtime starts a task for whatever the
command answers `claimed: true` to. Whether two runtimes can both be told that depends on what
the tracker can do; the claim on GitHub issues cannot rule it out
([`examples/claim-factory/README.md`](../examples/claim-factory/README.md)). So there is a
second guard that needs nothing of the tracker:

**One branch per item.** A task started under a claim is on `ofs/<ticket>`, with no task id in
the name, so every runtime that starts a task for the item pushes the same ref. The delivery
never forces a push ([`delivery.md`](delivery.md#the-push)): the first runtime's push creates the
branch, and the second one's is refused as not fast-forward (`remote-moved`), so one item never
has two pull requests. This guard acts at the delivery: the second runtime's work is lost, not
prevented. A push of the *same* commit by two runtimes is not refused by any forge, which is why
the branch is not pushed when the task starts.

The same guard meets a take-over. If the runtime that was gone had already pushed
`ofs/<ticket>`, the new holder's delivery is refused, every time: a person deletes or renames
that branch on the remote, or finishes the work from it. And a returning holder whose task was
running when the item was taken is cancelled only at its next poll; a delivery it makes before
that is the first push, and the new holder's is then the one refused. So it is with a cancelled task
that is retried while another runtime holds its item: only a poll renews a claim, and with no runner
alive `ofs retry` runs the task itself, which can deliver before any poll cancels it again. Of the two
deliveries, the one that pushes second is refused.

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
- A turn refused because the agent has reached a usage limit is none of these
  errors: the task waits (the next section).
- A git lock file the runtime cannot tell to be dead fails the task instead
  ([Git locks](#git-locks)).

### A runner that takes over

`ofs start --take-over` ([cli.md](cli.md#moving-to-a-new-build-ofs-start---take-over)) moves the
tasks to a runner of another build, or of the same, while steps run. In one transaction of
`runtime.db` the new process gets the runner's lock, and the old one is asked to stop after its
running steps. It keeps a row of its own beside the lock, with its heartbeat, until it has exited.

- **The old runner** is asked what `ofs stop` asks. It ends the steps it is in, commits them, gives
  up the tasks and exits. A step is what one commit closes, such as an agent's turn, a check or a
  command stage. A benchmark's trial is cut before its next step, as by `ofs stop`, and the new
  runner runs that trial again.
- **The new runner** needs no word from the old one for a task. The lease keeps every task with one
  runner and is given up when the step has ended, so the next step starts at the new runner's next
  look, when a run slot is free. Each task keeps the factory files it started with.
- **What has no lease** is the polls and schedules, benchmark runs, deliveries to plugins, the search
  for landed work and the upkeep. The new runner begins none of it until the old one's loop has ended
  and has written down what of it still runs there. A poll or a benchmark run named there waits until
  it has ended; the others go on in the new runner. The deliveries, the search and the upkeep wait
  together for the last of theirs.
- **The limits** hold for the two together, without a share for either. The run slots
  (`limits.parallelRuns`, and a factory's own number or its share) and the work pool are rows of `runtime.db` that every
  process of the home counts.
- **The queue.** A queued task is started in the one transaction that creates its task, and only while the
  queue still has it waiting, so of two runners one starts it ([queue.md](queue.md#which-task-starts)). A pause and
  the state of each task are in the store and hold for the new one.
- **When the old runner dies**, the leases of its tasks run out and the new one takes them over, as
  after any runner that died. **When the new one dies** while the old one still has steps, the old one
  takes the lock back and starts steps again: once the new one's process is gone and its last
  heartbeat is a minute old. If its own last step ends before that minute is over, it waits for it,
  also when another program gets the id of the process it saw gone.
  What it still does beside its tasks from before is not begun a second time. A new runner that ends
  with an error counts as one that died, without that minute; one that ended as it should gave the lock back, and the old
  one then ends its steps and exits. Nor does the old one start again when somebody asked it or the
  new one to stop: with `ofs stop`, or with Ctrl-C. An `ofs start` in that minute needs no
  `--take-over`, and becomes the runner in place of the one that died.
- **When a runner is silent**, its process being there with a heartbeat over a minute old, it is not
  taken for gone: after a sleep it goes on where it was. A start waits for its next heartbeat, for
  the time of two (half a minute). Then it is a live runner like any other; if none comes, the start
  is refused. So two runners never both start steps. When a process that hangs keeps `runtime.db`
  locked, a start waits for the lock within the same time and is then refused with code 2 too. Only when the process with its id began after
  its last heartbeat (another program has the id by now) is the runner gone. A runner that is
  silent while it hands over is still asked by `ofs stop`, and the new one does not wait for what it
  does beside its tasks.
- **It is refused**, before anything is written, when the two builds have different formats of the
  state store or of the events: the new build would change the store under the old runner. So it is
  when their `BESIDE_FORMAT` differs ([`runtime-tables.ts`](../src/runtime/runtime-tables.ts)): one
  number for the tables of `runtime.db` both use (slots, waiters, the work pool, the lock), for who may take a slot and for how
  long a heartbeat and a lease hold. Each runner writes all three down when it starts; one that did
  not is of an older build and is refused too. A plain `ofs start` beside a runner that still hands over is held to the same.
- **The record.** `runner.handover` ([events.md](events.md#runners)) goes into the log of each task
  that the old runner worked on or that was `running`, with both versions. When no task was at work,
  no log has it. The version is the package's, so two builds of one version read the same. An old
  runner that starts steps again writes one more, with `died`, from the runner that died to itself.

### An agent at its usage limit

An agent that has used up its plan, or was asked too often, refuses every turn until
its limit resets. How the driver tells that from another failure is in
[harness.md](harness.md#usage-limits); an agent whose refusal it does not understand
fails as in the section above.

**The task waits.** Its status becomes `waiting_retry`, as for a command stage that is
run again later: it holds no run slot and no lease, and nothing of it runs. The position stays, so
no attempt and no visit is used, and the turn is asked again later under its number, in the
conversation it had. `turn.limited` records it ([events.md](events.md)). `ofs show`,
`ofs tasks`, the task's page and the Dashboard say one line: which agent has reached
which limit, and until when, in the local time of the machine.

**One wait for all.** The limit belongs to the agent and its sign-in, not to a task, so
it is one row of `agent_limits` in `$OFS_HOME/runtime.db`, for every factory of the
machine. While it stands:

- A task whose next turn needs that agent is not asked; it waits too, with a `turn.limited`
  that says `refused: false`. So do the turns of the foreman and of a gate's judge.
- A review goes to another reviewer of its role that is free, and waits only when every one
  is at a limit; then the first that is free goes on
  ([review.md](review.md#reviewers-take-turns)).
- Work for another agent goes on, and so do checks, commands and landings.
- One minute after the time the agent gave, **one** task tries. As soon as the agent
  calls a tool, sends words of a thought or answers, the row is gone and the others follow. When it refuses again, all
  wait for the new time.
- When the agent gave no time, one task tries after 5 minutes, then after 10, 20, 40
  and then every 60. A time in the past or more than 35 days away counts as none.
- A try whose runner died keeps the others waiting for 10 minutes; then another task
  tries.

The row outlives the runner: one that starts in the middle of a wait waits until the
same time. `ofs start --drain` ends while tasks only wait.

**A person can end it.** `ofs retry <task>` has the task ask at once, whatever limit
stands. Taken, the others follow. Refused, the task waits again, and all of them until the time
the agent now gives; when it gives none, the time they had stays. A retry from before the limit
was met does not count: that task waits like the others. `ofs cancel` works as on any task.

A model role with nothing to wait for does without: the title of a task is not written
(`title.failed`), and one started with `--branch auto` begins from the factory's branch
([delivery.md](delivery.md#a-branch-chosen-by-a-model)). A benchmark's trial is cut and run again when the limit is over
([measure.md](measure.md#a-queued-run)).

**Whose limit.** Two sign-ins of one agent are told apart by the folder variable the agent keeps
them under (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `XDG_DATA_HOME`; none is known for
Antigravity), and for OpenCode by the provider in the model's name. The runtime reads no
sign-in to find out, so two accounts used one after the other in one folder count as one. A
limit of one model counts for the agent: its other models wait with it. Antigravity has two
quotas, so its Gemini models and its Claude and GPT models wait apart.

### An agent for attended work only

The sign-in of some agents is for work a person asks for. Of the presets that is Antigravity's
([harness.md](harness.md#googles-terms-and-when-to-use-an-api-key)). It is a fact of the preset and
no key of any config. It does not hold where one of the agent's API keys reaches it (for
Antigravity `GEMINI_API_KEY` or `GOOGLE_API_KEY`, kept with `stripEnv: false` or written in
`$OFS_HOME/.env`): then the person pays by key.

**Which tasks nobody attends.** The `actor` of `task.created` says it
([events.md](events.md#who-caused-an-event)): the runtime itself, for a schedule or a poll, or an
agent or a command that the runtime runs for another task. A schedule that a person runs now starts a task of that
person; the tasks of a poll have the poll as their actor also when a person asked for it. A task
that a person, or an agent session of theirs, started is attended to its end. Any other is
attended from the moment a person answers one of its gates. An answer by a delegate, which can be an
agent with nobody there, one by a command of a task, one by the gate's own policy, a retry and a
message do not count. An answer in a log from before the `actor` was recorded counts as a person's,
unless its `by` is `delegate`.

**Another agent does the work.** On a task nobody attends the role's `candidates` in the machine
config are tried in their order, and the first that may do the work gets the turns of that worker.
A reviewer is the most independent of the entries that are left, and equal ones take turns
([review.md](review.md#the-most-independent-reviewer)). The log says who was passed over, why, and
who works instead, with `agent.passed_over` ([events.md](events.md#agent-turns)). The task's title
is written by another agent of the factory, or not at all.

**No other agent is named.** The turn does not start, and no attempt is used. The task keeps its
status and is held: `ofs show`, the runner's output and the task's page say which worker has no
agent and what to add to the config. The roles are read again each time the runner looks at the
task, which it does about once a minute, so the task goes on by itself once the config names an
agent. `ofs start --drain` ends while tasks are only held. `ofs doctor` and `ofs validate` warn of
it before any task, when an automation of the factory is on (`harness/attended-only`).

A gate's judge on such an agent is not asked, which decides for a person ([autonomy.md](autonomy.md)).
On a machine where no worker, no role and not the default harness reaches such an agent, none of
this applies.

### Git locks

A `git` that is killed leaves its lock file behind (`index.lock`, `HEAD.lock`, a
branch's `.lock`, `config.lock`, `packed-refs.lock`), and every later command
that needs the lock fails. When a git command the runtime runs for a task meets
one, the runtime looks at the file four times a second until it is gone or can
be told to be dead; a dead one is removed, and the command is run again
(`src/registry/git-locks.ts`, 619, 620):

| The lock | It is dead when all of these hold |
| --- | --- |
| `index.lock` of the task's own worktree | It belongs to this user and has not changed for 3 seconds; no process has it open; no `git` runs in that worktree or its git directory |
| Every other lock: `HEAD.lock`, and what is in the checkout that tasks and people share | It belongs to this user and has not changed for 30 seconds; no process has it open; no `git` runs in any worktree of the repository, nor in a folder that is in no known repository |

A `git` whose folder the system does not show counts in both rows. Git's own
daemons (`fsmonitor--daemon`, `credential-cache--daemon`) do not count: they take
none of these locks. The processes are read from `/proc` on Linux and with `ps`
and `lsof` on macOS. Other systems, Windows among them, do not show them, so
there the runtime removes no lock file; only git's mark `initializing` (below) goes
there too, on a worktree that has its index.

- **The log.** Each removal is a `workspace.lock_removed` event with the file and
  the reason, in a transaction of its own right before the file is removed. A
  runner killed between the two leaves the file, and the next one writes a second
  event. A runner that lost the task's lease removes nothing.
- **A lock that stays.** After 120 seconds the step ends and the task fails, with
  a reason that names the file, how long ago it changed, why it was not removed
  and what to do. The work stays in the worktree, and `ofs retry` goes on from the
  same step. Locks that keep coming back end the step in the same way, with the
  last one named. A cancel or `ofs stop --now` ends the wait at once.
- **Where.** The commit after a stage, which starts again from its look at the
  worktree, so what somebody else committed meanwhile is not committed twice; the
  guard of a turn that may not change files; the move of the branch to the
  sync's merge; adding the worktree, which waits between two of its turns in the
  repository and holds up no other task. The sync's fetch and merge write no ref
  and no index.
- **When a task goes on.** The dead `index.lock` and `HEAD.lock` of its worktree
  are removed before its agent works, with one look and no wait. Only when nothing
  but a `git` whose folder is not shown or no longer exists keeps one does the
  runtime look again, up to four times in about a second for both files together: on
  Linux a `git` that is just ending has lost its folder already. A lock that is not
  known to be dead then stays, and the runtime's command that needs it waits
  (859). A worktree whose
  `git worktree add` was killed half way is finished first: git marks it as
  `initializing` until it is done and writes its index last, so without an index
  its files are written again. Otherwise the missing files would be committed as
  deleted. When the command was killed before it wrote any file, the worktree's
  folder is empty or holds only `.git`, and the worktree is made again
  (`src/registry/half-worktree.ts`, 623). Writing the files, and making
  again a worktree git has on record, first wait until no `git` runs that counts
  for a shared lock, for 120 seconds at most; then the task fails with what to
  delete. A folder with other files in it
  that is no worktree is never touched.

What the runtime runs for no task removes no lock: `ofs clean` reports git's
message, and the fetch of target branches is tried again at its interval.

## Options for measurement

- `ExecutorOptions.stopAfterStage`: the task completes as soon as that stage is done (after
  its checks and gates, before its edges), with `{ stages: { <stage>: <outputs> }, endedAt: <stage> }`
  as its result. Benchmarks that target one stage use it with `createTask(request, { entryStage })`.
- `Store.open(factory, { area: 'bench' })`: a separate database, blobs and workspaces under
  `factories/<id>/bench/`, so benchmark trials never show in the factory's task list or gate
  inbox. See [`measure.md`](measure.md).

## Interventions

- `cancelTask(store, task, { by, channel, reason })`: any unfinished task. It
  only writes `task.cancelled`; what a runner working on the task does about it
  is under [A cancel while a runner works](#a-cancel-while-a-runner-works).
- `retryTask(store, task, { by, channel, note })`: a failed or a cancelled task.
  A failed one continues from the failed step: attempts start again at 1, so a stage gets
  `maxAttempts + 1` more turns (the first carries the feedback it would have got
  next), and a stage that hit its visit limit may be
  entered once more, with each other stage of its loop ([Visits](#visits)).
  Status goes back to `queued`. A stage that asks for a person
  at its limit ([above](#the-gate-at-a-visit-limit)) rarely gets this far: such a
  task waits at the gate instead of failing.
  A cancelled one continues from the step it was cancelled in, with its limits
  as they were ([What a retry allows](#visits)), or from its start when no stage
  had begun. At a gate without an answer its status is `waiting_gate` again; an
  answer given before the cancel stands, except one that itself cancelled the
  task (`x-ofs.cancel`): `gate.reopened` takes that back. It is refused when its
  change already landed: it is resolved with a commit, a merge is recorded for
  it since its last retry, or a stage's latest outputs say `result: merged`.
- `pauseTask(store, task, { how, by, channel, note })` and `resumeTask`: any
  unfinished task, and a paused one ([A paused task](#a-paused-task)).
- `reopenTask(store, graph, task, { reason, from, check }, who)`: a completed or a failed task. It
  begins the task's next [round](#rounds) at a stage.
- `task.override` is a reserved event type; no function writes it yet.

### A cancel while a runner works

`ofs cancel` is usually run in another process than the one that works on the
task, and all it does is write `task.cancelled`. So the runner looks: the timer
of a run that renews the task's lease also reads the task's status, every
`pollMs` of the runtime (500 ms by default; `ExecutorOptions.cancelPollMs`).
When the status is `cancelled`, the run's abort signal fires and the work in
flight is stopped (decision 378):

| Work in flight | How it is stopped |
| --- | --- |
| an agent turn (a stage's, an edge's, a gate's) | as a cut turn is: `session/cancel`, then `cancelGraceMs` (10 s) for the agent to stop, then the agent process is killed, with its process group where there is one: on Windows [with what it started](harness.md#when-the-runner-is-killed) ([harness.md](harness.md#errors)) |
| a check, a gate's `openIf` command, a command stage's command | as at its timeout: the command's process group is killed (on Windows `taskkill /t /f`, as described for a command stage above) |

So a cancel stops the work within about one poll interval when the agent or the
command obeys, and within the poll interval plus the grace time and the few
seconds a process is given to exit when the agent ignores `session/cancel`.

The task stays `cancelled`. The stopped work writes no failure, no rejected
output, no `check.ran`, no `command.ended` and no retry: the log gets one
`work.stopped` event that names the phase (`during`) and the reason
(`cancelled`), then the task's `x-ofs.finally` steps and `runner.stopped`.
`ofs verify` finds nothing to report on such a log. A stopped turn leaves its
`turn.started` without a `turn.completed`, and a stopped command stage its
`command.started` without a `command.ended`, as a crash does.

The run slot is free when the run returns, and `ofs start` then starts the
next queued task or answered gate at once. The run returns once the work has
stopped, the task's agent processes are stopped (below; stdin is closed, and a
process that does not exit is given a few seconds before each signal) and the
`x-ofs.finally` steps of the cancelled task have run.

A lost lease aborts the same signal, so a check, an `openIf` command or a
command stage of a runner that lost its task to another one is now killed too,
where it used to run to its end before the commit refused it.

Not stopped this way, because they take no abort signal: preparing the
workspace, the runtime's own git commands (the commit after a stage, the guard
of a turn that may not change files), collecting proof, a delivery and posting
a review. A cancel during one of them takes effect when it returns: the step is
dropped at its commit, as before, and no `work.stopped` is written.

`ofs stop --now` stops the work in flight through the same signal. The event then has the reason
`quit`, and the task keeps its status and position for the next start; what that start does with
each kind of step is in [`cli.md`](cli.md#ofs-stop---now).

### A paused task

`ofs pause`, `ofs stop <task>` and `ofs resume` ([`cli.md`](cli.md#pausing-one-task)) each write one
event and do nothing else. A pause stands beside the task's status: a paused task is still `queued`,
`running` or `waiting_gate`, at the position it had. It is one row of `paused_tasks`, written from
`task.paused` and taken away by `task.resumed` and by every end of the task. A task
nobody pauses has no row in it and no event in its log.

- **The step that runs.** A run looks for a pause before every step and starts none while one stands.
  After `ofs pause` the step that runs is therefore committed and is the last one. After `ofs stop
  <task>` the look that finds a cancel finds the stop too, and stops the work in flight as the table
  above says: the log gets `work.stopped` with the reason `stopped`, and nothing of the step is
  committed. What a cancel cannot cut, a stop cannot either: the task is held when that work returns.
- **The run slot.** The run returns after that step, and its slot is free.
- **Starting.** `ofs start` passes over a paused task, whatever it waits for. An open gate is answered
  as ever; no next gate opens and no step starts.
- **Going on.** After `task.resumed` the next run continues from the position, by the rules for a run
  that was cut: a turn is asked again in the same conversation
  (a new one where the agent no longer has it), a check runs again, and a command that
  had started fails its task unless its stage declares `x-ofs.run.rerun`
  ([A command stage](#a-command-stage)).
- **A runner that ends.** The pause is in the store and not in the runner, so a stop, a crash or a
  takeover of the runner leaves it as it is.

A stop is noticed at the next poll. One that is followed by a resume before that poll leaves the turn
running, as if neither had been given.

### Agent processes end with the run

When a run of a task ends — the task completed, failed, was cancelled, stopped
with an error, waits at a gate or waits for the next run of a command stage —
the executor has the driver stop the agent processes that only this task's
turns used (`AgentDriver.closeTask`, decision 379). The task's sessions
stay in the session table: its next turn, after a gate is answered for
example, starts a new process and loads the session by its id (`session/load`)
when the adapter can, and otherwise opens a new session with the replay of the
earlier turns ([harness.md](harness.md#sessions)). No process is kept alive
for a task that waits: a gate can stay open for days. A runner that is killed cannot do this; what
its agents had started is ended all the same, except for the cases
[harness.md](harness.md#when-the-runner-is-killed) names.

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

Within a process, the `git worktree` commands of `prepare`, `ofs clean` and a proof's
clean checkout run one at a time in a repository. When git reports a worktree another
process is still writing, or a lock another process holds, the command is tried again
for about a second and then fails with git's message; any other error is reported at
once (1215, 1216). In `prepare`, a lock that is still there then
is waited for, or removed when it is dead ([Git locks](#git-locks)). A preparation that failed after git made
the task's branch is continued on that branch by the next one.

### The scratch folder of a task

Each task has one folder for what is not part of its change: a copy of the repository at another
commit, a benchmark, its results (1065). `prepareWorkspace` makes it with the workspace
(`src/exec/scratch.ts`), and it is made again before a turn or a command stage when an agent
removed it.

| The task's workspace | Its scratch folder |
| --- | --- |
| git worktrees | `.scratch` in the task's workspace folder, beside the worktrees |
| a plain folder | `$OFS_HOME/factories/<id>/scratch/<task>`, because the workspace folder is what the task delivers |

- **Who may use it.** Every agent turn of a stage, also one that
  [may not change files](#turns-that-may-not-change-files), and every command stage. An edge, a gate
  and a judge turn may not. The permission rules are in [harness.md](harness.md#the-scratch-folder).
- **Other tasks.** A stage's agents may read the scratch folders and the worktrees of the factory's
  other tasks, and change nothing there with their file tools
  ([harness.md](harness.md#the-files-of-other-tasks), 1068). The same first prompt says so.
- **How it is found.** `OFS_SCRATCH` names it. `TMPDIR`, `TMP` and `TEMP` name it too.
  The first prompt a stage gives a conversation says where the folder is, how long it lasts and that
  nothing in it is delivered. Checks, `openIf` commands, `x-ofs.setup` and `x-ofs.finally` steps and
  proof commands do not get `OFS_SCRATCH` and keep the machine's temporary folder.
- **How long it lasts.** Until the workspace is removed. No end of a turn, a round or a run clears it,
  so a later stage, a later round and a retry find what an earlier turn left.
  [`ofs clean`](cli.md#ofs-clean-task----all---force---json) removes it with the task's last
  worktree, and keeps it while a worktree is kept. A benchmark trial's goes with the trial's worktree.
- **What the runtime puts there.** Copies of the task's documents, in `documents/`
  ([above](#documents-of-a-task)); nothing for a task without any.
- **What it holds is not the task's work.** It is in no worktree, so nothing in it is committed, and
  the guard by result does not look at it.
- **Its size** has no limit. `ofs show` says what one task's folder holds, and `ofs doctor` what they
  hold together.

A socket's path may be about 100 characters long on macOS and Linux. The names are short for that
reason, and a home with a long path can still make `TMPDIR` too long for a tool that puts a socket
there. Give the command another one (`x-ofs.run.env`, or `adapters.<type>.env` for an agent).

## Fake agent

`new FakeAgent(script, { sessions?, crashOnCalls?, policy? })`. A script maps a
`TurnRequest` to a reply (`result` rendered as the `ofs-result` block, or `raw`
text, `files` to write or delete in the workspace, `toolCalls`, `asks` — tool
calls decided like the real driver decides them, by the turn's kind and then
`policy` (default: the default policy), and reported with their answer — `usage`,
`crash`, `delayMs`). `scriptTable(rules)` matches on kind, stage, gate, visit,
attempt, worker and scope start; `reply.done / needsGate / edge / gate / raw`
build replies. Replies should depend on the request only, never on call order,
so a re-issued turn gets the same reply.

## Notes

- `node:sqlite` on Node 24.18 prints no experimental warning; nothing is
  suppressed.
- Check, `openIf` and command-stage commands get a cleaned environment, never the
  runtime's own: a fixed list of what a shell and the common tools need, the
  names the machine config passes through (`commands.env.pass`), and on top of
  those what the runtime sets for the command itself (`OFS_TASK_ID`, `OFS_STAGE`,
  `OFS_TASK_BASE`, and for a command stage `OFS_TASK_BRANCH`,
  `OFS_OUTPUTS_FILE`, `OFS_VISIT_STARTED_AT`, `OFS_STAGE_TIMEOUT_SECONDS` and its
  `x-ofs.run.env`), the runtime's `OFS_HOME` and its own `ofs` first on the `PATH`, and the agent-session marker when the runtime carries one,
  which win. `OFS_TASK_BASE` is set, or taken away, last of all
  ([above](#the-base-a-command-is-given)). A check and an `openIf` command also get `ExecutorOptions.env`, an
  embedder's own extra (a benchmark trial passes the runtime's whole environment
  there); a **command stage does not** (decision 248). The list and the reason for each
  group are in `src/exec/command-env.ts`; what a command sees and why is in
  [`config.md`](config.md). The environment is never logged. Proof commands keep
  their own rule ([`proof.md`](proof.md)) and are not built from this one.
