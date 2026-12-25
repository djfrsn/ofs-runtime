# Guarantees of an application

What an application promises about itself, written down in the application and checked by a tool
that needs no factory: a budget a number must stay under, a number that must not get worse, a
replay or a stress scenario that must pass. The format is one file, `guarantees.yaml`; the
checker is [`guarantees/check.mjs`](../guarantees/check.mjs), which imports nothing of the runtime
and needs only Node and the `yaml` package.

```sh
node guarantees/check.mjs --file examples/guarantees/guarantees.yaml
```

```text
kept: small-module: 317 bytes is within the limit of at most 1000 bytes. (The module stays small enough to put in a page.)
kept: open-todos: 1 TODO comments is no worse than the pin of 1 TODO comments. (The number of things left to do in the source does not grow.)
...
```

[`examples/guarantees/`](../examples/guarantees) is that application, with a guarantee of each kind. This
repository's own guarantees are in [`guarantees.yaml`](../guarantees.yaml), with stress scenarios that run the
runtime under load ([`stress.md`](stress.md)).

## The format

```yaml
version: 1
guarantees:
  - id: start-time              # unique in the file: letters, digits, ".", "_" and "-"
    says: The command answers at once.  # the promise, for a person
    kind: budget
    measure:
      run: [node, bench/start.mjs]
      unit: ms
      runs: 5                   # the median of five runs; default 1
      timeoutSeconds: 20        # for each run; default 60
    max: 100                    # or min: exactly one of the two

  - id: bundle-size
    says: The page gets no heavier.
    kind: ratchet
    measure:
      run: [node, bench/bundle.mjs]
      path: total.gzip          # the last line is JSON, and the number is here in it
      unit: kB
    direction: lower            # which way is better: lower or higher
    pin: 212.5                  # or { file: pins.json }, or base: the number at --base
    tolerance: 2%               # or a number in the measure's unit; default 0

  - id: recorded-orders
    says: Every order recorded last year still gives the same invoice.
    kind: replay
    run: [node, replay/orders.mjs]
    withinSeconds: 120

  - id: busy-hour
    says: Memory stays bounded under the load of the busiest hour.
    kind: stress
    run: npm run load-test
    shell: true
    withinSeconds: 300
    measure:                    # optional: starts with the scenario, waits for the load itself
      run: [node, bench/memory.mjs]
      unit: MB
    max: 512                    # needed with a measure: max or min
```

Every guarantee has an `id`, a sentence `says` and a `kind`:

| Kind | Broken when |
| --- | --- |
| `budget` | The number is over `max`, or under `min` |
| `ratchet` | The number is worse than the `pin` by more than the `tolerance`. A better number never breaks it |
| `replay` | The command does not exit 0, or runs past `withinSeconds` |
| `stress` | As a replay; and, with a `measure`, when the number is over `max` or under `min` |

**A measure** is a command that exits 0 and whose last line of standard output (blank lines after
it do not count) is a number and nothing else, or with `path` one line of JSON. The path is keys and list
positions joined by dots (`results.0.p95`), and what it leads to must be a JSON number.
With `runs`, the runs go one after another, and one that gives no number makes the whole
measure give none.

**A command** is a list, the program and its arguments, and is started without a shell. With
`shell: true` beside it, it is one line for the machine's shell (`sh`, or `cmd.exe` on Windows).
On Windows a program that is a `.cmd` file, such as `npm`, needs the shell. A command runs in the
folder of the `guarantees.yaml`, with the environment of the checker and no input. Past its time
it is stopped with the processes it started; one whose own parent had already ended is not found.

