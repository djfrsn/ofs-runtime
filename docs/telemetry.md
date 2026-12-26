# Where a task's time went

`ofs trace <task>` says who had each moment of a task, and what the runtime itself did in it. The
event log already tells the stages, the agent's turns, the checks, the commands, the setup steps and
the gates. What the log does not tell is recorded beside it: the runtime's own operations, such as
making a worktree, building a prompt or waiting for a lock. For example:

```console
$ ofs trace t-k3m9qa
task t-k3m9qa: completed, 14 min 2 s
  agent 11 min 40 s, factory 1 min 31 s, runtime 9.8 s, person 0 ms, waiting 41.0 s, not recorded 120 ms
  before-stages: 44.1 s
    wait.machine: 41.0 s
    workspace.prepare: 3.0 s
      git.worktree: 2.8 s
        git.fetch: 1.1 s
    edge.choose: 3 ms
  stage implement #1: 13 min 18 s
    step.run turn: 11 min 42 s
      turn stage attempt 1: 11 min 41 s
      session.start: 1.4 s
      prompt.build: 4 ms, 15423 bytes
      turn.save: 3 ms, 75 bytes
      prompt.build: 2 ms, 14314 bytes
    step.run checks: 1 min 35 s
      check test attempt 1: 1 min 31 s
      stage.leave: 4.1 s
        git.commit: 210 ms, 3 files
    stage.enter: 13 ms
    edge.choose: 2 ms
    state.save: 2 ms
    (3 shorter: --json)
```

The stages are in order. Inside a stage, and inside each thing in it, what took the most time comes
first. Five are listed, and with them whatever still runs or was cut; the last line says how many
more there are. `--json` has all of them.

The command works on a task that is running, and shows it up to now. It changes nothing, so an agent
may run it.

## Whose time it is

| Owner | What |
| --- | --- |
| `agent` | A turn: its thinking and its tools |
| `factory` | What the factory asks for: checks, the command of a stage or a gate, setup steps and the steps of the end |
| `runtime` | A recorded operation of the runtime |
| `person` | An open gate |
| `waiting` | A lock, a run slot, the work pool, a runner, a usage limit, the time until a command is run again |
| not recorded | Nothing says what happened |

When several things ran at once, the moment belongs to the deepest: the one that began last. So a
moment is never counted twice, and the six numbers add up to the time on the clock.

## What is recorded

| Operation | What it is | Size |
| --- | --- | --- |
| `workspace.prepare` | The task's worktrees and scratch folder are made, or found as they were | |
| `git.worktree` | One worktree is added or put right | |
| `git.fetch` | A branch is fetched: for a workspace, the factory's files, a delivery, or by the runner beside its tasks | |
| `git.commit` | The work of a stage is committed | files |
| `lock.wait` | A git command waits for a lock file | |
| `session.start` | The agent's process is started and its session opened, loaded or found open | |
| `session.stop` | The agent processes of a run are stopped | |
| `prompt.build` | What a turn is asked is put together: first the stage's own text, then the whole, with messages and the earlier conversation | bytes |
| `turn.save` | What came back in a turn is kept | bytes |
| `stage.enter` | A stage is entered | |
| `stage.leave` | What follows an accepted result: the commit, the evidence, the documents, the delivery | |
| `edge.choose` | The next stage is chosen | |
| `gate.command` | The factory's command that says whether a gate opens. Its time is the factory's | |
| `step.run` | Any other step of a task, around the turn, the command or the checks it runs | |
| `state.save` | A step is written to the event log, and who follows the task is told | |
| `factory.load` | The runner reads the factory a task runs under | |
| `slot.wait` | The task waits for a run slot | |
| `command.retry` | A command stage was due to run again and had not started yet | |
| `scheduler.round` | One look of the runner at every factory. Totals only, by minute; no task's trace shows it | |

An operation is recorded when it begins and again when it ends. One whose process was killed is
shown as `interrupted`, and lasts to the last sign that process gave. Records are written four times
a second, so what began just before a kill may be missing.

Where the runtime's side is missing the trace says so, for the whole task or for a stage: the task
ran before this was recorded, or with recording off, or while the file could not be written, or longer
ago than the records are kept. The rest is read from the log as always.

## Where it is kept, and for how long

In `$OFS_HOME/telemetry.db`, one file for the machine, apart from the state of the factories. It
leaves the machine by no way of the runtime's. Deleting it loses these records and nothing else.

Records go after 14 days, or after what the factory sets:

```yaml
x-ofs:
  telemetry:
    keepDays: 30
```

The number is read from the factory's present files, by `ofs start` once an hour and by `ofs run`
and `ofs resume` when their task ends, once a record is older than a day; before that the number of
the factory the task ran under holds. A runner that stops within an hour of a factory's first
records may not have read the number yet: until the next look, 14 days hold. The totals of the runner's rounds are of no factory and stay
14 days. When the file holds more than 256 MB, the oldest records go first, whatever their age.

**Nothing private is in it.** The names and the words a record may use are a fixed list in
`src/telemetry/names.ts`; beside them it holds numbers, times and the ids of tasks, factories and
processes. There is no prompt, code, command, path or secret, and anything that is not on the list
is left out before it is written. The names of checks, gates and steps in a trace come from the
event log.

## When it cannot be recorded

A task never fails for this file. When another process is writing to it, a write waits some tens of
milliseconds and is tried again later; the last write of a process may wait about half a second in
all. When the file cannot be written, the process says so once and tries again every minute; the
tasks run as always. A process holds at most 4096
operations that are not written yet. Beyond that they are dropped, and the trace says how many. A
damaged file is not mended: delete it, and a new one is made.

## What it costs

Recording is **on** by default. `OFS_TELEMETRY=off` in the environment of `ofs start`, `ofs run` or
`ofs resume` turns it off.

Measured on 2026-12-26 with this repository's own factory, a scripted agent that answers at once and
a local remote:

- **Time, in a runner: 0.7% of the runtime's own time.** Ten tasks in one `ofs start --drain`, five
  times: 29 to 40 ms of recording against 4.1 to 6.6 s of the runtime's work, 0.5 to 1.0%. About 13 ms
  of it is to make, open and close the file, which a runner that goes on does once.
- **Time, for a single `ofs run`: 11 to 43 ms a process**, nearly all of it for the file. That is **over
  1%**: 4 to 14% of the 0.3 s the runtime works for this small task.
- **Disk: about 18 KB a task** (78 operations), and about 0.5 MB a day for the totals of a runner
  that is never stopped. At the median of 49 commits a day that landed on this repository from 16
  to 25 December that is **1.4 MB a day**, and 5.8 MB on the busiest, with 289. A task that is sent
  back takes more.

In such a task 97% of the runtime's own time has a name. About a quarter of it has only `step.run`,
the step around a turn, a command or a check, with nothing finer inside.
