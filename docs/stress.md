# What this project promises, and how it is tested under load

[`guarantees.yaml`](../guarantees.yaml) at the root of this repository holds what the runtime promises
about itself, in the format of [`guarantees.md`](guarantees.md). Each promise is a sentence, a
command that tests it and, where there is a number, its limit. The limits are written there and
nowhere else.

```sh
npm run build
node guarantees/check.mjs                      # all of them, about eight minutes
node guarantees/check.mjs --only many-tasks    # one
```

No model, no network and no sign-in are used, and nothing is spent. Every command makes a home of its
own in the system's temp folder and removes it; `~/.ofs` is not read. The scenarios need macOS or
Linux. `idle-memory` and `long-log-memory` need Chrome (`OFS_UI_BROWSER`, as the browser tests);
`npm run ui-memory` runs these two. It takes no options: for another number of runs or a home of your
own, run `node scripts/ui-memory.mjs`, whose head lists them.

## What is promised

| Guarantee | Tested by | What breaks it |
| --- | --- | --- |
| `start-time` | `scripts/startup-time.mjs` | The median time of `ofs --version` |
| `list-start-time` | `scripts/startup-time.mjs` | The median time of `ofs tasks` in a home with three tasks |
| `task-time` | `stress/task-time.mjs` | The median time from the first event to the last of a task whose agents and commands take no time |
| `idle-memory` | `scripts/ui-memory.mjs` | The resident memory of `ofs ui` with one page open and nothing going on |
| `long-log-memory` | `scripts/ui-memory.mjs --events 140000` | The highest resident memory of `ofs ui` while every page is opened once, over a log of 140,000 made-up events of the size real ones had |
| `many-tasks` | `stress/many-tasks.mjs` | See below |
| `killed-runner` | `stress/killed-runner.mjs` | See below |
| `killed-agents` | `stress/killed-agents.mjs` | See below |
| `long-log` | `stress/long-log.mjs` | See below |
| `work-pool` | `stress/work-pool.mjs` | See below |

The pins of `quality/pins/` ([`quality.md`](quality.md)) are not repeated in the file. Their format is
their own, and `npm run pins` holds them on every pull request.

## The scenarios

A scenario runs the built command as real processes. The agent is the scripted one of the tests
(`test/harness/fixtures/mock-agent.ts`), a real process that speaks the agent protocol. Agents,
checks and commands write down when they begin and end in a file of the scenario's own. So a
scenario does not have to believe the runtime's log: it holds the log against that witness.

### many-tasks

60 tasks wait in three factories on one home, one of them with a share of its own, and 12 more are
started by processes of their own (`ofs run`) while the runner works on the queue. All compete for
6 run slots.

Broken when a task does not end as completed, a turn, a check or a command ran twice, more tasks ran
at once than the slots or the share allow (by the log or by the witness), a task's title was written by
more than one agent or asked for more than twice, one process had more than two titles written at once,
a task's files are not where its work is kept, `ofs verify` finds a row that its events do not explain,
or a process is left.

What it adds: `test/runtime/wait-slots.test.ts` and the tests of the machine's slots hold a few tasks
to a limit, mostly in one process. Here thirteen processes compete, and the count is taken from outside.

