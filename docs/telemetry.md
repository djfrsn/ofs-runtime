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

## The memory of the runtime

The runner (`ofs start`) and the control room's server (`ofs ui`, or the one `ofs start --serve`
runs) each look at their own memory **every 15 seconds** while they run, and once when they stop: how
much of the process is resident, and how much of the JavaScript heap is in use. `ofs trace --memory`
reads it:

```console
$ ofs trace --memory
memory of the runtime's processes
  control room 71240 (0.3.0): now 171.2 MB (heap 62.0 MB), highest 174.9 MB at 2026-12-26T14:20:31.120Z
  runner 71234 (0.3.0): now 212.4 MB (heap 88.1 MB), highest 260.3 MB at 2026-12-26T13:02:46.007Z
jumps, of a whole process
  2026-12-26T13:02:46.007Z runner 71234 (0.3.0): from 158.0 MB to 209.7 MB
    ran in the process then:
      t-k3m9qa step.run turn: 11 min 42 s
      t-k3m9qa turn.save: 3 ms, 75 bytes
```

**A number is always that of the whole process.** Operations run beside each other in one process, and
the memory one of them took may be given back much later, so nobody can say which of them holds what.
What is said instead is what ran in the process then, each with the size of its own work where that is
recorded. `ofs trace --memory --at <time>` says the same of any moment, and `--at <from>/<to>` of the
time from one to another; the numbers are of the samples up to 15 seconds around it. The control
room's server records no operations, so nothing is listed as running in it.

**A jump** follows one rule: the least the process held resident in the five minutes that begin a
minute after a moment is more than 20% above the most it held in the five minutes up to that moment.
So a rise that takes at most about a minute and stays is a jump. One that a garbage collection takes
back is none, and a slow one is none: that shows in the highest. Because of the five minutes on both
sides, a rise is listed six minutes after it at the earliest, and not at all in the first five minutes
of a process, in the last six before it ended, or next to a time without samples.

Where samples are missing the command says so: between two samples of a process that are more than 45
seconds apart (the file could not be written, the machine slept, or the process was held up), of a
runner that runs and records none, or the control room it serves, and when the file cannot be read or
written. Of a file that cannot be read it says nothing else. A process that cannot
write keeps its samples of the last hour and writes them once it can.

A control room started with `--read-only` writes nothing, so its memory is not recorded. Of the one a
runner serves (`ofs start --serve --read-only`) the command says so by its process id. One of
`ofs ui --read-only` leaves no trace, so the command cannot know of it, and says that it would not be
listed. `ofs run` and the other commands are not looked at.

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
records may not have read the number yet: until the next look, 14 days hold. The totals of the runner's rounds and the
samples of memory are of no factory and stay 14 days. When the file holds more than 256 MB, the oldest
operations and samples go first, whatever their age.

**Nothing private is in it.** The names and the words a record may use are a fixed list in
`src/telemetry/names.ts`; beside them it holds numbers, times, the ids of tasks, factories and
processes, and the version of ofs a process ran. There is no prompt, code, command, path or secret, and anything that is not on the list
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

Recording is **on** by default. `OFS_TELEMETRY=off` in the environment of `ofs start`, `ofs run`,
`ofs resume` or `ofs ui` turns it off, that of memory included.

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

The samples of memory, measured the same day at one every 15 seconds:

- **Time: 0.6% of the runtime's own time in a runner with nothing to do**, which is where the share is
  the largest: a sample and its write take about 0.16 ms, four times a minute, against 115 ms a minute
  of the runner's rounds over one factory. In a runner that works it is far below 0.1%: the ten tasks
  above took 7 to 11 s of the runtime's work this time, in under 10 s on the clock, and the samples
  0.11 to 0.15 ms of it.
- **Disk: 0.45 MB a day** for a runner and a control room that both never stop, 39 bytes a sample.

In a task of the first measurement 97% of the runtime's own time has a name. About a quarter of it has only `step.run`,
the step around a turn, a command or a check, with nothing finer inside.