**A pin** is a number in the file, or `{ file: <path> }`: a JSON file, relative to the
`guarantees.yaml`, that holds numbers by the ids of guarantees (`{ "bundle-size": 212.5 }`). A
percentage is of the pin. With `pin: base` there is no number to keep: the ratchet is held
against the number at the commit of [`--base`](#the-number-before), with its tolerance.

**A stress measure** starts together with the scenario; the checker does not wait for the load to
be there. If the scenario needs time to come up, the measure's own command must do the waiting,
or its number is taken before the load. When the scenario ends before the measure has given its
number, the number was not taken under the load and the guarantee could not be measured. When
the scenario itself fails, that is the finding, whatever the number was.

The JSON Schema is [`guarantees/schema.json`](../guarantees/schema.json), and the checker
validates against it before it runs anything. A key it does not know is an error that names the
key. One rule is checked beside the schema: two guarantees cannot have the same id.

## The checker

```text
node guarantees/check.mjs [--file <path>] [--only <id>...] [--kind <kind>...] [--json] [--update-pins] [--base <commit>]
```

| Flag | |
| --- | --- |
| `--file` | The file. Default: `guarantees.yaml` in the current folder |
| `--only` | Run only the guarantees with these ids |
| `--kind` | Run only these kinds. With `--only`, a guarantee must fit both |
| `--json` | Print one JSON object instead of a line for each guarantee |
| `--update-pins` | Move the pin of each ratchet whose number is better than it |
| `--base` | Measure the application at this commit too, and give each number before beside the number now ([below](#the-number-before)) |

Guarantees run one at a time, in the order of the file, so that one does not disturb another's
number. Without `--json` each gives one line as soon as it is known: `kept`, `broken`,
`could not be measured`, `no pin` or `pin not moved`, then its message and its promise.

| Exit code | |
| --- | --- |
| 0 | Every guarantee that ran is kept |
| 1 | At least one is broken, and none is an error as in 2 |
| 2 | At least one could not be measured, has no pin, or its pin could not be moved (also when another is broken), or nothing was run: the file or the command line is not valid, or no guarantee fits `--only` and `--kind` |

**Moving a pin.** `--update-pins` moves a pin only to a better number, and never to a worse one:
to loosen a promise, a person edits the file. In a `guarantees.yaml` only the number changes;
a pins file is written again as indented JSON. The file is replaced whole, right after the
guarantee was measured, so a run that is stopped halfway has moved some pins and not others, and
running it again is safe. A pin is left as it is when somebody changed it while the measure ran,
or when it is a YAML anchor or alias another place shares; the guarantee's status is then
`error`, because what was asked for was not done, and its line begins with `pin not moved` and
says why.

**Stopping the checker.** On an interrupt or a termination signal it ends the command that is
running and exits with 128 plus the signal's number. Killed outright (`SIGKILL`, or any forced
end on Windows) it cannot do that. On macOS and Linux its commands are in its process group, so
ending the group ends them too, except one that made a group of its own.

## The number before

With `--base <commit>` (a commit id, a branch, a tag) each guarantee is measured twice, one
right after the other: the application as it was at that commit, then as it is now. The finding
holds the first number as `before`. The measures therefore take about twice the time.

```sh
node guarantees/check.mjs --base origin/main
```

The commit is checked out into a temporary worktree of the same repository, in the system's
folder for temporary files, without running the repository's hooks. There a guarantee is
measured as **that commit's own** `guarantees.yaml` declares it, found by its id. What git does
not hold, such as installed packages, is not in the worktree; an application whose measures need
it says how to make it, beside `guarantees` in the file it has now:

```yaml
baseInstall:                    # run once in the worktree, before the first measure there
  run: [npm, ci]                # a command as above, in the folder of guarantees.yaml
  timeoutSeconds: 300           # default 600
```

Without it the worktree is used as it is checked out.

**No number before.** `before` is `null`, and `beforeReason` says why, when the guarantee did not
exist at the commit, when the commit could not be checked out or its `guarantees.yaml` is not
valid, when its install step, its measure or its scenario failed there, or when the two numbers
have different units. The guarantee is still judged by its own limit. A ratchet with `pin: base`
has no limit then: when the guarantee did not exist at the commit it is `kept`, as its first
number; for any other reason its status is `error`, with the number now beside it. Without
`--base` it is an `error` too, and is not measured.

**The worktree is removed** when the checker ends, also when a measure failed, and on an interrupt
or a termination signal. A checker that is killed outright cannot remove it: the next run with
`--base` in that repository removes the worktrees of checkers that no longer run.

A commit the repository does not have (a shallow clone may lack it) is an error of the command
line: exit code 2, and nothing is run.

## A finding

With `--json` the checker prints `{ "version": 1, "findings": [...], "errors": [...] }`: one
finding for each guarantee that ran, or, when nothing was run, no finding and the reasons in
`errors`. With `--base` there is also `base`, the full id of the commit.

```json
{
  "id": "start-time",
  "kind": "budget",
  "status": "broken",
  "says": "The command answers at once.",
  "before": 82,
  "measured": 120,
  "limit": 100,
  "unit": "ms",
  "message": "120 ms is over the limit of 100 ms; bring it back to 100 ms or less.",
  "command": "node bench/start.mjs",
  "seconds": 1.204
}
```

| Field | |
| --- | --- |
| `id`, `kind`, `says` | As in the file |
| `status` | `kept`, `broken`, or `error`: it could not be measured, it has no pin to be held against, or its pin could not be moved |
| `measured` | The number; `null` when there is none. Of a replay, and of a stress scenario without a measure or that failed: the seconds it ran |
| `before` | Only with `--base`: the number at that commit, or `null` when there is none |
| `beforeReason` | Only when `before` is `null`: why, in one sentence |
| `limit` | `max` or `min`; where `measured` is seconds, `withinSeconds`. Not on a ratchet |
| `pin` | On a ratchet, instead of `limit`: the pin the number was held against, before any move, or with `pin: base` the number at the base; `null` when there is none |
| `unit` | Of `before`, of `measured` and of `limit` or `pin` |
| `message` | One sentence to act on |
| `command` | The command as one line: of a budget and a ratchet the measure's, of the others their own |
| `seconds` | How long the whole guarantee took, without the measure at the base |

## From a factory

The checker is a command like any other, so a factory calls it where it calls its tests: as a
check of a stage or as a command stage ([`execution.md`](execution.md#a-command-stage)). With
`findings: true` beside the command, the runtime reads what it printed on standard output as the
answer of `--json` and **records it on the task**: one event `findings.recorded` for each run
([`events.md`](events.md#findings)), and on the task the findings of the last run with the number
of runs (the field `findings` of `ofs show --json`, of the MCP tool `get_task` and of the control
room's API; `ofs show` prints them, and [the page of the task](ui/task.md#the-guarantees) and
[its row in the list](ui/tasks.md) show them). The runtime gives the command `OFS_TASK_BASE`, the commit
the task's change is measured from ([`execution.md`](execution.md#the-base-a-command-is-given)),
which is what `--base` needs.

The runtime decides nothing by the findings. What a broken guarantee means is the exit code's and
the blueprint's, in one of two forms.

**As a check**, a broken guarantee goes back to the agent in the same conversation, with the
message of its finding:

```yaml
implement:
  worker: implementer
  x-ofs:
    checks:
      - name: guarantees
        run: node guarantees/check.mjs --json --base "$OFS_TASK_BASE" || test $? -ne 1
        findings: true
```

A check fails on every exit code but 0. `|| test $? -ne 1` makes 1 the only one that fails, so
that the task goes on when a guarantee could not be measured, with that on its record; without it
the agent is asked to repair that too. (This is for `sh`; on Windows a check runs in `cmd.exe`.)

**As a command stage**, the edges decide. The command writes the exit code to the outputs file,
where the conditions of the edges read it, and the answer beside it for the stage that comes next:

```yaml
guarantees:
  worker: foreman
  prompt: The runtime checks the application's guarantees.
  x-ofs:
    run:
      shell: sh
      command: |
        answer=$(node guarantees/check.mjs --json --base "$OFS_TASK_BASE")
        code=$?
        printf '%s\n' "$answer"
        printf '{"exit":%s,"answer":%s}' "$code" "$answer" > "$OFS_OUTPUTS_FILE"
      findings: true
  to:
    - stage: implement
      when: A guarantee is broken.
      x-ofs:
        when: { output: exit, equals: 1 }
    - stage: report
      when: Every guarantee is kept, or one could not be measured or nothing was run.
      x-ofs:
        when: { output: exit, in: [0, 2] }
```

[`examples/guarantees/factory/`](../examples/guarantees/factory) is a whole factory with this
stage.

In both forms the task goes on at every exit code 2, which is more than a guarantee that could not
be measured: another one may be broken beside it, or nothing was run at all, because the agent
left a `guarantees.yaml` that is not valid, for example. The record on the task says so (the
broken finding, or `errors`). A blueprint that must not let that pass sends 2 back too.

**An output that is not findings** (not JSON, another version, nothing, or longer than 131,072
characters) is recorded as not readable, with the reason, and the exit code decides as it would
have. Only the answer may be on standard output: a script started through npm needs
`npm run --silent`. A key the format does not have is left out of the record.

A factory that does not declare `findings` pays nothing: no event and no field.

This repository's own factory ([`factory/factory.yaml`](../factory/factory.yaml)) calls the checker
after each landing, for the budgets only
([below](#this-repositorys-own-factory)), and on no task but one that mends a broken budget. A budget
needs a machine to itself to be a verdict, and a task shares the machine with others. To measure
alone in the work pool is possible, but holding the whole pool cost 301 seconds of waiting in one
round, too much to pay on every round of every task
([`dogfood.md`](dogfood.md#budgets-are-not-measured-on-a-task)).

**A measure that needs the machine to itself** runs as `ofs exec --weight all -- <command>`
([`work-pool.md`](work-pool.md)): it is then alone among the work that goes through the pool. That
does not cover what does not go through it, such as an agent's own tool call that does not use
`ofs exec`, a command of weight 0, or another program on the machine. In a check or a command stage
give the check or the stage `weight: 0`: under a command that holds units already, `ofs exec` does
not ask the pool. Its wait then counts in `timeoutSeconds`.

## Where a finding can go

There are four places, and the blueprint or an automation chooses, never the runtime. The lines
are from [`examples/guarantees/factory/`](../examples/guarantees/factory), which has all four.

**Back to the implementer**, while the task runs: the edge the exit code 1 takes. The findings are
the stage's outputs, which the implementer reads. (As a check of `implement`, the first form
[above](#from-a-factory), it goes back in the same conversation.)

```yaml
to:
  - stage: implement
    when: A guarantee is broken.
    x-ofs:
      when: { output: exit, equals: 1 }
```

**To a gate**, when the implementer does not get it back: on the stage `implement`, a limit of
visits at which a person is asked ([`execution.md`](execution.md#the-gate-at-a-visit-limit)). The
gate shows the findings. `accept` goes on to `report` with the guarantee broken, `again` allows one
more round, `stop` fails the task.

```yaml
x-ofs:
  maxVisits: 3
  atVisitLimit:
    accept: report
```

**Only on the record**, when nothing has to wait for it: an edge that goes on. The finding is on
the task (`ofs show`), and here the last stage names it in its report.

```yaml
- stage: report
  when: Every guarantee is kept, or one could not be measured or nothing was run.
  x-ofs:
    when: { output: exit, in: [0, 2] }
```

**To a task of its own**, after the change has landed: an automation whose command lists the
finding as an item. The next section says how.

```yaml
x-ofs:
  poll:
    run: node landed/list.mjs
    timeoutSeconds: 1800
    maxItems: 5
```

## After a landing

A guarantee can be broken on the target branch although each task was checked: a person accepted
it at the gate, it could not be measured in the task, two changes that each stay within the limit
pass it together, or somebody landed a change without the factory. The automation
[`after-landing`](../examples/guarantees/factory/automations/after-landing/automation.md) of the
example looks there. While `ofs start` runs, its command
([`landed/list.mjs`](../examples/guarantees/factory/landed/list.mjs)) runs every minute as a
[poll trigger](execution.md#poll-triggers):

1. It asks `ofs tasks --json` and `ofs show --json` for this machine's checkout, which the newest
   completed task names (before the first there is nothing to look at), and fetches `main` from
   `origin`.
2. For each commit that landed since the last look, oldest first, it makes a temporary worktree
   and runs that commit's own `guarantees/check.mjs` there, with `--base` the commit before. The
   first look takes the newest commit alone. With a `package-lock.json` it runs `npm ci` first; the
   base has [`baseInstall`](#the-number-before) for that.
3. It lists one item for each guarantee that is broken. The request names the guarantee, the number
   before and now, the limit or pin, the commit, and the task that landed it, which the commit's
   message or that of a commit it merged names (`(task <id>)` in the runtime's commits, or an
   `ofs-task:` line).

**One task for one breakage.** An item's key is the guarantee and the commit it was first seen
broken at, and [a key starts a task once ever](execution.md#poll-triggers). The command lists a
breakage at every look until it is mended, so one whose task was not started, because a look or the
runner was stopped, starts at the next. Later landings on the broken branch give it no new key;
once it was mended and breaks again, that is another key and another task. For a guarantee with
`pin: base` each commit that makes it worse than its tolerance allows is a breakage of its own, and
is listed until the number is back at the pin it broke. No second task starts when the first ends
without mending: `ofs retry` goes on with a failed or cancelled one, and after a completed one a
person starts another.

**The mend is held against the commit before the breakage.** The task starts from a commit that
has the worse number already, so the stage `guarantees` finds a guarantee with `pin: base` kept
whatever the task did. The automation therefore starts its tasks at a stage of their own
(`stage: broken`), a command that reads the guarantee and the commit from the item's key. After
`guarantees` such a task comes to one stage more, `mended`, which checks that one guarantee with
`--base` the commit before it broke, and sends the task back to `implement` while it is broken. No
other task comes to the two stages.

**When there is nothing to do** the command reads the task list and one task, and fetches. It
measures nothing, and calls no model.

**A commit that cannot be measured** starts no task that says it broke something. The poll fails
with the commit, the guarantee and the reason in its record (`ofs triggers after-landing --json`),
because the runtime keeps what a command said only of a poll that failed or listed nothing. A failed poll starts
nothing, so another guarantee that is broken at that commit is listed by the poll after the record
was written. The commit is not measured again; the next one that lands is.

**What was broken before the first look** is listed too when the guarantee has a limit or a pin of
its own. The request names the commit it was first seen at, and the task that landed that, and the
number before, or the reason there is none, shows that it did not break there. One with `pin: base` is held only against the
commit before, so what made it worse earlier is not seen.

To use it, copy `automations/after-landing/`, `landed/` and the stages `broken` and `mended` with
the edges to them, and change the constants at the head of the script: the factory's name, the
branch, how the application is installed. A task starts from `origin/HEAD` of the checkout; one
without it (`git remote set-head origin main` sets it) starts tasks from its own `HEAD`, which may
not hold the landing yet. The command has the
cleaned environment of [`config.md`](config.md#what-a-command-the-runtime-runs-sees-and-why), so a
fetch that needs a variable, such as an SSH agent's, needs it in `commands.env.pass`. Its state is
one file, `after-landing/<factory>.json` under `OFS_HOME`. In a blueprint that delivers before any
review, the stage `broken` needs a gate: the runtime starts no task at a stage from which a delivery
is reached with neither a review nor a gate in between.

### This repository's own factory

This repository's factory has the automation
([`after-landing`](../factory/automations/after-landing/automation.md),
[`factory/landed/list.mjs`](../factory/landed/list.mjs)) for its own
[`guarantees.yaml`](../guarantees.yaml). **It is switched off** (`enabled: false`) since 2026-12-25, on
the owner's decision; the daily run on the forge still measures the budgets. It differs from the
example in this:

- **Only budgets** (`--kind budget`), and without `--base`: a budget has a limit of its own, and the
  number before would double the time the pool is held. The stress scenarios run on the forge once a
  day ([`stress.md`](stress.md#on-a-schedule)). That run measures the budgets too and opens an issue
  for a broken one, so a budget that is broken in both places can get two tasks.
- **Once for each commit that landed**, every minute that `ofs start` runs and something has landed.
  A look that is stopped in the middle of a commit begins that commit again. When nothing has
  landed it measures nothing, and lists only a breakage that no task was started for yet.
- **The install and the build come first**, as `ofs exec --weight 3`. Then
  `ofs exec --weight all -- node guarantees/check.mjs --json --kind budget` holds the whole
  [work pool](work-pool.md), for the measure only.
- **The task** has the ticket key `X-keep-<guarantee>`. It starts at `broken`, goes to `implement`,
  and after each visit there to `mended`, which builds the change and measures that one budget, again
  with the whole pool. From there it goes the way of every task of this factory: review, delivery,
  the `ship` gate and the landing. No other task comes to the two stages; one that a person starts at
  `broken` (`ofs run --stage broken`) fails there.
- **A gate on `broken`**, `gone`, opens when `guarantees.yaml` holds no such budget any more or cannot be read: `mended`
  could then measure nothing, so a person answers `go-on` or `stop`. It is also what lets a task start
  there (the rule above), because the draft pull request of this factory is opened before the review.

**What "alone" covers.** Nothing that holds units of the work pool of this `OFS_HOME` runs beside the
measure: no check of a stage, no command stage with a weight, no `ofs exec`. It does not cover what is not in that
pool: the agents themselves and the commands they start without `ofs exec`, commands of weight 0,
other polls, `ofs start` itself, and every other program on the machine. So a budget can still read
as broken because of something else; so the request says to change nothing, and to give the number,
when the budget is kept before any change.

**What it costs the others.** Once the measure has waited 60 seconds, only a command of
[a task that goes first](work-pool.md#a-task-that-goes-first) passes it. The other tasks' commands
then wait until what was running has ended and the measure is done, once for each commit that landed.
An `ofs start` that is asked to stop waits for a look that is running, as for any poll
([`cli.md`](cli.md#ofs-stop---now)), and this one can take long; `ofs stop --now` does not wait.

### Another check after a landing

The shape is the same for any check: a command that finds what landed, a check, and one item with
a key for each thing that is to become a task.

- **Another program**, such as an end-to-end test or a scan: put it in the place of the checker, and
  list an item for each failure, with the failure and the commit as the key.
- **A tester that uses the product** is an agent, so it runs in a task and not in the command. The
  command measures nothing and lists one item for each commit that landed, with the commit as the
  key, and the automation names the stage where such a task starts (`stage: try`, say), whose
  worker is the tester. What it finds is that stage's output and goes to one of the four places as
  any finding does: an edge to `implement` in the same task, a gate, or the record. Unlike the
  guarantees it costs an agent's turn for every landing. The example does not have it.

## Not built

- Starting a task from a finding in the runtime: it records findings and starts nothing by them. An
  automation does it ([After a landing](#after-a-landing)); this repository's daily workflow does it
  from outside, and opens an issue that its factory polls ([`stress.md`](stress.md#on-a-schedule)).
- A start at the moment of a landing: the runtime has no such trigger, so a command looks every
  minute. Nor is it told the checkout, nor given a place for its state.
- The findings of earlier runs on the task: they are in its log, and the task carries the last.
- Setting budgets when work is planned.
- This repository's own pins (`quality/pins/`) in this format. They stay as they are
  ([`quality.md`](quality.md)).
- Packaging: the checker is run from a checkout of this repository. It is not in the
  published package and has no command of its own.
