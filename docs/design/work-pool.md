# The work pool: a machine-wide queue for heavy commands

Status: parts 1 to 5 below are built unless a part says otherwise. The decisions are
`D-work-pool-1` to `D-work-pool-15` in [`../decisions/work-pool.md`](../decisions/work-pool.md),
and `D-work-turns-1` to `D-work-turns-3` in [`../decisions/work-turns.md`](../decisions/work-turns.md).
The measurements are in [`../work-pool.md`](../work-pool.md).

## The problem

Eight tasks and ten agents on a 30-core machine put the load at 63. Every agent and every check
ran its test command whenever it liked, the commands slowed each other, and four agents sat
waiting on their final checks. The number of tasks at once (`limits.parallelRuns`) was the only
brake, and it is the wrong one: an agent that thinks costs no processor, a test run does. A limit
on tasks either starves the machine (few tasks, all thinking) or drowns it (many tasks, all
testing).

## The idea

One **work pool** per home (`$OFS_HOME`, so per machine): a number of **work units** that heavy
commands share. A command asks for a **weight** (how many units), waits until that many are
free, runs, and gives them back. With that, the number of tasks can rise freely and the pool
decides how many tests run at once.

The words are *work pool*, *work unit* and *weight*, and the commands are `ofs exec` and
`ofs pool`. "Queue" already means the tasks that wait for a run slot and the forge's merge queue.

## Held against the principles

- **Small.** One module owns the pool (`src/runtime/work-pool.ts`); the executor sees one call
  (`run this under the pool`). Three tables in the database the machine already has.
- **Generalizable.** The runtime knows units, weights and commands. It knows no test tool:
  nothing here names vitest, and a factory with `make`, `cargo` or `pytest` uses it as it is.
  What this repository needs (`--maxWorkers`, which commands are heavy) is in `factory/`.
- **In the core or around it.** The pool is around the spec's meaning, not part of it, but it
  cannot be a plugin: it must wrap the commands the runtime itself starts, and it must work in a
  shell that has no runner. So it is in the runtime, off the executor's path (injected, and a
  factory that declares nothing gets weight 1 for each command, which never waits on a machine
  that is not full).
- **Safe.** An agent gains one thing: `ofs exec`, which runs the command it could already run.
  It cannot answer, cancel or widen anything. An agent can declare a small weight for a heavy
  command; after three runs the measured width is charged in its place.
- **Robust.** Every place in the pool is a row with a process id and a heartbeat. A holder or a
  waiter that dies loses its row to the next process that looks. No daemon: each waiting process
  looks for itself.
- **Observable.** A wait is an event (`work.waited`) with how long and behind what; a task that
  waits says so in `ofs show`; `ofs pool` and `GET /api/pool` show holders, waiters and the
  measured history.
- **Reactive.** A waiter polls the database every 250 ms. That is a poll, and it is the price of
  having no daemon: there is nobody to notify a process in another shell.
- **Optimized.** A command that finds units free pays one transaction (measured in
  `../work-pool.md`). Waiting counts toward neither a check's timeout nor a turn's limits. The
  history is a record with a bound (below); the rows of waiters and holders are working data
  that end with their process.

## 1. The pool

**Where.** Tables `work_entries`, `work_runs` and `work_state` in `$OFS_HOME/runtime.db`, the
database that already holds the run slots and the runner's lock, with the same rule: every change
in a `BEGIN IMMEDIATE` transaction, every row names its process and carries a heartbeat, and a
row whose process is gone (or whose heartbeat is older than 60 s) is removed by whoever looks
next. On Windows a killed process's id may read as alive for a moment; the heartbeat covers it.

**Size.** `limits.work.units` in the machine's config, beside `limits.parallelRuns`. Default:
the number of cores the machine reports. The measurement that chose it is in `../work-pool.md`.

**Weight.** A whole number of units, or `all` (the whole pool, whatever its size is then), or
`0` (the command does not go through the pool: a forge poll must not wait behind a suite run).
A weight over the pool's size is granted the whole pool, so a shrunken pool still runs it.