No task here has a name, so a small agent is asked for the title of each beside its work, unless the task's
process ends first. The scripted agent gives no title, so it is asked twice. It takes no run slot
([`cli.md`](cli.md#a-title-written-by-a-model)), so it does not count as the task running; the witness
tells it from the work by the folder it runs in.

### killed-runner

A runner works on 60 tasks and is killed with `SIGKILL` 12 times, each time after a random part of 5
seconds, and started again at once. Half of the kills take the runner alone; the other half its whole
process group, as when a machine stops, so a `git` command in the middle of its work dies too.
After the last kill the tasks have 160 seconds to end: a dead runner's task is free after 60
seconds, and a run that stopped with an error is tried again after another 60.

Broken when a task does not end as completed, a turn of its work that was done is asked again, a title
is asked for after it was written or given up, one process had a task's title written by more than one
agent, a turn, a check or a command began more often than there were crashes, work is lost, `ofs verify`
finds a difference, or an agent or a command still runs. What the documents allow is allowed: a turn
that was cut off is asked again, a title that was neither written nor given up when its process died is
asked for anew by a later one, and a command that was cut off fails its task where the factory does not
say `rerun: true` ([`execution.md`](execution.md)). The scenario then does what a person does,
`ofs retry`.

What it adds: `test/exec/crash.test.ts` stops one task after every step, inside one process, and
compares the logs. It cannot see what a dead process leaves on the disk or in the process table.
Here the process really dies, at any instruction, with six tasks open and git at work.

### killed-agents

Four agents are in the middle of a turn, each with a child process of its own, as a real agent has when
it runs a command. The runner is killed, twice, alone or with its group. Broken when something of
theirs still runs 10 seconds later.

What it adds: `test/runtime/stop-process.test.ts` and `command-runner.test.ts` hold this for the
commands of a stage, and `agent-children.test.ts` for what one agent started. Here four agents have to be
ended at once, by the command as it is built. It is a scenario of its own, and not
a part of `killed-runner`, so that each fault has its own finding.

It covers nothing on Windows, where the scenarios do not run: this one finds processes with `ps` and
kills a process group. There `test/runtime/agent-children-windows.test.ts` holds the promise for one
agent, in the Windows job of CI.

### long-log

2,000 finished tasks and one task whose log has 8,000 events are made by the executor itself. Then the
list and the long task are read with `ofs tasks` and `ofs show`, and 300 times from the server of
`ofs ui`, while new tasks go on beside the reads.

Broken when the 95th percentile of the time of a read is over its limit, or the server's resident memory
is over its limit after any read.

What it adds: `test/ui/large.test.ts` reads 500 tasks and a log of 5,000 events, written straight into
the store, in the process of the test. Here the log is one a task wrote, the server is a process with
memory of its own to measure, and there are enough reads for a leak to show.

### work-pool

48 commands of random weights, from one unit to the whole pool, ask for a pool of 4 units within
4 seconds, each an `ofs exec` process. Light commands keep coming all the while, three for each unit,
so a heavy command never finds the pool empty by chance. 8 commands are killed.

Broken when a command waits longer than the limit, the units of the commands that run add up to more
than the pool (by the witness), a killed command leaves a process, or the pool still counts something
at the end.

What it adds: `test/runtime/work-model.test.ts` tries every order of a few commands on the pool's rules,
with no database, no process and no clock. Here the rules run on the real database, against the real
clock, with holders that die.

## Running a failure again

A scenario prints its seed first, and the last line of a failure ends with the seed and the sizes:

```text
broken: many-tasks: The stress scenario ... t-ymd9se: its log holds 0 ends of its check, not 1 [OFS_STRESS_SEED=2124613218 OFS_STRESS_TASKS=60 ...]
```

Put them in front of the command:

```sh
OFS_STRESS_SEED=2124613218 OFS_STRESS_TASKS=60 node guarantees/check.mjs --only many-tasks
```

**The seed repeats the plan, not the order in which the machine does it.** The times of the kills, the
weights and the reads are the same; which instruction a kill meets is not. A rare fault may need
several runs. To look into one, run the script itself, which prints everything it found, and keep
its folder:

```sh
OFS_STRESS_KEEP=1 node stress/killed-runner.mjs
```

It ends by naming the folder: the home with its stores, the checkout, and the witness (`marks.jsonl`).
Remove it afterwards.

| Variable | |
| --- | --- |
| `OFS_STRESS_SEED` | The seed; a new one when it is not set |
| `OFS_STRESS_TASKS` | Tasks, of `many-tasks`, `killed-runner`, `long-log` and `task-time` |
| `OFS_STRESS_OWN_RUNS` | `many-tasks`: tasks with a process of their own |
| `OFS_STRESS_SLOTS` | Run slots, of `many-tasks`, `killed-runner` and `killed-agents` |
| `OFS_STRESS_KILLS` | Kills, of `killed-runner`, `killed-agents` and `work-pool` |
| `OFS_STRESS_KILL_MS` | `killed-runner`: the longest a runner lives |
| `OFS_STRESS_VISITS` | `long-log`: visits of the long task, ten events each |
| `OFS_STRESS_READS` | `long-log`: requests to the server |
| `OFS_STRESS_COMMANDS`, `OFS_STRESS_UNITS` | `work-pool`: commands, and the units of the pool |
| `OFS_STRESS_KEEP` | `1`: leave the temp folder |
| `OFS_STRESS_BUILD` | Another build to test, instead of `dist/` |

**To see that a scenario can fail**, copy `dist/` to a folder that has the same `node_modules`,
`schemas` and `package.json` beside it, break one line there, and name it in `OFS_STRESS_BUILD`. A new
scenario is not done before somebody has seen it break this way.

## Where the limits come from

They were measured on one Mac only (30 cores, Node 24.18.1), shared with other work: its load
average was 25 to 37. The runs on GitHub's runners are not in the table, but for one of `long-log-memory`. A limit there must hold on 4 slower
cores, so each has a margin of three times or more over what was measured, except for memory, which does not
depend on the speed of the machine (it does on the system). Lower them when the workflow has shown a week of numbers.

| Guarantee | Measured | Limit | Why this limit |
| --- | --- | --- | --- |
| `start-time` | 41 to 44 ms | 250 ms | Before the entry was bundled it was 336 ms ([measured then](history/quality-2026-12.md)); this must be seen |
| `list-start-time` | 142 to 173 ms | 700 ms | 684 ms was the median when every command loaded every module |
| `task-time` | 1.1 to 1.3 s | 5 s | Ten processes started one after another, on slower cores |
| `idle-memory` | 164 to 165 MB | 260 MB | Half as much again |
| `long-log-memory` | 333 to 352 MB in six checks (D-long-log-1, D-long-log-2); 390 to 404 MB before | 450 MB | What the owner asked for. A server that read the log all at once reached 1,009 MB. The server takes more on GitHub's runners: 466 MB on 2026-12-26, when it was 400 MB on the Mac |
| `many-tasks` | At most 6 at once of 6; 24 to 30 s | The slots; 240 s | The slots are exact. The time is only a stop for one that hangs |
| `killed-runner` | 90 s, and 277 s at 90 tasks and 20 kills when a task was stuck | 420 s | The kills and the 160 s to end, twice |
| `killed-agents` | None left, three times in a row | None left after 10 s | A command of a stage has 2 s to end ([`execution.md`](execution.md)) |
| `long-log` | `ofs tasks` 400 to 611 ms, `ofs show` 148 to 242 ms, the server at most 84 ms (95th percentiles) | 1,500 ms | What a person calls at once |
| `long-log`, memory | 404 MB; 519 MB after 2,400 reads, where it levels off | 700 MB | A third over the level it reaches. A server that kept every answer reached 783 MB |
| `work-pool` | At most 4 units of 4; the longest wait 17 to 36 s | The pool; 120 s | A command is passed for 60 s at most, and then waits for those before it |

Two scenarios found faults of the runtime that are mended since. `killed-agents` was broken by every run until
each agent got a watch that ends what it started ([`harness.md`](harness.md#when-the-runner-is-killed)), and
`killed-runner` by some runs until the runtime learned to remove the lock file that a killed `git` leaves
([`execution.md`](execution.md#git-locks)).

## On a schedule

`.github/workflows/guarantees.yml` runs all of them once a day, and by hand with `gh workflow run
guarantees.yml`, with `-f only=<ids>` and `-f seed=<seed>` to run one again. It does not run on pull
requests and is no required check, so it blocks nothing. Every run has a new seed, so a day without a
change is still worth a run.

A broken guarantee opens one issue with the label `factory`, which starts a task of this repository's
factory: the sentence, what was measured, the limit, the seed and the command to run it again
(`node quality/guarantees.ts ask`). While an issue for that guarantee is open, no other is
opened. A guarantee that could not be measured opens none; it fails the run, as a broken one does.

The budgets are also measured after each landing, on the machine of this repository's factory
([`guarantees.md`](guarantees.md#this-repositorys-own-factory)).
