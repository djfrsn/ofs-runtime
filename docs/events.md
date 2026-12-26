# Event log

Each factory has one append-only event log, in its state store
(`$OFS_HOME/factories/<id>/state.db`, table `events`). It is the source of
truth of every run. The other tables are caches of it, written in the same
transaction. Types: [`src/exec/events.ts`](../src/exec/events.ts), which joins the payloads of each area
from [`src/exec/events/`](../src/exec/events) and a few feature modules.
This log is private to the runtime; a plugin or any other outside reader gets the [published events](published-events.md).

**Each area has its own section.** The section of an area of `src/exec/events/` names its module, and
an event of that module has its row there, with whose [`actor`](#who-caused-an-event) it carries and
what follows from it. So two changes that each add an event, to different areas, write in different
places. The section of a new area goes beside the area it is closest to, not at the end of this
document: there every new section would meet the next one.

## Guarantees

- **Append-only.** There is no update or delete API, and SQL triggers reject
  `UPDATE` and `DELETE` on the table. `Store.append` is the one writer; it is
  public, so validation of human input lives in `answerGate`, `cancelTask`,
  `retryTask` and `resolveTask` by convention: other code should call those.
- **Rebuildable.** `rebuildTaskState(events)` rebuilds a task's status,
  position, visit counters, gates (open and answered), accepted outputs, the
  resolution a person recorded and the
  time the next run of a waiting command stage is due from its events alone.
  Tests compare it with the cached state, also after crashes.
- **One transaction per step.** An executor step appends its events and a
  `step.committed` checkpoint together, or nothing. The step's own events,
  `turn.completed` among them, come together at its end. The exceptions are:

  - `turn.started`, appended on its own before the turn the step waits for (see
    below), with a `document.not_written` for each document its agent has no file of;

  - `session.configured`, appended on its own as the turn's session
    is opened, loaded or found with a changed level;

  - `agent.passed_over`, appended on its own before that `turn.started`, or when the task is held
    for want of an agent; a reviewer's comes with its step;

  - `workspace.lock_removed`, appended on its own before the lock file is
    removed;

  - the judge turns of a gate's policy: each `turn.completed` is appended with its
    `autonomy.voted` before the next vote is asked
    ([below](#the-policy-of-a-gate));

  - the turn that writes a task's title, which runs beside the steps: its
    `turn.completed` is appended when it returns, and what came of it
    (`task.renamed` or `title.failed`) after that.

  - the choice of a task's branch, before its workspace is prepared: the
    `turn.completed`, then `branch.making` before a new branch is pushed, and
    `branch.chosen` last.

- **No secrets.** The runtime never writes environment values or credentials.
  Check output and agent text are kept as produced: a command or agent that
  prints a secret puts it in a blob, and possibly in the event's excerpt.
- **Large texts in blobs.** Texts over 2 KiB, and every check output, are
  stored once in `factories/<id>/blobs/<sha256>` and referenced by a `TextRef`.

## Reading

```ts
import { readTaskLog, renderLogText, renderLogJsonl, renderTrace } from './src/exec/index.js';
readTaskLog(store, taskId);          // OfsEvent[] in log order
renderLogJsonl(events);              // one JSON event per line, as stored
renderLogText(events);               // one line per event, with time and seq
renderTrace(events);                 // deterministic text: no times, ids, runner or checkpoint lines
```

`normalizeEvents(events)` replaces ids, times, sequence numbers, durations and
task, gate and session ids with stable placeholders, for tests.

## Envelope

Every event has these fields:

| Field | Meaning |
| --- | --- |
| `schemaVersion` | `1`. Raised on any incompatible change |
| `id` | Unique event id, `e-` and 10 characters |
| `seq` | Position in the factory's log: 1, 2, 3, ... shared by all tasks of the factory |
| `time` | ISO 8601 from the store's clock (injectable) |
| `factoryId` | `<slug>-<hash>` |
| `taskId` | The task |
| `runId` | `<task>/root` for the root run; `<task>/<stage>@<visit>` for a child run (a stage, or a nested scope, staffed by another worker than its scope) |
| `stage` | When the event is about a stage |
| `worker` | The worker acting (the stage's worker, or the scope worker for edges and gate decisions) |
| `adapter` | `worker.harness.type`, when a worker applies |
| `model` | The model the adapter reported, else `worker.harness.model` |
| `reasoning` | `{ level, source }`: the reasoning level the agent reported for the turn's session through the adapter's `reasoningVia` option, read when the session was opened or loaded, and replaced when the agent sends a `config_option_update` for a live session (during a turn or between turns); `source` is `selected` (the level is the one the worker carried as `reasoningLevel`: its own, its role's or the task's `--effort`) or `default` (any other level: the agent's own). On `session.configured`, written as the session opens, and on the events a turn writes when it returns (`session.started`, `session.resumed`, `turn.completed`, `permission.decided`, `turn.changes_undone`, `score.rejected`), never on `turn.started`. For a model the agent offers no reasoning option for, when the adapter passed the worker's level in the agent's environment (`reasoningVia.env`), it is that level with `selected`: what the runtime passed, which the agent does not confirm (decision 847). Absent for any other agent that offers or reports no level, and on every event written before the runtime recorded it: both read "not reported", and nothing is guessed. Not the level the task asked for, which is `task.created`'s `effort` (decision 405) |
| `type` | One of the types below |
| `payload` | The type's payload |

`TextRef` is `{ sha256, size, text? , blob?, excerpt?: { head, tail } }`: `text`
for short inline texts, otherwise `blob` (path relative to the factory folder)
and a head and tail excerpt.

## Types

### Task lifecycle

Module: [`task.ts`](../src/exec/events/task.ts).

| Type | Payload | When |
| --- | --- | --- |
| `task.created` | `request`, `entryStage?`, `risk?` (the tier declared with `ofs run --risk`), `ticket?` (the key given with `ofs run --ticket` or `start_task`'s `ticket`, checked against the pattern before the task exists; every reader of the task takes the key from here, it names the task wherever a task id does, and it is in the name of the task's branch; [delivery.md](delivery.md#the-description), decisions 402 to 404), `name?` (the task's friendly label; shown, and used for nothing else; a later `task.renamed` takes its place), `nameFrom?` (where that name came from: `given` with `ofs run --name`, `start_task`'s `name`, the New task page or as the title of a poll's item, or `derived` by the runtime from the request ([cli.md](cli.md#ofs-run-request---factory-f---stage-s---risk-lowmediumhigh---effort-l---criteria-file---name-n---ticket-k---onto-t---branch-b---lands-in-b---caused-by-t---attach-file---detach---json)); absent without a name, and in a log from before names were derived, where every name was given), `branch?` (the name of the task's branch, decided here when the task is created: `ofs/<key>-<task id>` with a key, `ofs/<task id>` without. Absent in a log written by a version before the one that ships this field, the published 0.2.5 included; such a task is on `ofs/<task id>` whenever its workspace is first prepared, key or no key, and the **presence of the field** is the whole of the rule (decision 404)), `onto?` (`{ task, branch }`: the task this one was started on top of with `ofs run --onto` or `start_task`'s `onto`, and that task's branch read from its own `workspace.prepared`; [delivery.md](delivery.md#a-task-on-top-of-another-task)), `targetBranch?` (the branch the task starts from and lands on: named with `ofs run --branch` or `start_task`'s `branch`, else the one its factory declared at that moment, and for a task on top of another the parent's; absent for a task on the default branch and in a log from before it was recorded; [delivery.md](delivery.md#the-branch-of-a-task)), `startBranch?` (the branch the task starts from, when `ofs run --lands-in` or `landsIn` has it land on another: `targetBranch` is then only the one it lands on; absent when both are one), `chooseBranch?` (`true` for `--branch auto`: a model is to choose the branch, and `targetBranch` is the factory's until `branch.chosen`), `startAt?` (`{ repository, commit }`: the commit the task's branch starts at, in place of its target's newest; a QA task has the landed commit here), `causedBy?` (`{ task, commit? }`: the landed task that caused what this one is to mend, given with `ofs run --caused-by` or by `ofs qa --fix`, and the commit it landed when its log names one; that task's log has a [`qa.recorded`](#what-was-found-after-the-merge) whose `fix` names this one, written in the same transaction), `effort?` (the reasoning level the task runs at per role, given with `ofs run --effort` or `start_task`'s `effort`, in place of the role's configured one; the implementer's is under its older name `worker`; [cli.md](cli.md#ofs-run-request---factory-f---stage-s---risk-lowmediumhigh---effort-l---criteria-file---name-n---ticket-k---onto-t---branch-b---lands-in-b---caused-by-t---attach-file---detach---json)), `criteria?` (the acceptance criteria given with the request, `ofs run --criteria` or `start_task`'s `criteria`: a list of `{ id, text }` with the ids `AC1`, `AC2`, ... in the order they were given; absent for a task given none and in every log written before the field existed, which read as a task without criteria; [cli.md](cli.md#ofs-run-request---factory-f---stage-s---risk-lowmediumhigh---effort-l---criteria-file---name-n---ticket-k---onto-t---branch-b---lands-in-b---caused-by-t---attach-file---detach---json)), `trigger?` (`{ automation, key, by?, claimant?, after?, urgent?, loop?, evidence? }`: the automation that started the task in `ofs start` and the key of the item its poll listed; `by` is `schedule` or `asked` for the one task of an automation without a poll, and `key` is then the time its schedule was due or somebody asked ([execution.md](execution.md#schedules-that-start-a-task)); `claimant` is who claimed the item in its source before the task was created, for a trigger with a claim, `after` (`{ by, expired? }`) is whom the item was taken over from when that holder's lease had run out, and the task's `branch` is then `ofs/<key>` with the ticket key alone ([execution.md](execution.md#work-sources-and-the-claim)); `urgent` (`true`, else absent) says that the task goes first, because the automation's file said `x-ofs.poll.urgent: true` when the task was created; `loop` is the loop the automation said it was (`x-ofs.loop`), and `evidence` the ids of the events of other tasks a `watch` started it for ([improve.md](improve.md#loops-that-start-tasks)); which keys an automation has started a task for is read from this field, so a key starts a task once ever. Absent for a task a person or an agent started; [execution.md](execution.md#poll-triggers)), `position` (initial), `factoryDigest?` (SHA-256 of the resolved factory the task runs under; absent in a log written before 0.2.3) | `createTask` |
| `task.completed` | `result` (`{ stages, endedAt }` of the root scope) | the root scope reached `end` |
| `task.failed` | `reason`, `step` (phase that failed) | attempts, visits or decision re-asks exhausted; configuration error; a git lock the runtime could not tell to be dead ([execution.md](execution.md#git-locks)) |
| `task.cancelled` | `reason`, `by`, `channel`, `interactive?`, and for a delegate (`by: "delegate"`) `delegate?` (its name), `for?` (the person it acted for) and `rule?` (the rule of its `commands` list that allowed it, as declared: `{ factory, commands }`) | `ofs cancel`, by a person or with `--as` by a delegate; or the runtime, after an answer the gate lists in `x-ofs.cancel` ([execution.md](execution.md#gates)): `by`, `channel`, `interactive?` and `actor?` are then the answer's, the `reason` names the gate, the answer and who gave it, and none of the three fields of a delegate's command is there |
| `task.paused` | `how` (`pause`: the step that runs ends and is committed; `stop`: it is cut), `by`, `channel`, `interactive?`, `delegate?`, `for?` and `rule?` (as in `task.cancelled`), `note?`, `running?` (`{ step, stage? }`: the phase of the step a runner had in hand, and its stage; absent when none ran) | `ofs pause` or `ofs stop <task>` of a task that has not ended, by a person or with `--as` by a delegate. No step starts until a `task.resumed`; the end of the task ends the pause too. A stop of a task that still pauses writes a second one. Status and position unchanged ([execution.md](execution.md#a-paused-task)) |
| `task.resumed` | `by`, `channel`, `interactive?`, `delegate?`, `for?` and `rule?` (as in `task.cancelled`), `note?` | `ofs resume` of a paused or stopped task, by a person or with `--as` by a delegate. Status and position unchanged |
| `task.retried` | `by`, `channel`, `interactive?`, `delegate?`, `for?` and `rule?` (as in `task.cancelled`), `previousFailure` (why the task had failed, or the reason of its cancel), `note?`, `position` (where it continues) | `ofs retry` of a failed or cancelled task, by a person or with `--as` by a delegate. Where the task goes back to waiting at its gate, a `step.committed` with step `task.retried` and status `waiting_gate` follows it, and before that a `gate.reopened` when the gate's answer was what cancelled the task |
| `task.reopened` | `round` (the number of the round it begins, 2 for the first of them), `from` (the stage it begins at), `reason`, `check?` (`name`, `url?`: the check that failed), `ended` (`completed` or `failed`) and `previousFailure?` of the round before, `again` (the stages that run again, as [execution.md](execution.md#rounds) says), `stands?` (those of them that lead to `from`: what they gave stands until they run again), `branch?` (the new branch, when the change before had landed) and `target?` (the branch it landed on, when the log names it), `by`, `channel`, `interactive?`, `delegate?`, `for?` and `rule?` (as in `task.cancelled`), `position` (where it continues) | `ofs reopen` of a completed or failed task, by a person or with `--as` by a delegate. It alone begins the round ([execution.md](execution.md#rounds)); the `task.completed` or `task.failed` before it stays as it was |
| `task.resolved` | `note`, `commit?` (full id), `repo?` (the repository the commit was found in, as `workspace.prepared` names it), `by`, `channel`, `interactive?`, `delegate?`, `for?` and `rule?` (as in `task.cancelled`) | `ofs resolve <task>`, by a person or with `--as` by a delegate: a person finished a failed or cancelled task's work by hand ([cli.md](cli.md), decision 335). The runner (`ofs start`): it found the work in its target branch; then `by`, `channel` and `actor.kind` are `runtime`, `commit` is the target's commit and `note` names the branch ([cli.md](cli.md#resolved-by-the-runtime), 699) |
| `task.near_match` | `kind`. For `found`: `repo` (as `workspace.prepared` names it), `branch?` (the target branch the commit is on; absent in a log from before 861), `commit` (full id), `title`, `committedAt`, `matching` and `total` (of the lines the task changed, how many the commit changes too), `files` (at most 20: `path`, `repo?` when it is not the commit's, `only?` (`task` or `target`) when only that side changed the file, `taskLines` and `targetLines`, how many lines only one side has, and `onlyTask` and `onlyTarget`, the first of them with their `+` or `-`) and `filesTotal`. For `refused`: `repo`, `commit`, `note?`, `by`, `channel`, `interactive?`, `delegate?`, `for?` and `rule?` (as in `task.cancelled`) | `found`: the runner found a commit of the target that holds most of a failed or cancelled task's work ([cli.md](cli.md#a-near-match), 916); no model writes any of it. `refused`: `ofs resolve <task> --refuse`, by a person or with `--as` by a delegate; that commit is never offered for the task again. The other answer, `--confirm`, is a `task.resolved` |
| `task.renamed` | `name?` (the new name; absent when the name was taken away), `by` (`human`, `agent` or `runtime`), `channel` (`cli`, `mcp`, `control-room` or `runtime`), `interactive?` (whether a terminal was attached; absent over MCP and for the runtime), `actor?`, `writtenBy?` (`{ adapter, model }`: the model that wrote the name and the adapter it ran on; only with `by: runtime`) | `ofs rename`, `rename_task` or the task's page, for a task in any state; or the runtime, for the title a model wrote for a task nobody had named ([cli.md](cli.md#a-title-written-by-a-model)). The newest one says the name of the task, in place of `task.created`'s, given or derived: the event itself says that the name was changed later; the ticket and the branch stay. A person's or an agent's is not written when the task already has the name (1016); the runtime's is, also when the model wrote the name the task had, so that the log says who wrote it |
| `title.failed` | `reason` (why the last answer was not taken, or why there was none), `attempts` (how often the model was asked; 0 when its agent was at a usage limit already) | no model could write the task's title: the name it has stays, and no title is asked for again. Not written when the task was named meanwhile, or when the process ended before the answer |
| `branch.making` | `branch`, `from` (the branch it is cut from), `commits` (`[{ repository, commit }]`: the newest commit of `from` in each repository, named as `workspace.prepared` names it), `why` | written before the runtime pushes a new branch for a task started with `--branch auto` ([delivery.md](delivery.md#a-branch-chosen-by-a-model)). A run that is cut off after it goes on with this branch and asks no model |
| `branch.chosen` | `use`: `default` (the factory's branch; `branch`, its name, absent when it is not known and in a log from before it was recorded; `why` when the model chose it, `problem` when no other could be used), `existing` (`branch`, `why`) or `new` (the fields of `branch.making`) | once, before the workspace of such a task is prepared. Its `branch` stands in for the `targetBranch` of `task.created` for every reader |
| `task.override` | `by`, `channel`, `text`, `change` | **Reserved.** A manual change of position or outputs. Not written by this version |

| Type | Whose [`actor`](#who-caused-an-event) |
| --- | --- |
| `task.created` | who started the task: `ofs run`, `start_task`, a poll trigger, a schedule (`runtime`), who asked for an automation to run now, `ofs bench`. An effort (`--effort`) is given only here |
| `task.cancelled`, `task.retried`, `task.reopened`, `task.resolved` | who ran the command: a person, or the delegate of `--as`; who gave the answer, for a task an answer at a gate cancelled; the runtime for a task whose work it found in its target branch; in a benchmark, the runtime that cancels at a gate its script has no answer for |
| `task.near_match` | who said no (`refused`): a person, or the delegate of `--as`; none on `found`, which only the runner writes |
| `task.renamed` | who gave the name: a person or an agent, with `via` as the `channel`; the runtime for a title a model wrote |
| `task.override` | reserved, like the event |

`task.resolved` **changes nothing about the task**: the status stays `failed` or `cancelled`, the
failure reason and the position stay as the end left them, and nothing earlier is rewritten. The
one row it writes is `tasks.resolved`, the JSON of the resolution, which `ofs verify` compares
with the log. Which resolution stands is "the last `task.resolved` with no `task.retried` or
`task.reopened` after it": either gives the task a step to run again, so the end that was resolved is no longer its
end, and the row is cleared with it. Resolving a task again appends another event and the last one
is what every reader shows; every earlier one stays in the log. The runtime appends one only to a
task that is not resolved.

`task.near_match` changes nothing about the task either, and no cache table. The one that waits for an
answer is the last `found` with no `refused` of its commit, no `task.resolved`, no `task.retried`
and no `task.reopened` after it.

### The factory a task runs under

Module: [`task.ts`](../src/exec/events/task.ts).

See [`execution.md`](execution.md#the-factory-a-task-runs-under). None of these changes a
cache table; the task's digest is read from the log. The first three are in old logs only: they are
read and shown, and no longer written ([`removed.md`](removed.md)).

| Type | Payload | When |
| --- | --- | --- |
| `factory.digest_recorded` | `digest`, `late` (always `true`) | old logs: the first run of a task created before 0.2.3, which had no `factoryDigest` |
| `factory.changed` | `from` (the digest the task ran under), `to` (the digest of the factory's files then), `reason` | old logs: the factory's files had changed, and the task waited until a person accepted them |
| `factory.continued` | `from` (the digest the task ran under, and went on under), `to` (the digest of the files then), `reason` | old logs: the files had changed while the task had only closing work left, and it went on under its own |
| `factory.accepted` | `from?`, `digest`, `by` (`human` for a person, `delegate` for a delegate of one), `channel`, `interactive?`, `delegate?` (the delegate's name), `rule?` (the entry of its `accept` list that allowed it: `{ factory }`) | `ofs accept`, by a person or with `--as` by a delegate: the task runs under `digest` from its next run |

| Type | Whose [`actor`](#who-caused-an-event) |
| --- | --- |
| `factory.accepted` | who ran `ofs accept`: a person, or the delegate of `--as` |

`task.created` also holds `factorySource?`: where the task's factory was read from —
`{ source: "worktree" | "branch", branch?, commit?, fetchFailed?, checkedOut?, upstream?,
behind?, dirty? }` ([`execution.md`](execution.md#where-the-files-come-from), decisions 414
to 417). Every later run of the task reads the factory from that source: a branch task from
its `commit`. Absent in a log written before the field was added; such a task reads the working
tree, and its record reads "not recorded".

`task.created` and `factory.accepted` also hold `states?`: the `x-ofs.states` of that factory
([`execution.md`](execution.md#states-of-a-task)), each stage as `{ stage, to? }`. The later of the two says which
states the task has; absent when the factory named none, and in a log written before the field was added.

`task.created` also holds `harness?`: `{ type, source, by? }`, the agent this machine chose for
workers that name none when the task was created, how (`configured`, `env`, `detected`,
`default`) and, for `env` and `detected`, the name of the variable that decided it, never a
value ([`config.md`](config.md#which-agent-the-runtime-uses), decision 772). It
explains a run; the harness each turn ran on is on the turn's own events. Absent in a log written
before the field was added.

A **poll** of a poll trigger is not an event: a poll belongs to no task. Every poll goes into
the factory's poll log, a table of the state store beside this log, with its automation, its
exit code, how many items it listed, how many were new, the tasks it started, the items it held
and the items it refused ([`execution.md`](execution.md#poll-triggers)). The tasks it started
carry `trigger` on their `task.created`. An item a poll **skipped** because another runtime
holds its claim has no task and so no event: it is in that poll's record, with who holds it. A
task whose claim another runtime took over is cancelled by the poll that learns of it: its
`task.cancelled` has `by: runtime`, `channel: poll` and the new holder in its `reason`. The start of an
automation's one task is a record there too (`ran: "task"`), and a run that somebody asked for says who
(`asked`); the request itself, while it waits for a runner, is no event.

### Runners

Module: [`runner.ts`](../src/exec/events/runner.ts).

| Type | Payload | When |
| --- | --- | --- |
| `runner.started` | `runner`, `takeover?: { previousRunner }` | first step of a `run` call that does work: with its commit, so after the `turn.started` or `command.started` of that step, and before a setup step or a check runs; or at once when it took over a stale lease |
| `slot.waited` | `waitedMs` | the task waited for a run slot of the machine before this run (`limits.parallelRuns`, its factory's share or its factory's own number was used up, a task that goes first was before it, or it was not its turn in [the queue](queue.md#which-task-starts)). Written with `runner.started`, and only when it waited. Counted by the process that runs the task, from its first ask, so the time a queued task spends while no process asks for it is not in it. Not in a deterministic trace |
| `runner.stopped` | `runner`, `status`, `branchTip?` (the commit the task's branch was at, when git's files say it; the next run compares it, [`delivery.md`](delivery.md#what-the-runtime-notices)) | a `run` call that did work returns normally. Missing after a crash |
| `runner.handover` | `from: { pid, version }`, `to: { pid, version }`, `steps` (the tasks the old runner ran a step of), `died?: true` | `ofs start --take-over`: another runner took over while this task was at work: the old runner held it, or it was `running`. Once a handover for each such task, written by the new runner, or by the next one when that died before it wrote it. With `died`: `from` had taken over from `to` and died, so `to` starts steps again; `to` writes it, and `steps` are the tasks `from` ran a step of ([execution.md](execution.md#a-runner-that-takes-over)). Status and position unchanged. Not in a deterministic trace |
| `error` | `during` (phase), `message`, `cut?` | the driver or workspace provider threw. Position unchanged |
| `work.stopped` | `during` (the phase whose work was stopped: `turn`, `checks`, `command`, `gates`, `edges`), `reason` (`cancelled`, `quit`, `stopped`), `message?` (what the stopped work ended with, for example the driver's error of the cancelled turn) | the runner stopped the agent turn or the command in flight, because the task was cancelled while it worked on it (after `task.cancelled`) because the task itself was stopped with `ofs stop <task>` (after `task.paused`), or because `ofs start` was told to quit at once with `ofs stop --now` ([execution.md](execution.md#a-cancel-while-a-runner-works)). Status and position unchanged. Not in a deterministic trace |

| Type | Whose [`actor`](#who-caused-an-event) |
| --- | --- |
| `runner.started` | who began this run: `ofs run`, `ofs resume` (which writes no other event of its own, but the `task.resumed` of a paused task), the command that answered or retried and then went on, `ofs bench`, or the runtime when `ofs start` picked the task up |
| `runner.stopped` | who asked `ofs stop` or `ofs start --take-over`, when that request ended this run; none on any other end |

`cut` is set when the error is a turn the runtime cut (docs/harness.md), so a
reader can tell a stalled agent from one that hit a hard limit without reading
the message:

| Field | Meaning |
| --- | --- |
| `limit` | `stall` (the agent sent nothing for `x-ofs.turn.stallSeconds`) or `max` (the hard limit `x-ofs.turn.maxSeconds` on wall time) |
| `limitSeconds` | That limit, in seconds |
| `lastActivityAt` | ISO time of the last thing the agent sent in the turn; the turn's start when it sent nothing at all |
| `lastActivity` | What that was, without its content (`tool call "npm test" (execute, pending)`, `message text`, `permission request for "execute ls"`). Absent when the agent sent nothing |
| `stage`, `visit` | The stage visit whose turn was cut; absent for a turn that belongs to no stage |

### Graph

Module: [`graph.ts`](../src/exec/events/graph.ts).

| Type | Payload | When |
| --- | --- | --- |
| `scope.entered` | `scope` | the root scope at creation; a nested scope when its wrapper is entered |
| `scope.left` | `scope`, `endedAt`, `result` | a scope reached `end` |
| `visit.counted` | `visit` (the number of the entry, over every entry of the stage), `maxVisits`, `towardLimit?` (how many entries the limit counts so far, when that is fewer than `visit`), `targetMoved?` (true when the limit does not count this entry: it is in a round the target branch caused, [execution.md](execution.md#visits)), `atLimitGate?` (true when this entry is past the limit and `again` at the `visit-limit` gate allowed it: the limited stage, or another stage in the round that followed), `afterRetry?` (the same in the round a retry allowed) | a stage was entered (the counter's new value) |
| `visit.limit` | `visit`, `maxVisits`, `towardLimit?` (as above) | entering would exceed `maxVisits` (followed by `task.failed`) |
| `stage.started` | `visit`, `kind` (`leaf` / `scope`), `mode` (`inline` / `child`), `session?` (`worker` / `fresh`), `headCommit`, `baseCommit` (from `workspace.prepared`) | a stage was entered |
| `workspace.prepared` | `baseCommit` (of a workspace that is one git work tree, else null), `repos` (`[{ repository, dir, branch, baseCommit }]`, `dir` relative to the task's workspace folder), `stepsIn?` (the `dir` of the one worktree the checks run in, where the [setup and finally steps](execution.md#steps-that-run-when-the-task-ends-x-ofsfinally) start; absent: in the workspace folder), `from` (`prepare` / `stage.started`) | once per task, when the runtime first prepares its workspace, before any agent turn. Proofs, the review diff, the risk tier and `stage.started` take the base from here, never from the workspace manifest (decision 235), and every reader takes the **branch** from here too, never rebuilt from the task id (decision 404). `from: stage.started`: a task started by an older version, whose base is its first `stage.started` (decision 237). No cache table is written from it |
| `workspace.committed` | `visit`, `repository`, `dir` (worktree folder in the task workspace), `commit`, `paths` (at most 50), `pathCount`, `added` and `removed` (its lines against the commit before it, a binary file counting none), `subject` (the first line of its message); the last three are absent in the log of a version that did not record them | a leaf stage ended with uncommitted changes in a git worktree of the task, and the runtime committed them (`x-ofs.defaults.commit: auto`); one event per worktree, right before `stage.ended`. Also when a stage's agent asked for a gate in the middle of its work, right before that `gate.opened` |
| `workspace.lock_removed` | `file` (absolute path), `rule` (`own`: the index lock of the task's own worktree; `shared`: any other git lock; `unfinished`: the mark of a `git worktree add` that was killed), `ageMs` (since the file last changed), `reason` (why no live git holds it) | the runtime removes a file a killed git left; written in its own transaction right before the file is removed, so a runner killed in between leaves two events for one file ([execution.md](execution.md#git-locks)) |
| `stage.ended` | `visit`, `headCommit` (after the runtime's commit, so the new commit) | a leaf's checks passed, or a nested scope reached `end` |
| `edge.chosen` | `scope`, `from` (stage or `start`), `to` (stage or `end`), `how` (`code` / `model` / `output` / `limit`), `choice?` (1-based), `reason?`, `insteadOf?` (the stage the chosen edge names, when the runtime entered another in its place: the stage that makes the task's proof plan, after an answer changed the criteria; `to` is the stage entered, [proof.md](proof.md#evidence-collection)), `condition?` (`output` or `gate`, `of`, the value), `options` (`[{ to, when? }]`, the full list), `kickback`, `afterGates?`, `atVisitLimit?` (`answer`, `stage`, `visit`, `maxVisits`), `targetMoved?` (true when the edge starts a round the target branch caused) | an edge was taken |
| `edge.rejected` | `scope`, `from`, `attempt`, `reason`, `options` | the worker's edge answer was not a valid index |

`kickback` is true when a human answered a gate of `from` in this visit
(`afterGates` lists them) and `to` is a stage the task entered no later than
`from`, or one of those answers is declared as a rework by its gate
(`x-ofs.rework`, [execution.md](execution.md#gates)): a human sent the work
back to be done again. An edge to a stage first entered after `from` is the
next step taken once more (a failed landing tried again) and is not marked.
A log written by runtime 0.2.8 or an earlier one marks that edge too, since
back was then any stage the task had been in (1003); it is read
as it is.

`how` says who decided: `code` (the only edge), `model` (the scope worker chose
`choice` of `options`), or `output` (a condition on a stage's output or on the
answer a person gave at one of its gates did, with no model call). For `output`
the event carries `condition`, the condition that held:

| Field | Meaning |
| --- | --- |
| `output` | The output key the condition read; absent when it read a gate's answer |
| `gate` | The gate whose last answer it read; absent when it read an output |
| `of` | The stage the output or the gate belongs to (the stage the edge leaves, unless the condition named another) |
| `value` | The value seen, as it is: the output, or the choice of the answer |
| `digest`, `length` | Instead of `value` when its JSON text is longer than 200 characters: sha256 of that text, and its length |
| `workUnchanged` | Only when the condition asked for unchanged work ([execution.md](execution.md#when-the-work-has-not-changed)): `visit`, the earlier visit after which the stage was last left with this value, and `commit`, the head commit of the task's branch at the end of both visits |

A gate's answer is read from the `gate.answered` events of this task's log and
from nothing else (decision 254), so a `gate` condition and the log always agree.

The edge that carries no condition is taken when none of the others held; it has
no `condition`, and its `reason` says so.

An edge taken after the runtime's gate at a stage's visit limit
([execution.md](execution.md#the-gate-at-a-visit-limit)) carries `atVisitLimit`:
the `answer` the gate was given (`accept` or `again`), the `stage` that had
reached its limit, the `visit` that would have been and the `maxVisits` that
stopped it. For `again` the edge is the one that was held, so `how` and `choice`
are what chose it in the first place; for `accept` the runtime took the forward
edge the limited stage names, and `how` is `limit`.

### Agent turns

Module: [`turn.ts`](../src/exec/events/turn.ts).

| Type | Payload | When |
| --- | --- | --- |
| `session.started` | `sessionKey`, `sessionId` (or null), `replayed` | first turn on a conversation key, or a turn the driver ran in a new session (`replayed`: it got the replay context) |
| `session.resumed` | `sessionKey`, `sessionId` | a resumed turn whose adapter session id differs from the last one recorded for the key |
| `session.configured` | `kind` (of the turn it was opened for: `stage` / `edge` / `gate` / `judge`), `sessionKey`, `sessionId`, `action` (`new` / `load` / `reuse`: a session the driver kept, whose level the agent changed between turns or during one), `configured?` (`false`: the session opened but selecting its mode, model or reasoning level failed. A failed new session fails the turn; a failed load may be followed by a fresh session for the same turn, with its own `session.configured`) | the driver opened or loaded the agent session for a turn (a judge's too) and configured it, or kept one whose level differs from the last one recorded for it (before the prompt, or at once when the agent changes it during the turn); written in its own transaction, so a turn that fails still leaves it; the envelope carries the adapter, model and `reasoning` the agent last gave for the session (with `configured: false`, what it last gave, which may follow selections that succeeded before the one that failed, and never `selected`); a kept session whose level is unchanged writes none; information only, not in a deterministic trace, and a `judge` one is not counted in where the task's time went (decision 405) |
| `turn.started` | `kind` (`stage` / `edge` / `gate` / `judge`), `sessionKey`, `attempt`, `visit?`, `trees?` (a turn that may not change files: each git worktree of the task before it — `repository`, `dir`, `head` (or null), `branch` (null: detached), and `tree` and `index`, git tree ids of its content and index, only when it had changes), `deliver?` (`true` for a turn of a delivering stage, which may not change files either), `readOnly?` (`true` for a turn of a stage declared `x-ofs.readOnly`, for the same reason), `place?` ([where it ran](#where-a-turn-or-a-command-ran)) | right before the runtime asks an agent for a turn |
| `turn.completed` | `kind` (`stage` / `edge` / `gate` / `title`: the turn that wrote the task's title / `branch`: the turn that chose its branch; these two have no `turn.started`, no `session.configured` and no `visit`, and are not counted in where the task's time went), `sessionKey`, `attempt`, `visit?`, `gate?` (gate decided), `afterGate?` (gate answered before this stage turn), `prompt` (followed by the messages the agent took while the turn ran), `reply` (TextRefs), `toolCalls` (count), `usage?` ("What a turn cost", below), `stopReason?`, `limits?` (the windows of the agent's usage limit as it last reported them, each `id`, `label?`, `window?` (ISO 8601 duration), `usedPercent?`, `resetsAt?`; absent for an agent that reports none; [harness.md](harness.md#usage-limits)), `durationMs?`, `toolMs?`, `toolCallsTimed?` ("Where a turn's time went", below), `conversation?` ("What came back in a turn", below) | an agent turn returned |
| `turn.limited` | `kind`, `sessionKey`, `harness` (the agent's name), `agent` (whose limit it is: the name, and what tells two sign-ins apart), `what` (`weekly limit`), `resetsAt?` (when the agent says it resets), `dueAt` (the next try, as it was then), `refused` (`true`: the agent refused this turn, whose `turn.started` this ends; `false`: it was not asked, because the agent had refused another), `message?` (what the agent said), `others?` (for a review that waits: the agents of its other reviewers, at a limit too, each `harness`, `agent` and `what`; the first of all that is free goes on) | the turn's agent is at a usage limit, so the task waits (`waiting_retry`) and uses no attempt ([execution.md](execution.md#an-agent-at-its-usage-limit)). With a `review.assigned` in the same step the task does not wait: another reviewer takes the refused turn over. `tasks.retry_due_at` stays empty: the time is of all tasks of that agent, and `runtime.db` has it. Information only, not in a deterministic trace |
| `agent.passed_over` | `role?` (the worker's, when it declares one), `passed` (the agents passed over, each `harness` and `model`, in the order the role names them), `takes?` (`harness` and `model` of the agent that does the work), `reason` (why; without `takes` also what a person adds to the config) | nobody attends the task and the worker's agent is for attended work only ([execution.md](execution.md#an-agent-for-attended-work-only)). With `takes`: before the worker's first turn on that agent, and for a reviewer beside each `review.assigned`. Without: no agent may do the next turn and the task is held; the next look says it again only when the sentence is another. The event's `worker` is the one whose work it is |
| `turn.corrected` | `turn` (the id of a `turn.completed` of this task), `seq` (its number in the log), `model` (the model version it ran on), `source` (where that is known from, in words), `actor` | `scripts/correct-models.mjs --add` told the log which model a past turn ran on ([cli.md](cli.md#correcting-the-model-of-past-turns)). The turn's own event stays as it is; the last correction of a turn is read by the spend report, the numbers split by model, the line of each turn in `ofs show` and the stage visits of the task's page, and `ofs log` shows both. The model on other events of the same agent (`output.accepted`, from which a decision and a review name theirs) is shown as recorded. It is no work of the task: the time report and the deterministic trace leave it out |
| `permission.decided` | `tool`, `toolKind`, `command?`, `decision` (`allowed` / `denied`), `reason?` (why, as the policy says it), `rule?` (what decided: `policy:<n>`, the n-th rule of the policy in force counted from 1; `turn`, a rule of the turn's kind; `saved-output`; absent when the policy's default decided; [harness.md](harness.md#permission-policy)), both absent in an event written before they were recorded, `decidedAt?` (ISO 8601: when the policy answered; the event's own `time` is when it was appended, at the end of the turn's step) | one per tool call in the turn result that carried a permission answer |
| `turn.changes_undone` | `kind`, `review` (a review stage's turn), `deliver?` (`true` for a delivering stage's turn), `readOnly?` (`true` for a read-only stage's turn), `sessionKey`, `attempt`, `visit?`, `interrupted` (found before the next turn of the task: the runtime stopped, or putting back failed, before the worktree was as it was), `trees`: per changed worktree `repository`, `dir`, `headBefore`, `headAfter`, `branchBefore`, `branchAfter`, `files` (at most 100), `fileCount`, `patch` (TextRef, always a blob: `git diff --binary` from before the turn to after it). Worker, adapter, model and stage are the envelope's | a turn that may not change files (edge, gate, the turn of a review stage, of a delivering stage or of a read-only stage) changed a worktree of the task; written in its own transaction before the worktree is put back ([execution.md](execution.md#turns-that-may-not-change-files)) |
| `output.rejected` | `visit`, `attempt`, `reason`, `rework?` (when a delivery sends the task back: `to`, and `targetMoved` when that starts a round the target branch caused) | missing or malformed result, schema errors, undeclared or repeated gate request, failed check |
| `output.accepted` | `visit`, `attempt`, `outputs` (a delivering stage's hold `pullRequest` too, which the runtime adds, [delivery.md](delivery.md); a review stage's are `{ verdict, criteria: [{ id, met, evidence, places?, shown? }], findings: [{ file, line, severity, description, blocks, category? }] }` with the `verdict` the runtime derived, and `verdictCorrected: true` with `reviewerVerdict` when the reviewer's own verdict was another one; `places` (`[{ file, line }]`, files of the task's repositories only) and `shown` (`false`, on a criterion not met that nothing shows either way) are absent where the reviewer gave none that counts and in reviews made before they existed; `category` is absent on a note that was given none from the list and in reviews made before findings had one; a review accepted before reviews answered per criterion has neither `criteria` nor `blocks` and is read as it is, [review.md](review.md#the-review-stage)), `decisions?` (`true` for a stage that declares `x-ofs.decisions`: `outputs.decisions` is then the list the runtime checked and gave ids to, `[{ id, unclear, chosen, alternative, where?, changes? }]`, and who decided is this event's `worker`, `adapter` and `model`; absent for any other stage, whatever its outputs are called, [execution.md](execution.md#recorded-decisions)) | outputs passed the schema and every check |
| `check.ran` | `visit`, `attempt`, `name`, `command`, `passed`, `exitCode`, `timedOut`, `durationMs`, `output` (TextRef, always a blob), `place?` ([where it ran](#where-a-turn-or-a-command-ran)), optional `checkedCommit` (on a delivering stage: the commit the task's one worktree was at when the check began; absent when something in it was uncommitted), optional `passedBefore` (an event id) | one check command ran. A change to the candidate can fail the check even with exit 0. With `passedBefore` nothing was run: the `check.ran` of that id passed on the same commit and the delivery after it failed; `durationMs` is 0, `visit` and `attempt` are the current ones, the rest is that run's, and no count of runs holds it ([delivery.md](delivery.md#what-is-tried-again)) |

| Type | Whose [`actor`](#who-caused-an-event) |
| --- | --- |
| `turn.corrected` | who ran `scripts/correct-models.mjs --add` |

#### Where a turn's time went

`turn.completed` is appended when its step ends, with the turn's `session.started` and
`permission.decided` events, so the `time` of all of them is the end of the step. What happened
inside the turn is in three fields of `turn.completed`, each of them absent in a log written
before the runtime recorded it (382), where a reader takes it as **not recorded**, never as
zero:

| Field | Meaning |
| --- | --- |
| `durationMs` | How long the driver's turn took, from the request to its result, measured by the executor as a check's `durationMs` is. The model's share of a turn is `durationMs` minus `toolMs` |
| `toolMs` | Wall time covered by **at least one** tool call of the turn: two calls that overlap are counted once, not added. 0 for a turn with no tool call. Absent when no call of the turn carries a time (the scripted agent, unless its script gives them). A call the permission policy refused is in no time, however the agent's adapter closed it: nothing of it ran (394) |
| `toolCallsTimed` | How many of the turn's `toolCalls` have a start and an end and so are in `toolMs`. A call that never reached a final status has no end and is in no time, and neither is a refused one |

The times of each call (`startedAt`, `begunAt`, `endedAt`, `permissionAt`) are stored with the turn, in the
transcript ([harness.md](harness.md#the-times-of-a-tool-call)); the log carries the sum and, on
`permission.decided`, the time of each decision (`decidedAt`). `ofs show <task> --times` reads
both ([cli.md](cli.md#where-a-tasks-time-went-ofs-show-task---times)).

#### What came back in a turn

`conversation` of `turn.completed` says what the agent's calls were given and what came back, its
thinking and its to-do list each time it changed. The event holds none of it, only:

| Field | Meaning |
| --- | --- |
| `record` | A TextRef, always a blob: a JSON list of the entries in the order they happened ([`src/model/conversation.ts`](../src/model/conversation.ts)). A call has its number in the turn, its input, the files it named and its result: the kind of what came back (`change`, `file`, `picture`, `output`, `matches`, `list`, `record`, `text`, `nothing`), a command's exit code when the agent said it, and its parts. A thought has when it ended (`endedAt`; absent when the turn ended with it, and in older records), and `summary` where the agent sends a summary of its thinking. `of` is the number of the call whose helper agent an entry is of, when the agent says it. Each content is a place in the turn's file and a size, or the reason why it is not kept |
| `entries`, `results`, `bytes` | How many entries there are, how many results of each kind, and the size of the turn's file |
| `file` | The name of the turn's file in `factories/<id>/results/` |

The contents are in that file, one for each turn, which only the person's account can read. It is
**not** part of the log: `ofs log`, `ofs show`, `ofs verify`, the complaints and the
[published events](published-events.md) read nothing of it.

**How long.** 14 days, or what the factory sets as `x-ofs.keepResultsDays` (1 to 3650). Then the
runtime removes the file: `ofs start` looks once an hour, and `ofs run` and `ofs resume` when their
task ends. The number is read from the factory's present files, so a change of it holds for the
turns there are. A factory whose files cannot be read keeps its results until they can. The record
stays, and who reads it is told that the results are not kept any more.

**What is left out** is in [harness.md](harness.md#what-came-back): the middle of a large text, a
large picture, secrets and the contents of secret files.

A turn without the field recorded nothing, and reading it says so: one from before results were
kept, one whose driver keeps none, and the turns that write a title, choose a branch or judge. A
turn that failed or was refused at a usage limit has no `turn.completed` and leaves no file, and
reading it says that it did not complete. A runner that was killed in a turn
leaves a file that no event names, which goes after the same days.

#### Where a turn or a command ran

`place` is a short name of the machine the process of a turn or a command ran on. There is one today,
`local`: the machine of the runtime. An event without the field was written before it existed and
reads as `local` (`placeOf` in [`src/model/place.ts`](../src/model/place.ts)).

It is on one event of each: `turn.started` for a turn, `command.started` for the command of a
command stage, `finally.started` for a step of `x-ofs.finally`, and `check.ran` and `setup.ran`,
which are the only event of a check and of a setup step. The event that ends a turn or a command
does not repeat it: `turn.completed` is of the last `turn.started` before it with its `sessionKey`
and `attempt`, `command.ended` and `finally.ended` of the last start of their kind in the task. The
turn that writes a task's title has no `turn.started` and reads as `local`. A `check.ran` with
`passedBefore` has the fields of the run it counts, its place too.

A command the runtime runs without an event of its own that starts it has no place in the log: the
one of a gate's `x-ofs.openIf`, those of a [proof](#proof), and the setup and checks of a benchmark
trial. [`ofs numbers`](cli.md#ofs-numbers---factory-f---since-time---json) sums time, cost and agent
hours by place.

#### The turn a runner is running now

While a turn runs, none of that is in the log yet: the only event of it is its `turn.started`.
The runner records the turn and the tool calls it has reported so far in a row of the state
store's `live_turns` table — the task, the conversation, the **id of that `turn.started`**, the
runner (the owner of the task's lease), when the turn started and when the row was last written
(both from the machine's clock, as a turn's `durationMs` is), the calls with their times
(394) and, of a command that still runs, the last lines it wrote where its agent reports them
([harness.md](harness.md#while-a-turn-runs)), the newest of what the agent thought, and the ids of
the messages of people the agent has in this turn. The row is written when the
turn starts, when the agent takes a message, and at most once every two seconds
while the calls change or the agent thinks (`LIVE_TURN_WRITE_MS`): the runner's process writes it synchronously, so
the agent's messages must not wait for the store's writer on every tool call. The write never
waits for another process at all (its busy timeout is zero), and one that did not happen is tried
again — by the next tool call, which is then written at once, and by a flush of its own — because
what it failed to write is the start of a command that may run for forty minutes, or the end of
one that has stopped. The row is deleted in the step that stores the turn and appends its events,
so that a reader finds a turn's calls in the record or in the stored turn at every moment and never
in both; a turn that ends without such a step (it failed, or its run was stopped) has its row
deleted when it returns. Nothing is written after a run was stopped.

Only the **owner** of the task's lease writes the row, and a runner deletes only its own, so a
runner that lost the task to a successor can neither overwrite nor remove the successor's record.
A runner that is killed in the middle of a turn leaves its row behind; the next turn of that
conversation overwrites it, and until then it misleads no reader: what makes a row a *running*
turn is the task's lease, which a dead runner stops renewing, and the row is read only for the
`turn.started` whose id it carries ([cli.md](cli.md#a-turn-that-is-running)).

**It is not an event.** A single tool call never becomes an event of the task's log: the log
holds each turn's total, and putting every call into one would double what the transcript already
keeps (384). Nothing reads `live_turns` to decide what a task owes or to rebuild its state; it
only lets a report made in another process, and a task's pages in the control room, say what a
turn that has not ended is doing ([cli.md](cli.md#where-a-tasks-time-went-ofs-show-task---times),
[ui/task.md](ui/task.md)). A task whose log an older
runtime wrote has no such row, and its report is the one the log alone gives.

**It is not a migration either**, and `SCHEMA_VERSION` is unchanged by it: the table is created
(`CREATE TABLE IF NOT EXISTS`) when a writable command opens the store. A migration would leave
every store on the machine a version behind until something wrote to it, and a store of an older
version is **rejected** when opened read-only — which is how the control room and the MCP server
open them, so the whole task list would be empty in the meantime. A read-only open of a store
this runtime has never written finds no table and reports no running turn, and a runtime without
this feature reads a store that has the table exactly as before.

#### What a turn cost

The `usage` of `turn.completed` (the same shape in the transcript and in
`TurnResult`):

| Field | Meaning |
| --- | --- |
| `inputTokens` | Every input token of the turn, cached reads and cache writes included. |
| `outputTokens` | Output tokens of the turn. |
| `cachedReadTokens` | Part of `inputTokens`: tokens read from the prompt cache. |
| `cachedWriteTokens` | Part of `inputTokens`: tokens written to the prompt cache. |
| `costUsd` | The cost the **adapter reported** for the turn, in USD. |
| `sessionCostUsd` | The total the adapter reported at the end of the turn, in USD: cumulative for the session with some adapters. `costUsd` is this turn's share of it ([harness.md](harness.md)). Never summed. Absent in a log written before it was recorded. |
| `estimatedCostUsd` | The cost the **runtime estimated**, in USD, when the adapter reported none. |
| `estimatePrices` | The prices that estimate used: `model` (the id the price was matched under), `source` (`default` or `config`), and `input`, `cachedInput`, `cacheWrite`, `output` in dollars per million tokens. |

Every field is optional: a turn carries the token fields its adapter reported,
and a turn whose adapter reported no usage at all has no `usage`.

**A reported cost and an estimate are never the same field.** When the adapter
reports a cost, the runtime writes `costUsd` and no estimate: a reported cost is
never overwritten and never estimated over. When it reports tokens but no cost
and the turn's model has a price
([config.md](config.md#token-prices-and-the-estimated-cost-of-a-turn)), the
runtime writes `estimatedCostUsd` and `estimatePrices` instead. When there is
neither, the turn is **not reported** — which no reader counts as zero.

The estimate is computed once, when the turn's usage is recorded, from the tokens
that same turn records: cached reads and cache writes are priced at their own
rates and taken out of the input tokens, and the rest at the input rate. Because
the prices are kept with it, a later correction to the price table does not
rewrite what an old turn was estimated at.

Every field but `costUsd`, `inputTokens`, `outputTokens` and the later
`sessionCostUsd` is new in 0.2.5. A log written before it loads, replays and
verifies unchanged; its turns simply have no cached split, and they are **not** estimated from the input total alone
(decision `360`).

### Command stages

Module: [`command.ts`](../src/exec/events/command.ts).

A stage with `x-ofs.run` ([execution.md](execution.md)) runs a command instead of
an agent turn, so it has no `turn.*` and no `session.*` events of its own. Its
accepted outputs are an ordinary `output.accepted`.

| Type | Payload | When |
| --- | --- | --- |
| `command.started` | `visit`, `shell`, `command`, `cwd?` (`x-ofs.run.cwd` as written), `outputsFile` (the file of this run, relative to the factory folder), `run?` (which run of the visit it is, for a stage with `x-ofs.run.retry`), `place?` ([where it ran](#where-a-turn-or-a-command-ran)) | right before the command starts |
| `command.ended` | `visit`, `exitCode`, `timedOut`, `durationMs`, `result`, `output` (TextRef, always a blob), `reason?`, `run?` | the command ended, however it ended |
| `command.retry_scheduled` | `visit`, `run` (the run that just ended), `exitCode`, `intervalSeconds`, `dueAt` (ISO time of the next run), `firstStartedAt` (ISO time of the first run of this visit), `maxRuns?`, `timeoutSeconds?`, `unchangedSeconds?` (held against the time since the first of the visit's latest events with this same `note`), `note?` (what the command said it waits for, one line of at most 200 characters; 830) | a run ended with a code mapped to `retry` and the task waits |

`result` is `success`, `fail` (a code the stage maps to fail), `retry` (a code it
maps to `retry`, see
[execution.md](execution.md#running-a-command-again-later)), `unlisted` (a code it
does not list and that no `default` entry covers), `timeout`, `not-started` (the
shell could not be run) or `bad-outputs` (the outputs file cannot be read, is not
one JSON object, or does not match `x-ofs.outputSchema`). Anything but `success`
and `retry` fails the task, and `reason` is what the task's failure says: which
end it was, the exit code (`none` for a timeout and for a shell that never ran)
and where the output is.

`command.retry_scheduled` is what makes a wait durable. The task's status becomes
**`waiting_retry`** and its `tasks.retry_due_at` row holds `dueAt`, so a process
that starts in the middle of a wait resumes at that time and not a full interval
after its own start; a `command.started`, a `task.retried` and every end of the
task clear the row again, and `rebuildTaskState` and `ofs verify` follow the same
rule. A due time already past runs the command once, not once per missed
interval. The limit that ends the waiting is in the payload, so a reader can tell
how much of it is left without the factory file. `renderTrace` leaves the due time
out and names the interval and the run, so a trace does not change with the clock.

`command.started` is written **before its step ends**, like `turn.started`, but
it is not information only: a log that holds one with no `command.ended` after it
says the runtime died while the command ran, and the runtime then refuses to run
that command again by itself (the crash rule in
[execution.md](execution.md#a-command-stage)). `ofs retry` clears it: a
`task.retried` after a dangling start lets the command run again. For the same
reason `renderTrace` keeps it, unlike `turn.started`.

`turn.started` is **written before its step ends**, in a transaction of its own,
and so is `session.configured` (its row above), information only like it. Every
other event of a step is written when the step
ends, which is right for its result but leaves a turn of twenty minutes
invisible: nothing in the log, the timeline or the live stream would say whether
the task is working or stuck, or on which worker, adapter and model. Its
envelope carries the `worker`, `adapter` and `model` the turn runs on as far as
the runtime knows them before the turn (`turn.completed` may carry a model the
adapter reported instead), and it uses no name `turn.completed` does not.

It is **information only**. Replay, resume after a crash, the visit and attempt
counters, the cost totals and every reader of `turn.completed` behave exactly
the same whether it is there or not; `rebuildTaskState` ignores it, and a log
written before it existed loads and replays unchanged. A turn that was started
and never completed (the process died) is simply asked again on resume, which
writes a second `turn.started`: nothing counts the first one as a turn. For the
same reason `renderTrace` leaves it out, with the other bookkeeping: a trace
that held it would differ between a run and the same run after a crash.
`ofs log` shows it.

### Documents

A document attached to a task ([execution.md](execution.md#documents-of-a-task)): a spec, a
design or a mock-up as a self-contained HTML page, Markdown or plain text. The **content is never
in the event**: it is written once to `factories/<id>/blobs/<sha256>`, like every other large
text, and the event holds what the list needs. No cache table is written from these events, so
`rebuildTaskState` and `ofs verify` have nothing more to compare (decision 262); the
`document.attached` events of a task *are* its list of documents.

| Type | Payload | When |
| --- | --- | --- |
| `document.attached` | `name` (unique in the task), `title` (the HTML `<title>`, the first Markdown heading, or the name), `kind` (`html` / `markdown` / `text`), `size` (bytes of the text), `sha256` (the blob is `blobs/<sha256>`), `version` (1, then 2, 3, … for the same name), `by` (`{ kind: "person" }` or `{ kind: "stage", stage, visit }`) | one per document: with `task.created` for `ofs run --attach` and the MCP tool `start_task`, or in the step that ends a stage with `x-ofs.documents`, after its commit and before `stage.ended` |
| `document.not_found` | `visit`, `paths` (the entries of `x-ofs.documents` that were not there, as the stage wrote them) | a stage completed and a file it listed was not there. Not an error: the stage may have had nothing to write (decision 263) |
| `document.refused` | `visit`, `path` (the entry of `x-ofs.documents`, as the stage wrote it), `reason` (the rule it broke, in a sentence) | one per file a **command stage** listed that could not be attached: too large, of another kind, outside the folder, unreadable, or over the total of the task. The stage ends and the task goes on (1026); on a stage an agent works the same file fails the attempt, and `output.rejected` says why |
| `document.not_written` | `visit`, `name` (the document's, in the task), `reason` (what went wrong) | one per document whose copy could not be put into the task's scratch folder before a turn of a stage ([execution.md](execution.md#documents-of-a-task)). Appended with that turn's `turn.started`; the turn runs without the file, and a turn that is asked again says it again if it is still so |

| Type | Whose [`actor`](#who-caused-an-event) |
| --- | --- |
| `document.attached` | who started the task, on a document given with it; a stage's document has none |

Attaching a name again adds a **version**; the earlier one stays in the log and can still be read
(`ofs document <task> <name> --version n`). Nothing is ever deleted. A person's attachment is
marked `by: { kind: "person" }`, with the same marking of who asked that `task.created` carries —
that is, the request's own, since the runtime records no `by` or `channel` for creating a task.

### Delivery

The push of the task's branch and the pull request the runtime opened or updated
([delivery.md](delivery.md)). **No URL of a remote is ever in an event**: a remote URL can carry a
credential, so a remote is named by its repository, the remote's name in the checkout and its
host. The URL of a pull request is public and is kept. No cache table is written from any of
these events, so `rebuildTaskState` and `ofs verify` have nothing more to compare
(decision 295): the task's delivery *is* its last `deliver.pull_request`.

**No token is ever in an event either.** A delivery that acts as a named identity
([delivery.md](delivery.md#the-identity-a-delivery-acts-as)) carries the identity's **name** and
nothing else of it: never a token, a key, a key's path or a JSON Web Token. Every text these
events are built from comes out of a `gh` run that was scrubbed of the token and of that JSON Web
Token first.

| Type | Payload | When |
| --- | --- | --- |
| `deliver.started` | `visit`, `attempt`, `repository` (`owner/name`, with the forge when declared), `remote` (its name in the checkout), `host?` (absent when the remote's URL is not a forge URL), `branch` (the task's, from `workspace.prepared`), `base` (the target branch, never pushed), `again?` (`true` when the log holds a delivery with no end), `identity?` (the name of the identity the delivery's `gh` commands act as, when it is not the reserved `default`) | in its own transaction, right before anything is pushed |
| `deliver.pushed` | `visit`, `attempt`, `repository`, `remote`, `host?`, `branch`, `commit` (what the remote now holds) | the task's branch, and only it, reached the remote |
| `deliver.pull_request` | `visit`, `attempt`, `action` (`opened` or `updated`), `url`, `number`, `base`, `head`, `commit` (the commit the head was pushed at), `draft` (whether it is a draft now), `readied?` (`true` when this delivery took it out of draft: `x-ofs.deliver.ready` with an approving review in the log), `identity?` (as above) | `gh` opened the pull request, or updated the one that was open |
| `deliver.failed` | `visit`, `attempt`, `cause` (`gh-missing`, `not-signed-in`, `remote-moved`, `bad-key-functions`, `unknown-identity`, … — the table in [delivery.md](delivery.md#when-it-cannot-be-done)), `reason` (one sentence for a person, with no credential) | the delivery could not be finished; the stage's attempt fails with `reason`, and the task at once when a new try cannot change it (a `task.failed` in the same step) |
| `deliver.nothing` | `visit`, `attempt`, `branch` (the task's), `head` (its commit), `base` (the target branch), `commit` (the commit of the base that holds everything the branch does) | there was nothing to deliver ([delivery.md](delivery.md#nothing-to-deliver)): nothing was pushed, there is no `deliver.started` before it, and the attempt did not fail |
| `deliver.stack_linked` | `visit`, `attempt`, `onto` (the task this one is on top of), `urls` (the pull requests of the stack, bottom to top; the last one is this task's), `result` (`created` or `added`), `stack?` (the stack's own URL or number, when `gh stack link` printed one) | `gh stack link` made the stack, or added this pull request to the one that exists |
| `deliver.stack_skipped` | `visit`, `attempt`, `onto`, `base` (the target branch it was opened against instead), `reason` (the parent has not been delivered, or its pull request is merged or closed) | the task is on top of another one and was delivered as an ordinary pull request |
| `deliver.stack_failed` | `visit`, `attempt`, `cause` (`stack-extension-missing`, `stack-failed`), `reason`, `urls` (what the command was given, bottom to top) | the stack could not be made; the attempt fails and the pull request stays open |
| `deliver.artifact_published` | `visit`, `attempt`, `name` (its fixed name on the pull request), `kind` (`evidence`, `review` or `document`), `type` (`embedded_html` or `generic`), `bytes` (of the body, UTF-8), `commit` (the delivered commit the artifact is tied to), `result` (`created` for the first publish of that name, `replaced` for a later one, `unknown` when the answer carried no status line), `identity?` (as above) | one per document the delivery published on the pull request |
| `deliver.artifact_skipped` | the same fields without `result`, plus `cause` (`too-large`, `publish-failed`, `content-missing`, `log-text`) and `reason` (one sentence for a person, with no credential) | one per document the delivery did not publish; the delivery and the task go on either way |
| `deliver.synced` | `visit`, `attempt`, `outcome` (`current`, `merged`, `conflict`, `refused`, `blocked` or `failed`), `base?` (the target branch), `remote?` (its name in the checkout), `head` (the commit before the sync: the one the review saw, or the merge checked last), `target?` (the target's head as fetched), `held?` (`true` when the target holds every commit of `head` already), `merged?` (the merge commit the runtime made, which the branch moves to before the checks: the commit they run on and the push is pinned to), `overlap?` (files both sides changed that git merged without a conflict, at most 50) and `overlapCount?` (when there were more), `overlapUnread?` (`true` when git could not list the files the two sides changed: unknown, not empty), `conflicts?` and `conflictCount?` (the files git could not merge), `reason?` (why the sync did not happen or was refused, in the runtime's words: no output of git, no URL), `fetchMs?`, `durationMs`, `recheck?` (`true` for the last look just before the push, on the base the delivery asks for; recorded unless it found in place the base and target the attempt's newest sync named) | a stage with `x-ofs.deliver.sync` brought the task's branch up to date with its target before its first check of an attempt, or looked at it again just before the push ([delivery.md](delivery.md#syncing-with-the-target-branch)); `conflict` and `refused` go back through `rework`, `blocked` (also a checkout configuration that declares a filter, and a last look whose target kept moving past three rounds of checks, recorded with no merge) rejects the attempt with nothing pushed, a `merged` or a recorded `current` last look runs the checks again, and a `failed` last look lets the push go on |

The stack events come **after** `deliver.pull_request` and only for a task started on top of
another one ([delivery.md](delivery.md#a-task-on-top-of-another-task)). A task's pull request is in
a stack when the last of the three in its log is `deliver.stack_linked`.

The artifact events come after `deliver.pull_request` too, and only for a stage that turned
artifacts on ([delivery.md](delivery.md#pull-request-artifacts)): every document that was published
first, then every one that was not. No body is in an event — a document's text stays in the
factory's blobs or is rendered again from the log — and neither event ever fails the delivery or
the task. Each delivery publishes the same names again, so **the round after the last
`deliver.started` is what the pull request holds now**; what a reader is shown comes from that
round alone.

`deliver.started` is written before the push for the same reason as `command.started`: a log that
holds it with no end says the runtime died mid-delivery. Unlike a command stage, the delivery
**is** done again by the next process — a second push of the same branch changes nothing, and
"find, then create or edit" finds the pull request the dead process opened. Both deliveries are in
the log, the second with `again: true`.

### The steps of `x-ofs.finally`

The steps the runtime runs each time a task reaches an end
([execution.md](execution.md#steps-that-run-when-the-task-ends-x-ofsfinally)).
They belong to the task, not to a stage, so their envelope carries no `stage`.

| Type | Payload | When |
| --- | --- | --- |
| `finally.started` | `end` (`completed`, `failed` or `cancelled`), `endSeq` (seq of the event of that end), `step` (its name), `index` (position in the list), `shell`, `command`, `cwd?`, `place?` ([where it ran](#where-a-turn-or-a-command-ran)) | right before the step starts |
| `finally.ended` | `end`, `endSeq`, `step`, `index`, `exitCode`, `timedOut`, `durationMs`, `result` (`success`, `fail`, `timeout` or `not-started`), `output` (TextRef, always a blob), `reason?` | the step ended, however it ended |
| `finally.owed` | `end`, `endSeq`, `steps` (the names of the steps still to run, in order) | once per end, before the first step a process runs for it |
| `finally.not_run` | `end`, `endSeq`, `steps` (the names of the steps not run, in order), `from`, `to` (the digests the task ran under and the files had), `reason` | old logs only, no longer written: the factory's files had changed, and the runtime had no copy of the task's |

`endSeq` says **which end** a run belongs to: a task that ends, is retried and
ends again runs the steps again, and each run names the end event it followed.
Nothing about the task changes: a step that did not succeed is reported by
`ofs show` and the control room's API, and the status, the result and the failure
reason stay as the end made them, so `rebuildTaskState` and the cache tables have
nothing to derive from these events.

`finally.started` is written before its step, for the same reason as
`command.started`: a log that holds one with no `finally.ended` says the process
died while that step ran, and the runtime never runs that step again. The next
process that looks at the factory runs the steps of that end that have neither
event.

It runs them as the task's copy of the factory declares them
([`execution.md`](execution.md#the-factory-a-task-runs-under)). Without a copy it runs none and
writes nothing on the finished task.

### The steps of `x-ofs.setup`

The steps the runtime runs once per task, before its first stage
([execution.md](execution.md#steps-that-run-once-before-the-first-stage-x-ofssetup)).
Like the steps of `x-ofs.finally` they belong to the task, so their envelope carries no `stage`.

| Type | Payload | When |
| --- | --- | --- |
| `setup.ran` | `step` (its name), `index` (position in the list), `shell`, `command`, `cwd?`, `exitCode`, `timedOut`, `durationMs`, `result` (`success`, `fail`, `timeout` or `not-started`), `output` (TextRef, always a blob with its head and tail, as a check's), `reason?`, `place?` ([where it ran](#where-a-turn-or-a-command-ran)) | the step ended, however it ended |

The log is what says the setup is done: a later run of the task runs no step that has a
`setup.ran` with `success` since the last one without it, and none at all once a `stage.started`
is in the log. A step that did not succeed is followed by the `task.failed` it caused
(`step: "setup"`), so `rebuildTaskState` reads the task's status from that event as from any
other end; `setup.ran` itself changes nothing in the cache tables. A process that dies while a
step runs leaves no `setup.ran` for it, so the next run runs that step again. A factory without
`x-ofs.setup` writes none.

### Gates

Module: [`gate.ts`](../src/exec/events/gate.ts).

| Type | Payload | When |
| --- | --- | --- |
| `gate.evaluated` | `gate`, `open`, `how` (`unconditional` / `openIf` / `model` / `autonomy`: the gate opens and has a policy, whose `autonomy.assessed` follows; `command`, `exitCode` and `reason` are still there when a command or a worker opened it), `command?`, `exitCode?`, `reason?` | a gate was checked at stage completion |
| `gate.rejected` | `gate`, `attempt`, `reason` | the worker's gate decision was not `{ "open": boolean }` |
| `gate.opened` | `gateId`, `gate`, `mode` (`requested` / `completion` / `limit`), `prompt`, `expectedOutputs`, `answers?`, `answeredBy?` (`person` when the gate's `x-ofs.answeredBy` refuses delegates), `presented`, `question?`, `visitLimit?` (`mode: limit`: the facts below). The `prompt` of a `completion` gate is the gate's own, with the task's open [recorded decisions](execution.md#recorded-decisions) listed under it when it has any. The `prompt` of a `requested` gate is the agent's question, which `question` holds too, and its `presented` is empty; in a log written before this, `prompt` is the gate's own and `presented` the question | a gate opened; the task waits |
| `gate.answered` | `gateId`, `gate`, `choice?`, `text?` (the answerer's exact words), `by` (`human` for a person, `delegate` for a delegate of one), `channel` (e.g. `cli`), `interactive?` (whether the command ran in an interactive terminal), `delegate?` (the delegate's name, when `by` is `delegate`), `rule?` (the `factory`, `gate`, `stage` and `answers` of the machine config's rule that allowed that delegate, as declared), `criteria?` (`ofs answer --criteria`: the acceptance criteria that replace all of the task's from this event on, a list of `{ id, text }` as on `task.created`; the criteria in force at any point of a log are those of the last `gate.answered` before it that has the field, else those of `task.created`. An answer refused because it may not carry criteria is not logged), `criteriaOps?` (beside `criteria`: how that list came from the one in force before the answer, a list of `{ op: "add", id, text }`, `{ op: "remove", id }` and `{ op: "change", id, text }`. An id names one criterion for the whole task: a kept criterion keeps its id and a new one takes the number after the highest the log has used. `criteria` is what is in force; a reader of single items (`criteriaHistory`) uses the ops when they give `criteria` from the list before, and otherwise reads the answer as a whole replacement, as it does for a log written before this field, where each replacement starts at `AC1` again) | `answerGate` (a person) or `answerGateAsDelegate` (a delegate, 331) |
| `gate.answer_rejected` | `gateId`, `gate`, `choice?`, `text?`, `by`, `channel`, `delegate?`, `reason` (`invalid-choice`, `empty-answer`, `already-answered`, `task-closed`) | `answerGate` refused an answer (an unknown gate id has no task to log it on) |
| `gate.reopened` | `gateId`, `gate`, `differences` (the kinds `ofs verify` reported for the gate, e.g. `gate-answered-without-event`), `found` (`ofs verify`'s sentence for each, as it was before the row was cleared; a text by length and digest only), `reason` (which gate, and the commands a person runs) | the next `run` found the gate's row saying answered while the log does not hold that answer; the row's answer is cleared, the gate is open again and the task waits (decision 254). Its own step, `step.committed` with step `gate.reopened` and status `waiting_gate`. Or `ofs retry` of a task that the gate's answer had cancelled (1020): `differences` and `found` are empty, and the event is written between `task.retried` and that step's `step.committed` |
| `gate.resumed` | `gateId`, `gate`, `mode`, `atVisitLimit?` (as on `edge.chosen`, when `again` let a delivery's return through and so no edge carries it) | the next `run` picked up the answer |
| `gate.noted` | `gateId`, `gate`, `text` (one line, at most 200 characters), `by` (`human` / `delegate`), `channel`, `interactive?`, `delegate?`, `rule?` (as in `gate.answered`) | someone said they are looking at this open gate (`ofs gate note`, `391`). It answers nothing and holds nobody back from answering |
| `gate.note_cleared` | `gateId`, `gate`, `text` (the note that was withdrawn), `by`, `channel`, `interactive?`, `delegate?`, `rule?` | the note of an open gate was withdrawn (`ofs gate note <gate> --clear`) |

| Type | Whose [`actor`](#who-caused-an-event) |
| --- | --- |
| `gate.answered`, `gate.answer_rejected` | who answered: a person, a delegate, or the runtime for the script of a benchmark |
| `gate.noted`, `gate.note_cleared` | who wrote or withdrew the note |

A gate's note is kept in the log and nowhere else: no row and no column holds one, so a reader
folds `gate.noted`, `gate.note_cleared` and `gate.answered` and shows the newest note nothing
ended (`391`). A newer note replaces the older one for readers while the log keeps every one;
an answered gate shows none. Whether a note is **stale** is computed when it is read, from the
event's time and the reader's clock (older than 30 minutes), and is never written. A note **holds no task back and decides
nothing about an answer**: the only place the executor meets these two events is the check it makes
before a task leaves a gate (`verifyGateAnswer`, decision 254), which replays the whole log and so
folds them with the rest; a note that the replay accepts changes neither who may answer the gate
nor whether the task may go on. A note the replay **cannot** accept is a log nobody could have
written through the runtime, and that keeps the task at its gate exactly as any other log that
does not rebuild does (decision 254) — which is what a tampered log is supposed to do.

`ofs verify` replays both. The rebuild it compares the rows against folds them exactly as a reader
does — the gate it rebuilds carries the note that stands on it — and compares none of it against
the tables, because no row and no column of a note exists to disagree with: a task whose gate was
noted, noted again and cleared verifies clean. What the replay does report is a log that cannot
have been written by this runtime: a note on a gate the log never opened, or on one the log says
was already answered, is reported as `log-unrebuildable`, like an answer before its gate
(`391`).

`mode: limit` is the gate the runtime opens itself when an edge, or the return of
a delivery, would enter a stage past its limit and the stage asks for a gate
(`x-ofs.atVisitLimit`, [execution.md](execution.md#the-gate-at-a-visit-limit)).
No factory declares a gate of that name or that mode, and `ofs validate` refuses
one that tries (`x-ofs/gate-name-reserved`). Its `answers` are `accept`, `again`
and `stop`, without `accept` when `visitLimit` has none. Its `presented` is the
outputs of the stage the edge leaves, or the end of what the delivery reported,
and `visitLimit` holds the facts of the limit:

| Field | Meaning |
| --- | --- |
| `from` | The stage the edge leaves, or `start` when it leaves a scope's `start`; the delivering stage for a return |
| `to` | The stage that reached its limit: the target of the edge or the return |
| `visit` | The visit that would have been, counted over every entry |
| `towardLimit?` | How many entries `maxVisits` would count, or counts so far beside `maxTargetRounds`; only when that is fewer than `visit` |
| `maxVisits` | The limit, which no answer changes |
| `maxTargetRounds?` | Set when the bound of the rounds the target caused was reached, and not `maxVisits` |
| `accept?` | The forward edge the answer `accept` takes (`x-ofs.atVisitLimit.accept`): a stage, or `end`. Absent for a delivery's return and at `maxTargetRounds`: nobody may accept such work |
| `choice?` | How the held edge was chosen: `how`, and `choice`, `reason` and `condition` as `edge.chosen` records them. Absent for a delivery's return |
| `options` | The edges the choice was made from (`[{ to, when? }]`, the full list); empty for a delivery's return |
| `sentBack?` | Why a delivery sent the task back: `reason`, and for a conflict `files` (at most 50) and `fileCount` |

### Measure (scorers and benchmarks)

Module: [`measure.ts`](../src/exec/events/measure.ts).

Written after a task's run, into that task's log (only the judge turns of
[a gate's policy](#the-policy-of-a-gate) come while it runs). They never change the task's state:
`rebuildTaskState` ignores them. See [`measure.md`](measure.md).

| Type | Payload | When |
| --- | --- | --- |
| `turn.started` with `kind: judge` | as above | right before a judge turn is asked, on its own, as for every other turn |
| `turn.completed` with `kind: judge` | as above (`sessionKey` is unique per judgement) | a judge turn returned. Envelope: `worker` is `scorer:<slug>` (or `scorer:correctness`), `runId` is `<task>/score` (or `<task>/judge` in a benchmark trial) |
| `score.rejected` | `scorer` (name), `slug`, `target` (`{ kind: worker / stage / task, name? }`), `attempt`, `reason` | the judge gave no `ofs-result` block or a label the scorer does not define; it is asked again |
| `score.recorded` | `scorer`, `slug`, `target`, `label`, `score`, `passingScore`, `passed`, `reason`, `validated`, `rubricDigest`, `attempts` | a verdict. `validated` says whether the scorer was validated for this `rubricDigest` and this judge's model at that time; a reader decides it anew. A scorer's score also has `independence` (the judge's model against the one that did the work: `different-family`, `different-model` or `same-model-new-session`) and `code` (`given: true` with the `commits` the judge was given, or `given: false` with a `reason`); a benchmark trial's and an older one have neither. The built-in benchmark judge uses slug `correctness` and digest `built-in` |
| `score.repeated` | `scorer`, `slug`, `target`, `run`, `of`, `first` (the id of the `score.recorded` it is compared with), `same`, `label`, `score`, `passed`, `reason`, `rubricDigest`, `attempts` | `ofs score repeat` had a scored task judged a second time. `same` is whether the label is that of `first`; `of` is how many calls make the `run` whole. It is no score |
| `score.failed` | `scorer`, `slug`, `target`, `attempts`, `reason`, `run?` (of `ofs score repeat`) | no valid label within the bound |
| `bench.setup.ran` | `copy` (`agent`: before the agent starts; `exam`: where its change is graded), `step`, `command`, `result`, `exitCode`, `timedOut`, `durationMs`, `output` (TextRef, a blob), `reason?` | a step of the factory's `x-ofs.setup` ran in a copy of a benchmark trial (benchmark store only) |
| `bench.check.ran` | `name`, `command`, `passed`, `exitCode`, `timedOut`, `durationMs`, `output` (TextRef, a blob) | a benchmark task's outcome check ran on the agent's change in a fresh copy (benchmark store only) |
| `bench.trial.ended` | `runId`, `suite`, `configuration`, `task`, `trial`, `outcome`, `reason?`, `examTouched?` (files of the exam the change touched), `ownPages?` (pages of the task's repositories the agent opened) | a benchmark trial ended (benchmark store only) |

While a scorer is not validated, a reader's copy of its `score.*` events has a `hidden` field
(`why`, `graded`, `labelled`, `needs`, `cost`) and none of `label`, `score`, `passed` and `reason`
(a `score.failed` and a `score.rejected` keep a `reason` without the judge's words), and the `reply`
of its judge's `turn.completed` is replaced by a notice. The stored event has no such field and is
complete ([measure.md](measure.md#hidden-until-validated)). A task that was started with such grades
([improve.md](improve.md#judges)) is read without them too: in the `request` of its `task.created`, the
`prompt` of its `turn.completed`, the `cases` and `evidence` of `improvement.asked`, the `cases` of
`improvement.proposed` and the `log` of `task.from_proposal`.

| Type | Whose [`actor`](#who-caused-an-event) |
| --- | --- |
| `score.recorded`, `score.failed` | who ran `ofs score` or `ofs bench` |
| `score.repeated` | who ran `ofs score repeat` |

Scripted gate answers of benchmark trials are ordinary `gate.answered` events with
`by: benchmark-script` and `channel: benchmark`.

### Benchmark runs

Module: [`benchmark.ts`](../src/exec/events/benchmark.ts).

The log of a [queued benchmark run](measure.md#a-queued-run), in the factory's benchmark store under
the run's id (`b-…`) in place of a task's. There is no state row: every reader folds these events
(`src/measure/bench-run.ts`). Each trial is also a task of that store, with a log of its own.

| Type | Payload | When |
| --- | --- | --- |
| `bench.run.queued` | `name`, `suite` (`{ slug, name, version }`, the version a sha256 of its manifest), `factory` (`{ commit, branch? }`), `configurations`, `tasks`, `trials`, `kind` (`comparison` or `try-out`), `leftOut?` (`[{ task, reason }]`: the tasks a comparison does not take) | a person queued the run: the plan it follows |
| `bench.run.hurried` | none but `actor` | a person put its trials ahead of the tasks that wait |
| `bench.run.cancelled` | none but `actor` | a person cancelled it: no further trial starts |
| `bench.run.trial.started` | `configuration`, `task`, `trial`, `index` (names its files; never used twice) | the runner starts a trial |
| `bench.run.trial.ended` | the same, `outcome`, `ran`, `timedOut?` (its agent was stopped at the time limit), `cut?` (it was stopped before its end and is run again), `reason?`, `durationMs?`, `costUsd?`, `costUnknown?` (its runner was killed, and what it cost is lost), `judgeLimitedBy?` (the judge's agent was at its usage limit: the verdict is open) | a trial ended |
| `bench.run.trial.judged` | `configuration`, `task`, `trial`, `index`, `graded?`, `notRun?` | the judge was asked again about an ended trial whose verdict was open. `graded` says that it gave one, and not which; `notRun` says why there is none |
| `bench.run.waiting` | `reason`, `agent?` and `configuration?` (the agent at its usage limit, and the configuration whose trial tries again) | the run cannot go on now, and tries again by itself |
| `bench.run.ended` | `state` (`succeeded`, `failed` or `cancelled`), `reason?` | the run is over. Its report is written, except for a run cancelled before its first trial and for a cancelled one whose factory cannot be read any more |

| Type | Whose [`actor`](#who-caused-an-event) |
| --- | --- |
| `bench.run.queued`, `bench.run.hurried`, `bench.run.cancelled` | the person, at a terminal or in the control room |

### Checks of a benchmark task

What [the checks](measure.md#checking-a-task) of a suite's tasks found, in the same store and
module, each check under an id of its own (`c-…`). `src/measure/task-state.ts` folds them. Every
payload has `suite`, `task` and `version`, the sha256 of the task's file with its exam.

| Type | Payload besides | When |
| --- | --- | --- |
| `bench.task.check.started` | `check` (`names`, `exam`, `faults` or `request`) | a check begins. One without a result was stopped, and is made again |
| `bench.task.checked` | `check`, `passed`, `problems`, `faults?` (`noticed`, `through`, `notRun`, each a list of files, and `leftOut`, the number over the limit) | code decided a check |
| `bench.task.read` | `examAsks`, `requestAsks`, `adapter`, `model` | a model listed what the exam asks for and the request does not say, and the other way round. The turn is in the same log |
| `bench.task.decided` | `accepted`, `reason` | a person decided on that list |

| Type | Whose [`actor`](#who-caused-an-event) |
| --- | --- |
| `bench.task.check.started`, `bench.task.checked`, `bench.task.read` | who ran `ofs bench check` |
| `bench.task.decided` | the person, at a terminal |

### Proof

Module: [`proof.ts`](../src/exec/events/proof.ts).

Written by plan and evidence stages ([`proof.md`](proof.md)). They never change the task's
state: `rebuildTaskState` ignores them. Types: [`src/proof/types.ts`](../src/proof/types.ts).
`proofSummary(events)` ([`src/proof/summary.ts`](../src/proof/summary.ts)) reads them.

| Type | Payload | When |
| --- | --- | --- |
| `proof.plan.recorded` | `visit`, `planDigest` (sha256 of the canonical JSON of `plan`: keys sorted, no spaces), `gate` (the approving gate), `approve` (its approving answers), `plan` (`{ criteria: [{ id, text, proof }] }`, `proof` null when the criterion has none; agent-written result keys removed), `unproven` (ids without a proof), `commands` (every command the runtime will run, one labelled line each, as shown at the gate) | a plan stage's outputs were accepted; in the same step as `output.accepted`, before `stage.ended` |
| `proof.plan.approved` | `planDigest`, `planStage`, `planVisit`, `gateId`, `gate`, `choice`, `by` | the next `run` after a person answered the plan gate, opened after that plan in the same visit, with an approving answer; in the step of `gate.resumed` |
| `proof.agent_evidence.ignored` | `visit`, `attempt`, `keys` (paths such as `outputs.evidence`, `outputs.x-proof.criteria[0].status`), `digest` (sha256 of the canonical JSON of the ignored values; the values are not copied) | a plan or evidence stage returned results or evidence of its own |
| `proof.evidence.collected` | see below | one per criterion of the approved plan, after an evidence stage's checks passed and the runtime committed its work |
| `proof.tamper.flagged` | `visit`, `attempt`, `criterion`, `repository`, `file`, `change` (`modified` / `deleted`), `baseCommit`, `headCommit` | a test file named in a `test` proof existed on the base commit and the task modified or deleted it |

| Type | Whose [`actor`](#who-caused-an-event) |
| --- | --- |
| `proof.plan.approved` | who gave the gate answer that approved the plan |

`proof.evidence.collected` payload:

| Field | Meaning |
| --- | --- |
| `visit`, `attempt` | The evidence stage's visit and attempt. A later attempt's events replace an earlier one's. |
| `planDigest` | The approved plan the evidence is for. |
| `criterion`, `text` | The criterion's id and text. |
| `type` | `command`, `test`, `screenshot`, `video`, `metric`, `artifact`, `human`, or null (no proof). |
| `status` | `passed`, `failed`, `unproven` (no proof method), `needs_human` (a `human` proof). |
| `reason` | Why it passed or failed, or what the status means. |
| `repository`, `baseCommit`, `headCommit` | Where the proof ran: `owner/name`, the task branch's base and the commit proven. Null for `human` and unproven criteria. |
| `runs` | `[{ label, command, commit, exitCode, timedOut, durationMs, output }]`. `label`: `head`, `base`, `viewport <w>x<h>`, `setup <checkout>`, `artifact check`, `mutation <file>`. `output`: a TextRef, always a blob, of the last 16000 characters of stdout and stderr. |
| `files` | `[{ path, viewport?, sha256, size, blob, mediaType }]`: screenshots, videos, artifacts. `blob` is `blobs/<sha256>`, or null over 50 MiB. `mediaType` from the extension. |
| `metric?` | `{ direction, bound?, minChange?, head, base? }` (values null when not read). |
| `mutation?` | `{ reverted, killed, survived, skipped }` (file lists; `skipped` counts files over the limit of 20). |
| `instructions?` | A `human` proof's instructions. |

The evidence sheet also shows the events of the review policy below, when a task has them.

### Criteria the factory proposes

Written by a stage with `x-ofs.proposeCriteria`, in that stage's run. See
[`review.md`](review.md#criteria-the-factory-proposes).

| Type | Payload | When |
| --- | --- | --- |
| `criteria.proposed` | `visit`, `criteria` (the proposed list, `{ id, text }` as on `task.created`; empty when the worker returned no list the task can take), `criteriaOps` (how the list came from the one on the table before it — a proposal that still waited, else the criteria in force — in the form of `gate.answered`), `role?` (the role the proposing worker declares), `gate?` and `approve?` (the gate of the stage that approves the list and its approving answers; absent with `approval: none`), `problem?` (why the list is empty). The envelope's `worker`, `adapter` and `model` say who proposed | the stage's outputs were accepted; in the same step as `output.accepted`, before `stage.ended` |

With a `gate`, the list is **not in force**: the criteria in force are those of the next
`gate.answered` that carries `criteria`, which the approving answer always does. Without one,
the list is in force from this event on. `criteriaInForce` and `criteriaHistory`
(`src/exec/answerer.ts`) read `task.created`, `gate.answered` and this event, and nothing else.

### Proposed improvements

Module: [`improvement.ts`](../src/exec/events/improvement.ts). What they mean:
[`improve.md`](improve.md#the-stage-that-proposes).

| Type | Payload |
| --- | --- |
| `improvement.asked` | `group` (the pattern's id), `problem` (in the runtime's words), `cases` (the problems the agent was given: `event`, `task`, `what`), `evidence` (the ids of every event of the group), `by`, `channel`, `interactive?`, `actor?` (who asked). In the log of the proposing task, written in the transaction that creates it |
| `improvement.proposed` | `visit`, `kind` (`factory`, `code`, `machine` or `nothing`), `title`, `finding`, `cases` (the ids of the events that show it), `request?` and `gate?` (absent for `nothing`). In the same step as `output.accepted`; the last one counts |
| `improvement.approved` | `gateId`, `task` (the task the approval started), `request` (as approved), `changed` (whether the person changed it). Beside the `gate.answered` that says who. Not written for `machine`, which starts no task |
| `task.from_proposal` | `proposal` (the proposing task), `log?` (the lines of other tasks' logs it was made from, which stay on this machine). In the log of the task an approval started, written in the transaction that creates it |

### Review policy

Module: [`review.ts`](../src/exec/events/review.ts).

Written at the start of a review stage's visit (`x-ofs.review`), in that stage's run. See
[`review.md`](review.md).

| Type | Payload | When |
| --- | --- | --- |
| `risk.computed` | `visit`, `tier` (`low`, `medium` or `high`), `mechanicalTier` (from `x-ofs.risk` and the diff), `declaredTier` (`ofs run --risk`, or null), `modelTier` (the highest `x-risk` an earlier stage output, or null), `reasons` (one line per rule matched, raise applied, or value ignored) | every visit of a review stage |
| `review.assigned` | `visit`, `role`, `adapter`, `model`, `reasoningLevel?`, `author` (worker), `authorAdapter`, `authorModel`, `independence` (`different-family`, `different-model` or `same-model-new-session`), `escalated`, `escalationMissing`, `rules?` (the SHA-256 of the text of the [rules](review.md#what-the-rules-decide) the review is judged by; absent in a review made before they were recorded), `why?` (`own`: it reviewed the task before; `turn`: of the equally independent ones its last review is longest ago; `most-independent`), `candidates?` (who could have been chosen, this one included: `adapter`, `model`, `independence`, `lastReviewAt?`, and `limit?` with `what` and `dueAt` for one at a usage limit); both absent when there was one candidate | tier medium or high: the reviewer chosen; once more in the same visit when another one takes over because its agent is at a usage limit ([review.md](review.md#reviewers-take-turns)). The envelope's `adapter` and `model` are the reviewer's; `reasoningLevel` is the level its turns run at, resolved when the visit started — the task's `--effort` for that role, else the entry's own, else the review worker's ([review.md](review.md#roles)) |
| `review.skipped` | `visit`, `tier`, `reason` | tier low: no reviewer turn; the stage's outputs are a synthetic approval with `skipped: true` |

### A review posted on the pull request

Written **after** the review stage's outputs were accepted, in that stage's run, for a stage that
carries `x-ofs.postReview` ([`review.md`](review.md#posting-a-review-on-the-pull-request)). A stage
without the setting writes neither. **No token is in either event**: a posting that acts as a named
identity carries the identity's **name** and nothing else of it, and every text built from the
output of its one `gh` process goes through the runtime's credential scrub first.

| Type | Payload | When |
| --- | --- | --- |
| `review.posted` | `visit`, `reviewId` (the review's own id on the forge), `url`, `event` (`APPROVE`, `REQUEST_CHANGES` or `COMMENT` — what was sent), `verdict` (the verdict in the task, whatever was sent), `commentOnly?` (`same-identity`: the posting identity opened the pull request; `refused`: GitHub refused the verdict's own event anyway), `comments` (findings sent as comments on their line), `inBody` (findings put into the review's body), `number`, `commit` (the commit the review saw), `identity?` (the name the posting acted as, when it is not the reserved `default`) | `gh api` created the review |
| `review.post_failed` | `visit`, `cause` (`no-pull-request`, `diff-failed`, `gh-failed`, … — the table in [review.md](review.md#posting-a-review-on-the-pull-request)), `reason` (one sentence, with no credential), `number?`, `identity?` | the review could not be posted. **The task is not failed**, the verdict is unchanged and the edge is unchanged: the review in the task is the truth and the posting is a copy |

There is no cache column for a posting, so `rebuildTaskState` and `ofs verify` have nothing new to
compare: the log is the only place it is written.

### The queue

Module: [`queue.ts`](../src/exec/events/queue.ts).

| Type | Payload | When |
| --- | --- | --- |
| `queue.started` | `key` (in the queue, and the ticket of the task), `lane` (`null` in a queue without lanes), `why` (`owed`: the lane ran fewer tasks than its slots; `lent`: no lane was owed one; `reserved`: lent, out of the slots kept for other work), `by` (what put the lane before the others: `alone`, only it had a ready task; `longest`, owed the longest; `least`, used the least of its slots; `place`, it stands first), `running` and `slots` (the lane's, without this task), `used` and `total` (the factory's) | the runner started the task from [the queue](queue.md#which-task-starts). Written right after `task.created`, in the same transaction. A later change of the queue changes none of it. Not in a deterministic trace |

### The work pool

Module: [`work.ts`](../src/exec/events/work.ts).

| Type | Payload | When |
| --- | --- | --- |
| `work.waited` | `visit?`, `kind` (`check` / `command` / `exec`), `name` (`check <name>`, `stage <name>` or the words of an `ofs exec` command), `startedAt?`, `units` (granted; 0 when it gave its place up), `size` (the pool's then), `waitedMs`, `behind` (what held the pool when the wait began, at most five: `label`, `units`, `taskId?`) | a check or a command stage's command had to wait for units of the machine's work pool before it started ([`work-pool.md`](work-pool.md)). Written with the step of that command, before its `check.ran` or `command.ended`, and only when it waited; the wait is in neither `durationMs` nor the timeout. The wait of an `ofs exec` command in the task, and one that was given up, has `startedAt` and is written when the step it was in is over |

### Findings

Module: [`findings.ts`](../src/exec/events/findings.ts).

| Type | Payload | When |
| --- | --- | --- |
| `findings.recorded` | `visit`, `kind` (`check` / `command`), `name` (`check <name>` or `stage <name>`), `base?` (the commit the `before` numbers are of), `findings` (each with the fields of [`guarantees.md`](guarantees.md#a-finding)), `errors` (why nothing was run, as the output says it), `unreadable?` (why the output is not findings; `findings` and `errors` are then empty) | a check or a command stage's command that declares `findings: true` ended, however it ended: one for each run, in the step of its `check.ran` or `command.ended` and after it. An output longer than 131,072 characters is not read. It changes no state of the task |

### Checkpoint

Module: [`runner.ts`](../src/exec/events/runner.ts).

| Type | Payload | When |
| --- | --- | --- |
| `step.committed` | `step` (what the step did), `status`, `position` | closes every executor step |

### Complaints

Module: [`complaint.ts`](../src/exec/events/complaint.ts). What they mean: [`complaints.md`](complaints.md).

| Type | Payload |
| --- | --- |
| `complaint.reported` | `visit`, `what` (what slowed the agent down), `how` (how to see it again), `cost` (in the agent's words), `kind?` (one of [the list](complaints.md#kinds); absent for "something else"). Written when the turn's result is accepted, before the stage's checks run, at most two for a visit |
| `complaint.dismissed` | `group` (its id), `reason?`, `by`, `channel`, `interactive?`, `actor?` (who dismissed it, as under [Who caused an event](#who-caused-an-event)). In the log of the task whose complaint was the group's newest, also when that task has ended |
| `complaint.fix_started` | `group`, `by`, `channel`, `interactive?`, `actor?` (who asked for the fix). In the log of the task that was started, written in the transaction that creates it |
| `complaint.taken_out` | `complaint` (the id of its `complaint.reported`), `from`, `group` (the groups it was in and is in now), `by`, `channel`, `interactive?`, `actor?`. In the log of the task that complained |
| `complaint.sort_started` | `complaints` (the ids of the events a small model is given), `left` (how many more wait). Written before the model is asked, in the log of the task whose complaint is the newest. Without one of the next two after it, the sorting runs or its runner was stopped |
| `complaint.sorted` | `groups` (`[{ group, title?, weight, reason, complaints }]`: `title` for a new group, `weight` `high` / `medium` / `low`, `complaints` the ids it put there), `prompt`, `reply`, `durationMs`, `usage?`. The model is in the envelope |
| `complaint.sort_failed` | `reason`, and `prompt`, `reply`, `durationMs` and `usage?` when the model answered |

The three of a sorting change no state of the task and count in neither its cost nor its time.

### The policy of a gate

Written where a gate with `x-ofs.autonomy` opens because its stage is done
([`autonomy.md`](autonomy.md)). They never change the task's state: `rebuildTaskState` ignores
them, and the gate opens whatever they say.

| Type | Payload | When |
| --- | --- | --- |
| `autonomy.voted` | `gate`, `visit`, `vote` (from 1), `sessionKey` (of the judge's conversation, one per vote), `label?` (`no-person` / `person`; absent when the turn failed, was cut or gave no valid answer, or no judge was asked), `reason` (the judge's, or what went wrong), `promptDigest` (sha256 of the judge's whole prompt) | the judge gave one vote; written in one transaction with the turn's `turn.completed`. A turn that failed or was cut has no `turn.completed`: this event alone ends it. A judge whose agent is for attended work only is not asked on a task nobody attends: the vote then has no turn at all, and `reason` says so. A run that stopped before the gate opened goes on after the votes given on the same prompt in the same visit |
| `autonomy.assessed` | `gateId`, `gate`, `visit`, `mode` (`shadow`), `result` (`no-person` / `person`), `decided` (`step`: `require` / `never` / `judge`; `rule`: the fact's name, `rule <n>`, `vote <n>`, `all votes`, `diff-size`, `no-diff` or `no-judge`; `reason`), `facts` (`[{ name, holds, detail }]`), `votes` (`[{ vote, sessionKey, label?, reason }]`, empty when no model was asked), `judge` (the scorer), `model?`, `policyDigest`, `diff?` (`repos` with `repository`, `base` and `head`; `files`, `lines`, `bytes`; absent when a fact decided or no diff could be read) | the policy was assessed; written in the step that opens the gate, between its `gate.evaluated` and its `gate.opened` |

The judge's turns are `turn.started` and `turn.completed` with `kind: judge`, as a scorer's are, with
the `visit` of the gate's stage. Those of `ofs autonomy replay --judge` have no `visit` and no
`autonomy.voted`, and their `runId` is `<task>/autonomy`.

## Human interventions

Every human action is an event with who, where and the exact words. By area:

- Gates: `gate.opened` (what was asked and shown), `gate.answered`, `gate.answer_rejected`.

- The task: `task.cancelled`, `task.retried`, `task.reopened`, `task.resolved`, `task.near_match` of the kind
  `refused`. `task.override` is reserved for manual overrides.

- Its factory: `factory.accepted`.

- Graph: kickbacks (`edge.chosen` with `kickback: true`).

- [Complaints](#complaints): `complaint.dismissed`, `complaint.fix_started`, `complaint.taken_out`.

## Who caused an event

An event that starts from a command, an MCP tool call or a poll carries the optional payload field
`actor` ([`src/exec/actor.ts`](../src/exec/actor.ts)):

```json
{ "kind": "person", "name": "alex", "via": "cli" }
```

| Field | Values |
| --- | --- |
| `kind` | `person`; `delegate` (it answers or notes a gate, accepts a changed factory, or runs a command it was given for a task, for a person, [cli.md](cli.md#who-can-answer-a-gate)); `agent` (a coding agent that called an MCP tool or ran `ofs` in its own shell); `runtime` |
| `name` | For a person `OFS_ACTOR`, else `actor.name` of the machine config ([config.md](config.md#fields)), else the operating system's user name. For a delegate its declared name. For an agent its role, and `agent` as long as nothing tells the runtime the role: neither an MCP call nor a coding agent's shell does today. For the runtime `runtime` |
| `ofTask` | `true` for what the runtime runs for a task: an agent, known by `OFS_AGENT_SESSION` in its shell, or a command of the task, known by `OFS_TASK_ID`, which keeps the person's name. No person asked for what it does. An act on the page of a control room that such a command started with `ofs ui` or `ofs start --serve` has it too; the process that keeps this repository's own runner and control room starts both without `OFS_TASK_ID` ([deploying.md](deploying.md#setting-it-up)). Absent for every other actor and in logs written before the field |
| `via` | `cli`, `mcp`, `control-room` (an act of the control room's page, [ui.md](ui.md#acting-from-the-page)), `poll` (a poll trigger of `ofs start`), `runtime` (the runtime by itself) |

Which events carry it, and whose it is, is said in the section of their area, in a table of its own
after the events or in the event's own row: [the task](#task-lifecycle), [its
factory](#the-factory-a-task-runs-under), [runners](#runners), [turns](#agent-turns),
[documents](#documents), [gates](#gates), [measure](#measure-scorers-and-benchmarks),
[proof](#proof), [complaints](#complaints), [proposed improvements](#proposed-improvements),
[messages](#messages-to-a-running-task), [what was done
from outside](#what-was-done-to-a-task-from-outside) and [what was found after the
merge](#what-was-found-after-the-merge).

`actor` stands **beside** `by`, `channel`, `delegate` and `interactive`, which keep their meaning
and their values. It is a record and no permission: nothing decides by it, and `OFS_ACTOR` can hold
any name. An `OFS_ACTOR` that is empty, only spaces or not one line of plain text stops no command:
the next name in the order above is used, and one warning line on standard error names the variable.
An event without it says nothing about who caused it: every event written before the
field existed, and every event that only follows from an earlier one (a step, a turn, an edge). No
log is rewritten, and a reader shows such an event as it did before.

A request of `ofs stop` belongs to no task, so it is no event: it is kept with its actor in
`runtime.db` and shows in a log only on the `runner.stopped` of a run it ended. When a second
request asks for more (`--now`), its actor replaces the first.

## Improve records (not events)

A proposal is a task, and its log is its record ([proposed improvements](#proposed-improvements)). An older
version of `ofs improve` wrote nothing to the log. Its proposals are JSON records in
`$OFS_HOME/factories/<factory-id>/improve/<proposal-id>/proposal.json`, beside the proposal's
worktree or patch file and its bench reports: a proposal belongs to the factory, not to one
task, and the event log is per task. The record holds the pattern's task and event ids, the
excerpts the session saw, each change, the cost and the `ofs bench` commands. These files stay
on the machine; the commit the runtime makes carries ids only. Fields and states:
[`improve.md`](improve.md#records).

## Messages to a running task

Module: [`message.ts`](../src/exec/events/message.ts).

The words of a person, or of a delegate given `say`, to a worker of a task that has not ended (`ofs say`, [`cli.md`](cli.md#writing-to-a-running-task)).
What the runtime does with them is in [`execution.md`](execution.md#a-persons-message-to-a-running-task).

| Type | Payload |
| --- | --- |
| `message.sent` | `to` (the worker), `sessionKey` (the conversation it had, or would have next, when the message was sent), `text` (the exact words), `way?` (`into-turn`, or `after-turn` for one held until the worker's turn has ended; absent when the sender chose none, which means `into-turn`), `by`, `channel`, `interactive?` (whether a terminal was attached), `delegate?`, `for?` and `rule?` (as in `task.cancelled`), `actor?` (who sent it, as under [Who caused an event](#who-caused-an-event)). The event's `id` names the message |
| `message.delivered` | `messages` (the ids of the `message.sent` events, in the order the agent got them), `sessionKey` (the conversation that got them), `duringTurnAt?` (they went into the turn while it ran and the agent went on after it, and when it took them; absent when the turn's prompt held them). Written with the `turn.completed` of the turn that carried them, in the same commit: a turn that did not complete delivered nothing. A turn whose prompt held some and that took others has one event for each time it got any |

A `message.sent` that no `message.delivered` names still waits, or its task ended first.

## How far a task runs

An answer can say how far its task runs ([`execution.md`](execution.md#running-to-a-checkpoint)).
No event type is new for it; two [gate events](#gates) carry more fields:

| Type | Field | Meaning |
| --- | --- | --- |
| `gate.opened` | `targets?` | The targets the factory has for `ofs answer --to`: `next`, its checkpoints, and `pull-request` when a stage delivers. An answer is refused one that is no longer ahead of the gate. A gate opened before this field existed has none, and takes no `--to` |
| `gate.opened` | `reached?` | Only on the runtime's own gate `run-to`, where a task stopped: `target` (what the answer asked for), `at` (what was reached: the target, or the next checkpoint when the route did not pass it) and `approvalGateId` (the gate of that answer) |
| `gate.answered` | `to?` | How far the task runs from this answer on |
| `gate.answered` | `approval?` | On an answer that no one gave at this gate: the approval that gave it (`gateId`, `gate`, `stage`, `to`) |

An answer with `approval` has `by: approval`, `channel: runtime`, `interactive: false` and the actor
`{ "kind": "runtime", "name": "approval at gate <gate>", "via": "runtime" }`, and is written in the
same step as the `gate.opened` it answers. `ofs log` prints it as `answered by the approval at gate
<gate> (<gate id>)`. The `run-to` gate has `mode: completion` and the answers `continue` and
`iterate`.

The target that stands is read from the log alone: the last `gate.answered` with `to`, until the
`run-to` gate that stopped the task there is answered `continue`.

## What was done to a task from outside

Module: [`task.ts`](../src/exec/events/task.ts).

One event for each act of a person or an agent on a task from outside the factory, written by
[`ofs note`](cli.md#recording-what-was-done-from-outside), or by the runtime for a
push or a merge it noticed by itself
([`delivery.md`](delivery.md#what-the-runtime-notices)). An act that nobody recorded and the
runtime cannot see is not in the log.

| Type | Payload |
| --- | --- |
| `task.intervened` | `kind` (`take`, `push`, `merge`, `rerun`, `config`, `worktree` or `note`), `text?` (what was done and why; only a `take` may lack it), `by` (`human`, `delegate` or `agent`; `runtime` for an act it noticed), `delegate?` (the declared name, when `by` is `delegate`), `channel` (`runtime` for an act it noticed), `interactive?` (whether a terminal was attached), `actor?` (who recorded it, as under [Who caused an event](#who-caused-an-event)), `noticed?` (only on a `push` or `merge` the runtime noticed: `in`, where it did, `worktree`, `remote`, `delivery` or `landing`; `commit?`, the newest commit or the merge's; for a push `commits`, how many, `title` and `author?`, as the newest commit has them; for a merge `mergedBy?`, the login the forge gives. None of them says who acted); for a `take` also `commit` (the full id of the commit taken), `repo` (its repository, as `workspace.prepared` names it) and `branch` (where it was taken to) |

It **changes nothing about the task**: no status, position or other cached state comes from it, and
it may follow the task's end. It is not one of the [published events](published-events.md#what-is-left-out),
so a plugin does not see it.

## What was found after the merge

Module: [`qa.ts`](../src/exec/events/qa.ts).

One event for each check of a task's merged change, written by `ofs qa`, by the control room's
`POST /api/act/task/qa`, by the start of a task that names this one as its cause, and by a QA task
that checks this one ([`review.md`](review.md#what-was-found-after-the-merge)).

| Type | Payload |
| --- | --- |
| `qa.recorded` | `cycle` (which check of the task it is, from 1; the runtime gives it, and a correction has the number of the check it replaces), `result` (`accepted`, `returned` or `not-checked`), `commit?` (what was looked at: the one named, else the one the task landed; absent when the log names none), `note?`, `findings` (at least one when `returned`, else empty; each `what`, `severity?` and `category?` (from the lists of a review's findings; absent only while the problem is not sorted yet, on a check that started a task), `shown?`, `file?`, `line?`, `review?` (`blocked`, `noted` or `silent`: what the task's reviewer had said of it, as whoever recorded it says; absent: not compared, or not sorted yet where `severity` and `category` are absent too), `cause?` (`first-red`, `reproduced` or `said`; absent reads as `said`) and `before?` (with `first-red` and `reproduced`: the full id of the commit before the task's)), `run?` (groups the records one QA run made on several tasks), `replaces?` (the check this record takes the place of), `fix?` (the task that was started for it), `checker?` (the agent that made the check, on one a QA task wrote and on every correction of it: `task`, the QA task, `adapter`, `model`, `reasoningLevel?`, `independence` as on `review.assigned`, and `reviewed`, whether this model had reviewed the task too), `compared?` (`true` on the record of the QA task's second step, which replaces its first and adds what the review had said), `reviewed?` (the reviewer's blocking findings the QA task looked at again, three at most: `what`, `file?`, `line?`, `verdict` `real`, `false-alarm` or `unclear`, and `shown`), `by`, `delegate?`, `channel`, `interactive?` and `actor?` (who recorded it, as on `task.intervened`; a QA task records with `by: agent`, `channel: runtime`) |
| `qa.asked` | `task` (the finished task to check), `commit` (the full id of the commit it landed), `before` (its first parent), `by`, `delegate?`, `channel`, `interactive?`, `actor?` (who asked). In the log of the QA task, written in the transaction that creates it |
| `qa.assigned` | the fields of `review.assigned` but `rules`, and `reviewed` as above: who checks. In the log of the QA task, once, when its stage starts |

It **changes nothing about the task** and is written after the task's end. The checks of a task are
its `qa.recorded` by `cycle`, the last one of each. It is not one of the
[published events](published-events.md#what-is-left-out) yet, so a plugin does not see it.

## Marks from outside the task

Module: [`mark.ts`](../src/exec/events/mark.ts).

| Type | Payload |
| --- | --- |
| `mark.given` | `mark` (its name in the factory's `x-ofs.states`), `result` (`green` or `red`), `commit` (the full id of the commit it was said of: the task's landed one or a newer one, or any for a red one that named the task), `link?`, `reason?`, `by`, `delegate?`, `channel`, `interactive?`, `actor?` (who said it), and for a delegate that gave a person's mark `for` and `rule`, as on a delegate's other commands. Written by `ofs mark` into each task that gets the mark, and by `ofs done` and the control room's `POST /api/act/version` into each task called done |
| `mark.try_suggested` | `visit` (of the stage whose result said it), `text` (one line of at most 120 characters: what a person opens or does to see that the change works). Written with the accepted result, in a factory whose states name a mark under `personMarks`, and not again for the same words |

`mark.given` changes the task's [states](execution.md#states-of-a-task) and nothing else, and mostly follows the
task's end. The newest of a name counts, until the work before it is done again. What was said of a
commit, on a task or not, is in the table `commit_marks` of the factory's store. `mark.try_suggested` changes nothing: it is what
[a version that waits](execution.md#marking-a-version-done) shows of the task, and the newest counts. Neither is one of the
[published events](published-events.md#what-is-left-out) yet.