**Who goes next.** Waiters are ordered by *their task's last grant* (the one longest ago first,
a task never granted before all others; D-work-turns-1), then by arrival. The first waiter in
that order goes as soon as its units are free. A later waiter may **pass** it when it fits in
the free units, but only until the first waiter has waited 60 s; from then on the pool drains
until it fits, and only a command that is expected to have ended before it could start, and takes
units it can do without, passes it, for at most 10 minutes from when it asked (D-backfill-1;
[`../work-pool.md`](../work-pool.md#while-a-heavy-command-cannot-start-anyway)).

- The turns are the fairness across tasks: a task that asks again and again does not get its
  next command in before a waiting task that fits and was granted nothing since its last grant,
  until the 60 s bound decides.
- Passing keeps one test file from sitting behind a whole-pool check while 20 units are free.
- The 60 s bound keeps the whole-pool check from starving behind an endless stream of small
  commands. A person can say why a command waits: "behind X", "its turn is after X" or "past 60 s,
  and passed only by what ends before it could start".

Rejected: strict first-in-first-out (a small command waits behind a large one with units free);
smallest-first (starves the large one); a priority per stage (a second knob nobody can set well).

**Across processes.** The runner, an `ofs run --wait` in another shell and an agent's `ofs exec`
all open the same database. Nothing is shared but the file.

## 2. Where it acts by itself

The commands the runtime runs for a factory: a stage's checks (the delivery gate is a check of
the delivering stage) and a command stage (`x-ofs.run`). A factory declares
`weight: <n> | all | 0` on the check or on `x-ofs.run`; left out it is 1. Setup steps, `openIf`
commands, proof commands and poll triggers do not go through the pool in this version.

The wait happens before `command.started` is written and before the check's clock starts, so a
runner killed while it waits leaves nothing to retry and a wait never times a check out. A wait
writes `work.waited` with the stage's step. While it lasts, the task's `waiting` field (so
`ofs show`, `ofs tasks` and the control room's API) reads
`for 12 work units to run check checkpoint (30 of 30 in use)`. The pool is read for it only
when a task is running, so a read command on a quiet home loads none of it (D-work-pool-13); the
record an agent reads over MCP does not carry it yet.

## 3. Where an agent uses it

`ofs exec [--weight <n|all>] [--name <label>] -- <command…>` runs any command under the pool:
for an agent inside a turn, and for a person in any shell. It prints one line to standard error
when it has to wait and one when the wait ends, passes standard input, output and the exit code
through, forwards `SIGINT`, `SIGTERM` and `SIGHUP` to the command's process group, and leaves
the pool when it is cancelled. It finds its task from the `OFS_TASK_ID` of a command the
runtime runs, else from the folder it runs in (a task's workspace or proof checkout), so nothing is added to an agent's environment.
In an agent's session only the folder counts (D-goes-first-5).

A turn's stall and wall limits do not count the time its task's commands spent waiting: the
runner reads that time from the pool (an agent's tool call that is in progress is not activity,
so a long wait would otherwise cut the turn).

A command that runs under the pool gets `OFS_UNITS`, the units it was granted. `ofs exec` inside
such a command runs at once under its parent's grant: a check that holds the whole pool and
calls `ofs exec` would otherwise wait for itself.

The standard part of every stage prompt says, in two sentences, to run test and build commands
through `ofs exec --`. This repository's own prompts say it for `npx vitest run`.

## 4. Learning

In the order it is safe to turn on. Steps 1 and 2 are on by default; step 3 is behind
`limits.work.size: learn`; step 4 is a knob a factory may use.

**Step 1: measure every run (always on).** For each command that held units: its key, wall
time, processor time of its whole process tree (user and system), the units it held, the mean
units in use beside it, how long it waited, and its exit code. The key is the factory and the
check's or stage's name; for `ofs exec` it is the command's words, with every word that names a
path written as `<path>` and a run of paths as one, at most eight words: `npx vitest run a b`
and `npx vitest run c` are one key, and `npx vitest run` (the whole suite) is another. At most
200 keys and 20 runs a key are kept, and nothing older than 14 days: this is a record with a
known size, removed with the home, shown by `ofs pool --history`.

Processor time: Node reports nothing for a child's tree (`process.resourceUsage()` covers the
calling process only; measured, a child that burned 1.5 s moved it by 1 ms). On macOS and Linux
the command is run by a shell that prints `times` to a pipe after it: the kernel's own sum over
every descendant that was waited for, at no cost and with no sampling. A process that detached
itself is not in it. A command killed at its timeout reports none. **Windows reports none**, so
on Windows weights stay as declared and the size stays fixed. This step is always safe: it
changes nothing.

**Step 2: the learned weight raises the declared one (`limits.work.weights: learn`, the
default).** A command's width is processor time over wall time: a suite with 10 workers measures
about 10, one test file about 1. Once a key has **three** measured runs of at least two seconds,
the pool charges the 90th percentile of the width over its last ten runs, rounded up, at least 1.
The declared weight is the first guess and the floor: the pool charges the larger of the two. A
measured width is a mean over the whole run, and a command that installs for a minute and then
runs a suite thirty processes wide measures far below its widest moment, which is when it does
the damage; a factory that knows that says so, and the measurement can only add to it. (Measured
on 2026-12-23: three delivery checks of this repository at once, each `npm ci` three times and
then `npm run check`, put a 30-core machine at load 80 to 100 and timed out tests of tasks that
had not touched them. Their mean width would have let all three in.) `all` and `0` are
statements about the command and are never changed. Where it stops being safe: a starved command measures narrow
(on this machine, at load 79, a busy loop got a fifth of a core), so widths learned on an
overloaded machine are too low; the high percentile and the ten-run window are the answer, and
`weights: declared` turns learning off. A command that changes (the suite grows) is followed
within ten runs, and its old figures are gone after 14 days.

**Step 3: the learned size (`limits.work.size: learn`, off by default).** What to maximise is
work finished per second across everything that waits. For a size `s` the score is
`s × mean(best wall time of the key / wall time of the run)` over the runs that ran while the
pool was at least 80% in use: units times how much of each unit is real progress. The rule is a
hill climb a person can follow: after 12 such runs at the current size, try one step up (a tenth
of the size, at least 1) for 12 runs, then one step down; move only when the score is more than
3% better; then rest for 60 runs. Never below a quarter of the cores, never above twice the
cores. `ofs pool` says why the size is what it is: `size 22: at 26 the same commands took 31%
longer`. Where it stops being safe: it needs the same commands repeated and a full pool to learn
anything; a shared machine is noisy (this one runs an unrelated process at half a core all day,
and the measurements here were taken at a load of 50 to 80), so one trial can mislead, which is
why a move needs 3% and why the default is `fixed`. An exploration costs at most a tenth of the
pool for 12 runs. The bench is its test, and it has not passed it: from 16 it left the too-small
size within five rounds and then moved between 23 and 47 while the machine's load rose from 17
to 93 (`../work-pool.md`). Why it does not settle is not established; it stays off until the
bench shows it finding the best size from both sides.

**Step 4: a strategy inside a command.** The runtime cannot change what an arbitrary command
does inside, unless the factory gives it a knob. The knob is `OFS_UNITS`: a factory writes
`vitest run --maxWorkers=$OFS_UNITS` or `make -j$OFS_UNITS` and the command is as wide as its
grant. Built: the variable. Designed, not built: varying the grant of such a command and
learning its speed-up curve (which grant finishes it soonest per unit). It is unsafe before step
2 is trusted, because a command that ignores `OFS_UNITS` would be granted less than it takes.
Splitting a suite into shards and finding the best split is a factory's own business and is
left out.

**What the worker count inside a command means.** A queue of commands that each take every core
is no queue. A command's weight should be the number of processes it keeps busy: for this
repository the whole suite runs with `maxWorkers: 10` (`vitest.config.ts`), but its test files
start processes of their own (the built CLI, git, a scripted agent), and the measured case in
step 2 puts one whole check at about 30 busy processes. So the checkpoint and the delivery check
declare weight 15 (D-work-pool-14): two side by side on a 30-core machine, where three was what
broke, and the measurement raises it if a check takes more; and a focused `npx vitest run <files>` is weight 1 to about 4, which the pool
learns. The factory's own checks are the pool's first user: they are what broke, and the runtime
puts them through with nothing for an agent to remember.

## 5. Observable

`ofs pool [--history] [--json]`: the size and why, who holds units, who waits, for how long and
behind what; with `--history` the measured keys. `GET /api/pool` gives the same record to the
control room, with its types in `src/ui/server/api/pool-types.ts`; there is no page yet.

## Rejected

| What | Why not |
| --- | --- |
| A queue per factory | The processor is the machine's. Two factories on one machine would each fill it. |
| Limiting tasks (`limits.parallelRuns`) | It is the brake that failed: it counts agents, which cost nothing while they think. It stays, as a limit on agents and memory. |
| A daemon that owns the queue | `ofs exec` must work in any shell with no runner started, and one more process that must be alive is one more way to hang. A database and a poll need nobody. |
| cgroups, `nice`, CPU quotas | Linux only (cgroups) or no limit at all (`nice` reorders, it does not bound): fifty suites at low priority still thrash memory and the disk. Nothing to observe, and no macOS or Windows. |
| A file lock per unit | No order, no fairness, no "who waits behind what", and a stale lock on Windows. |
| Sampling `ps` for processor time | A process start every few seconds for every command, on a machine where process starts are what is slow (`docs/quality.md`). |
| Adapting the size to the load average | The load counts other programs' work as ours and lags by a minute; learning from the commands' own times measures what we want directly. Not built. |
