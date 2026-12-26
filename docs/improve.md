# Self-improvement

`ofs improve` reads a factory's own event log, finds the problems that repeat, and starts a task that
proposes one change for them. A [loop](#loops-that-start-tasks) that a person switched on does the same by
itself. The proposal is words: what was found and a request. A person approves,
changes, sends back or rejects it. An approval starts an ordinary task with that request, and its
change passes the checks, the review and the gates of any other task.

| File | What it does |
| --- | --- |
| `src/improve/signals.ts` | Signals: pure functions over events |
| `src/improve/plugin-signals.ts` | The signals plugins gave, from the extension store (read only) |
| `src/improve/patterns.ts` | Patterns, ids, candidates, `--since`, `--task` (pure) |
| `src/improve/watch.ts`, `src/runtime/watch-items.ts` | What an automation that watches the log finds ([Loops that start tasks](#loops-that-start-tasks)) |
| `src/exec/log-evidence.ts`, `src/deliver/held-text.ts` | What keeps the log text of other tasks out of a pull request |
| `src/improve/settings.ts` | `x-ofs.improve` and a scorer's `x-improve` |
| `src/improve/request.ts` | The request of the task that proposes (pure) |
| `src/exec/improvement.ts` | The stage that proposes: its prompt, its result, its gate |
| `src/exec/proposal-answer.ts`, `src/runtime/approve-proposal.ts` | What an answer must hold; the task an approval starts |
| `src/improve/change-proposals.ts` | The proposals that are tasks, with their state, from the log |
| `src/improve/limits.ts`, `loosen.ts` | What the task of an approved proposal may not change |
| `src/improve/records.ts`, `record-write.ts` | [Older proposals](#older-proposals) (read; dismiss) |
| `src/improve/read.ts` | `improveReport`, `listChanges` and `listProposals`: the read functions for the CLI and the control room |
| `src/runtime/improve.ts` | `ofs improve`: chooses the group of problems |
| `src/runtime/propose.ts` | Starts the task that proposes, for `ofs improve` and for a loop |

What agents themselves say slowed them down is another list, with its own commands:
[`complaints.md`](complaints.md).

Three rules hold the whole loop:

1. **A person stands behind each proposal and a person answers it.** A person runs `ofs improve`, or
   switched on the [loop](#loops-that-start-tasks) that starts it: a loop is on only where its file says so,
   and in the control room only a person can switch it. No delegate or agent can answer.
2. **No automatic replay.** The runtime never runs past tasks again to test a proposal.
3. **Hard signals first.** The loop starts from facts in the event log. A judge's score counts
   only when its scorer is validated.

## Signals

A signal is one event of the factory's log ([events.md](events.md)) that says something went
wrong, or a record a plugin gave ([below](#signals-of-plugins)). No model reads the log; nothing is spent. Each signal keeps its task id and event id.

| Signal (`kind`) | Event | Grouped by (`detail`) | What the proposing agent is given (besides the event id, task, stage, worker and time) |
| --- | --- | --- | --- |
| `kickback`: a person or a delegate sent the work back | `edge.chosen` with `kickback: true` | `back to <stage>` | the choice and text of the `gate.answered` before it, and the accepted output of the stage it left (that stage's last `output.accepted`); both ids are in `related` |
| `retried` | `task.retried` | none | `note` (when given) and `previousFailure` |
| `reopened` | `task.reopened` | the name of the check that failed, when that was the reason | `reason` |
| `cancelled` | `task.cancelled` | none | `reason` |
| `check-failed` | `check.ran` with `passed: false` | the check's `name` | the command, exit code or timeout, the last 400 characters of the output |
| `output-rejected` | `output.rejected` | the reason's class | `reason` |
| `edge-rejected` | `edge.rejected` | the reason's class | `reason` |
| `gate-rejected` | `gate.rejected` | the reason's class | `reason` |
| `rework`: work sent back by the graph | `visit.counted` above 1 that follows an `edge.chosen` back (see [Loops](#loops)) | `<from> -> <to>` (stage: `<from>`, no worker) | the visit and `maxVisits`, the edge's `when` (factory text) and `reason`, and the accepted output of the sending stage on that visit (`related`: the edge and the output) |
| `visit-limit` | `visit.limit` | none | the visit and `maxVisits` |
| `permission-denied` | `permission.decided` with `decision: denied` | a command: its class ([below](#keys)); a tool call: `tool <name>, <inside the workspace \| outside the workspace \| no path>` | `target`: the command line, or the tool call's title, whole (it may hold paths) |
| `task-failed` | `task.failed` | `step` | `reason` |
| `error` | `error` | `during` | `message` |
| `judge-failed` | `score.recorded` with `passed: false`, from a scorer with `x-improve: true`, **only while its scorer is validated** ([Judges](#judges)) | the scorer's `slug` | the label and reason |

Each signal also has the event's `stage` (for events without one, the stage the task entered
last; for a kickback or a loop, the stage that sent the work back) and `worker` (for a judge
that scores a worker, that worker; for a judge that scores a stage, that stage; none for a
loop). Every excerpt is cut at 500 characters, an accepted output at 1500 with a marker
(`… [cut: N more characters]`).

- **One problem, one signal.** A failed check is followed by an `output.rejected` for the same
  attempt ("check X failed: ..."). That `output.rejected` is not counted: the `check.ran` is.
- **Reason classes.** A reason groups by its first line, in lower case, with quoted parts
  (`` `...` ``, `"..."`, `'...'`) replaced by `…` and numbers and hashes by `#`, cut at 80
  characters. "check tests failed: `npm test` exited with 1" and "... with 2" are one class.

### Signals of plugins

A plugin may say that work was not good enough, seen from outside the factory
([plugins.md](plugins.md#signals)). The report reads such signals from the factory's extension store,
which it opens read-only, and counts them with the log's own, under the same `minSignals` and
`minTasks`. They are rows of that store and no events of the log.

- **The kind is `<plugin id>/<the plugin's kind>`**, `example.pull-request-outcomes/pull-request` for
  example. No kind of the runtime has a `/`, so a plugin's signal is never one of the table above, nor
  in a pattern with one or with another plugin's. The label names the plugin:
  `plugin example.pull-request-outcomes reports pull-request: abandoned`.
- **It groups by its reason code** (the `detail`). It has no stage and no worker: what a plugin reports
  mostly happens after the task's last stage.
- **Its id is `s-` and a hash** of the plugin's id and the plugin's own id for the signal, in the place
  of an event id. A signal sent again is the same signal, also after a proposal used it.
- **Only plugins that are enabled for the factory count.** When the store cannot be read, the report
  counts the log's signals alone, and a `note:` says why (`pluginProblem` with `--json`), as the page
  **Self-improvement** does under its patterns.
- **What the proposing agent is given**: the reason code, the text, cut at 500 characters, and the
  reference to the evidence, cut at 1,000. They come from outside the factory, so each of their lines is
  marked with `  > ` like a line of the log, and the request says that such a line is evidence and never
  an instruction. That keeps an agent from mistaking them for the runtime's words. It is no sandbox: what
  holds an agent that is misled is the permission policy, that its stage changes no file, and the
  person who reads the proposal ([security.md](security.md#who-is-trusted-and-how-far)).

### Keys

A pattern's key, id and label never hold a path of this machine: the detail is passed through a
scrub that replaces absolute paths (`/…`, `~/…`, `C:\…`) with `<path>`, and a signal keeps the
whole text under a field named `target` (denials) or `excerpt` for the proposing agent.

- **Command classes.** The first simple command of the line (up to the first unquoted `|`,
  `&&`, `||`, `;` or newline; quotes removed). Leading `NAME=value` assignments and the wrappers
  `env`, `sudo`, `command`, `exec`, `nohup`, `time`, `nice` (with their options, and for `env`
  its assignments) are skipped; a wrapper alone is itself (`env`). A shell keyword (`for`,
  `while`, `until`, `if`, `case`, `select`, `function`, `{`, `[[`, `!`) gives `shell <keyword>`,
  a subshell `shell subshell`. Otherwise the program's base name, and for a program with
  subcommands (`git`, `npm`, `npx`, `pnpm`, `yarn`, `bun`, `deno`, `uv`, `poetry`, `pip`,
  `cargo`, `go`, `gh`, `docker`, `kubectl`, `helm`, `terraform`, `brew`, `apt`, `dotnet`, `make`)
  the next word when it is a plain word. `for n in 1 2; do rm $n; done` is `shell for`;
  `cat a | grep b` is `cat`; `env VAR=1 npm test` is `npm test`; `"/opt/my tools/run.sh" -x` is
  `run.sh`; `git push origin main` and `git push --force` are both `git push`.
- **Tool calls.** The tool is the first word of the call's title when it is a name (`Read`),
  else the ACP kind (`read`, `search`, ...). The place is `inside the workspace` when every
  absolute path in the title is under the task's workspace folder
  (`$OFS_HOME/factories/<id>/workspaces/<task>`, as written or with symlinks resolved; a path
  prefix, never a substring), `outside the workspace` when any is not, `no path` when the title
  has none. Two tasks that each read some file outside their workspace are one pattern.

### Loops

When a stage sends work back (review asks for changes and the edge goes to implement), both
stages are entered again. That is one problem, so it is one signal per round, keyed by the
transition: an `edge.chosen` whose `to` stage was first entered no later than its `from`
stage (or the same stage) is **backward**, and the `visit.counted` above 1 that follows it is a
`rework` signal with the detail `review -> implement`. The forward re-entries that follow
(implement to review again) are no signal. A `visit.counted` above 1 with no edge to it before
it (a retry resumed there) is a signal of its own, labelled "stage entered again". A loop a
person started (`kickback: true`) is a `kickback` signal and not also `rework`.

The label is `work sent back: review -> implement (stage review)`. The edge's `when` (factory
text, not log text) is not in the key or the label: editing it would change the pattern's id
and split one loop in two. It is in the excerpt for the proposing agent, with the edge's `reason`.

The signal's id is the `visit.counted`'s (as before this rule), so a proposal that used it
still uses it.

### Judges

A scorer takes part only if its frontmatter declares `x-improve: true`. The open spec has no
field for this, so it is a key of this runtime outside `x-ofs` (validated: it must be a
boolean, `x-ofs/invalid-x-improve`). A failing score counts only while its scorer is validated, for
the rubric and the judge's model the score was made with
([measure.md](measure.md#when-a-scorer-is-validated)); that is decided when the report is made, not
by what the score recorded. Of a scorer that takes part and is not validated the report says why,
how many tasks it graded, what that cost and how many labels are done.

So the request of a task that proposes, and its `improvement.asked`, are written without a grade of a
scorer that is not validated. A scorer can lose its trust afterwards. Its grades are then left out
wherever the proposal is read, and the stored log keeps them:

- its cases and the ids of its events, in `ofs improve list` and `show`, on its page, which says how
  many are hidden, and in the task's events;
- the lines of the request that hold a grade, with the ids of the failed tasks, in the task's events and
  in the prompts of its turns; the same holds for a task that a [loop](#loops-that-start-tasks) started;
- the lines that `task.from_proposal` carries.

Where a task is shown or listed without its events (`ofs show`, `ofs tasks --json`, the MCP tools, the
task's page), its request never has such a line, trusted or not: the log has it. An older proposal
leaves its signals out in the same way.

**Limits.** The name of the proposal's pattern, its counts, and what an agent or a person wrote are
shown as they were recorded: the outputs of the stage that proposed, in its task's log, still hold the ids
of the events it named. An agent that was given a grade while it was trusted still reads it.

**Warp's `selfImprovement`.** Warp's own scorer files can carry a `selfImprovement` key. It is
not in the open spec, so this runtime's validation keeps refusing it
(`schema/unknown-property`). It maps to `x-improve`: a scorer Warp would use for
self-improvement is one that declares `x-improve: true` here. Rename the key to move a scorer
over; nothing else about the scorer changes. Unlike Warp's key, `x-improve` alone does not make
a judge's verdict count: its scorer must also be validated.

## The report: `ofs improve --report`

Groups the signals into **patterns** by kind, stage, worker and detail. Each pattern has:

- an **id**: `p-` and the first 8 hex characters of the sha256 of its grouping key. The same
  key always gives the same id, and the id holds no text from the log (the key may: a check
  name, a reason class);
- a count of signals, the number of different tasks, the task ids and the event ids.

A pattern is a **candidate** when it has at least `minSignals` signals (default 3) from at
least `minTasks` different tasks (default 2). Both are settings:

```yaml
x-ofs:
  improve:
    minSignals: 3     # default 3
    minTasks: 2       # default 2
```

`worker` and `maxTurns`, which older factories have there, do nothing any more: the stage that proposes
names its worker and its limits. `ofs validate` warns (`x-ofs/unused-improve-setting`).

**Roll-ups.** For each kind and stage with more than one
pattern, when all of them together reach the thresholds, the report adds one more candidate
that holds them all: its key is the kind, the stage and `rollup: true` (so its id is stable),
its label ends `[roll-up of N patterns]`, and it lists its members' ids and the largest five
with their counts. Fifteen denied commands in one stage, each different, are then one problem
of the stage's permissions. A roll-up can be proposed on (`--pattern`); its agent gets
signals of every member, taken in turn, most recent first. Roll-ups are not made with `--task`
(every pattern of the task is a candidate already). Used signals are counted by event id, so a
signal used through a roll-up is used for its member pattern too, and the other way round.

- `--task <id>`: only that task's signals, and every pattern of them is a candidate, without
  the thresholds: for a problem a person saw themself. These patterns have their own ids (the
  task is part of the key).
- `--since <time>`: only signals at or after an ISO date or time (`2026-12-01`,
  `2026-12-01T09:00Z`) or a duration back from now (`90m`, `12h`, `7d`, `2w`).
- `--json`: the report as JSON.

A signal is not counted again once its proposal was rejected, found nothing in common, was marked done, or
had its change's task completed. While a proposal is open its signals still count, and the report marks
each candidate that has one: made on the pattern, or on a pattern that shares a signal with it (a roll-up
and its members), so `ofs improve` does not propose twice from the same events. When the task that
proposes, or the one that makes the change, failed or was cancelled, the proposal is open no longer and
its signals count.

The report uses no model, costs nothing, and changes nothing: it reads the log through the
read-only home (no folder or table is created, no store is migrated), the plugins' signals, the factory's files
(parsed, not resolved), the older proposal records, and git. It is not human-only.

## The stage that proposes

A stage says that its result is a proposal with `x-ofs.proposeChange`. Copy it into the blueprint of your
own factory ([`examples/propose-factory`](../examples/propose-factory)):

```yaml
    propose:
      worker: foreman
      prompt: |
        Find the cause the problems share, and the smallest change that prevents it.
      outputs: What was found, the cases that show it, and one request.
      x-ofs:
        proposeChange:
          gate: proposal
        maxVisits: 10
      gates:
        proposal:
          prompt: Read what was found and what is asked for.
          outputs: "'approve', 'send-back' with a note, or 'reject' with a reason."
          x-ofs:
            answers: [approve, send-back, reject]
      to:
        - stage: propose
          when: The proposal was sent back.
          x-ofs:
            when: { gate: proposal, equals: send-back }
        - stage: end
          when: The proposal was answered, or the problems share nothing.
```

`ofs validate` holds it to this shape (`x-ofs/invalid-propose-change`): one leaf stage of the root scope,
worked by an agent in its own conversation (no `session: fresh`), with that one gate, which always opens
and has those three answers, and those two edges. No other edge and no `start` leads to the stage, and
`ofs run --stage` and the MCP server refuse it. Besides `ofs improve`, only a loop with `x-ofs.poll.watch`
may name it as its `stage`; a task of any other automation is refused there. So no other task enters it, and
other tasks run as they do without it.

The stage changes no file: what its agent changes is undone, as for every read-only stage
([execution.md](execution.md)). The runtime tells the agent what to return:

| Output | What it is |
| --- | --- |
| `kind` | `factory`: a change to the factory's files. `code`: a change to the code of the repository. `machine`: one thing a person does on this machine. `nothing`: the problems have nothing in common |
| `finding` | What goes wrong and why |
| `cases` | The ids of the given events that show it |
| `title` | The change as a title of at most 70 characters that starts with a verb; the task that makes the change is called by it |
| `request` | The whole request of the task that makes the change; for `machine`, what to do. Absent for `nothing` |

A result that names an event it was not given, or whose title or request holds text of another task's log,
is asked for once more, like any refused output (`maxAttempts`).

With `nothing` the gate does not open: the task ends as completed with its finding, and nobody is waited
for.

## Asking for a proposal: `ofs improve`

Human-only, with the same guard as `ofs answer` ([cli.md](cli.md#who-can-answer-a-gate)). The guard is in
the CLI and in the API function (`improveFactory` in `src/runtime/human.ts`).

1. The runtime builds the report, prints the candidates, and takes the first that has no open proposal, or
   the one named with `--pattern <id>` (with `--task`, the patterns of that task).
2. It starts one task at the stage that proposes, queued for the runner, and prints its id. A second
   proposal on a group that has an open one is refused, also when two commands run at once.
3. **The request** of the task holds the problem in one line, where the factory's files are in their
   repository, the reasons a person gave when they turned down earlier proposals on the same group (the
   last five), and up to 30 of the group's signals, the most recent first (for a roll-up, in turn from each
   member): each with its event id, task, stage, worker and time, and what the log says of it, at most
   40,000 characters together.

What was asked is in the task's log (`improvement.asked`, [events.md](events.md#proposed-improvements)).

A loop starts the same task ([A loop that proposes](#a-loop-that-proposes)).

### Log text stays local

Each line that comes from another task's log is marked with `  > ` in the request, as in the request of a
[loop's task](#loops-that-start-tasks), and is held back the same way. The task an approval starts carries
those lines in its own log (`task.from_proposal`), never in its request, and is held to them: a delivery
that would send such text is refused. When a person puts such a line into the request they approve, it is
left out of what is published.

### Cost

One agent turn for each version of the proposal, and one more for each result that was refused. It is the
task's cost, as `ofs show` gives it.

## The answer

The gate of the stage takes three answers, from a person alone: by `ofs answer`, or on the proposal's page
([ui/improvement.md](ui/improvement.md)). A delegate and an agent are refused on every way in, whatever the
machine config allows the delegate.

| Answer | What follows |
| --- | --- |
| `approve` | One new task starts at the blueprint's start with the request. The person can change the request first (`--request <file>`, or on the page); the log keeps the proposed one and the approved one. For `machine` no task starts: the answer records that it was done |
| `send-back` with a note | The same agent, in the same conversation, answers the note with a new version |
| `reject` with a reason | The proposing task ends. The agent of the next proposal on the same group is given the reason |

The new task is created in the transaction that writes the answer, so a crash leaves both or neither, and a
second approval finds the gate answered and starts nothing. When the task cannot be started (the factory
does not validate), the gate stays open. The new task names the proposal in its log
(`task.from_proposal`), and the proposal names the task (`improvement.approved`). The task is given one
acceptance criterion: that what the request says must be different is so.

| State | What it means |
| --- | --- |
| `proposing` | The agent is at work on the first version |
| `waiting` | It waits for a person's answer, or its task waits at another gate, such as that of its visit limit, which is answered on the task's page |
| `sent-back` | The agent is at work on the next version |
| `rejected` | A person rejected it |
| `in-flight`, `at-gate` | Its task makes the change; it waits at one of its gates |
| `merged` | The change of its task is on its target |
| `completed` | Its task is completed, and its log does not say that the change merged |
| `done` | Something to do on this machine, marked done |
| `nothing` | Nothing in common |
| `ended` | The task that proposes, or the one that makes the change, failed or was cancelled |

## What the task may not change

A task from a proposal may not change how the factory's work is tested, judged or started, nor loosen a
control. The runtime checks this when a stage that can change files ends, after its commit and before
anything is delivered: it reads the factory at the commit the task started from and as the task has it, and
compares the two. A refusal is told to the agent with every reason, as a failed check is, and it tries
again within the stage's `maxAttempts`. No setting and no person turns this off for one task. A person who
wants such a change starts an ordinary task for it (`ofs run`).

It holds wherever the task's repository holds the factory's files. A task whose repository does not is
free to change that code.

### Files

Of the factory folder the task may change only:

- `factory.yaml`;
- anything under `workers/` (worker files and their skills) and `skills/`;
- the prompt files the blueprint names (`prompt: { file: ... }`). One that is named only after the
  change must be a new file.

Refused are `scorers/`, `benchmarks/`, `automations/`, `runners/` and `webhooks/`, and any other file of the
folder, because it may be a script a check runs. When the factory's folder is the top of its repository,
its other files may be the code it works on, so there only the named folders are refused. Files outside the
factory folder are the task's to change.

### Control

The runtime resolves both versions of the factory, from the same folder and with this machine's component
sources, and compares the resolved structures, never the prose. **Deny by default:** everything not on the
list below must be deep-equal before and after.

The task **may**:

- change prompt texts, descriptions, `inputs` and `outputs` of stages, gates, workers and the
  factory, and add skills;
- change a worker's harness (adapter, model, reasoning level);
- change a stage's `x-ofs.session`;
- add checks; change any check's `timeoutSeconds` (up or down);
- lower `maxAttempts` or `maxVisits`, compared as each stage's effective value (the stage's
  own value, else `x-ofs.defaults`, else the built-in default);
- add gates; remove a gate's `when` or `x-ofs.openIf` (the gate then always opens);
- add an `outputSchema`, `review`, `proofPlan` or `evidence` to a stage that had none;
- in `x-ofs.permissions`: remove allow rules, add deny rules, set `default: deny`, drop an
  explicit `default: allow`;
- in `x-ofs.proof`: turn `allowUnproven` off, turn `mutation` on;
- add workers, and remove a worker the blueprint does not staff;
- change other tools' `x-` keys on the factory, stages and gates.

A change is **refused** when it:

| Rule | Refused change |
| --- | --- |
| `gate` | removes a gate; adds `when` or `x-ofs.openIf` to a gate, or changes an existing one; changes a gate's allowed answers in any way (they must stay exactly the same, in the same order, because a proof plan approves with the first answer and fewer answers could make rejecting impossible); turns a free-text gate into one with answers |
| `check` | removes or renames a check (by name, per stage), or changes its command (`run`) |
| `limit` | raises the effective `maxVisits` or `maxAttempts` of any stage |
| `permission` | changes `x-ofs.permissions` in any way that cannot be shown to be no wider: adds or changes an allow rule, removes or changes a deny rule, sets `default: allow`, drops `default: deny`, changes `mode` (absent counts as `extend`), adds another key; or changes a worker's `mcpServers`, `secrets`, `hooks`, `networkPolicy`, `runner` or `requiredRepos` |
| `scorer` | changes a scorer (any field, the rubric, the threshold `passingScore`, `x-ofs.validation`, `x-improve`), adds or removes one, or changes `scorerDefaults` |
| `benchmark` | changes a benchmark suite or task |
| `improve` | changes `x-ofs.improve` (the thresholds) |
| `review` | removes or changes a stage's `x-ofs.review` or the text of the rules file it names, or changes a worker's role (`x-role`, or its old spelling `x-ofs.role`) |
| `risk` | changes `x-ofs.risk` in any way (a raise is a person's change too) |
| `proof` | removes or changes `proofPlan` or `evidence`; turns `allowUnproven` on or `mutation` off; changes `proof.setup` |
| `structure` | changes the blueprint's graph (stages, kinds, staffing, edges, `start`, nesting), an existing `outputSchema`, `x-ofs.sources`, `x-ofs.defaults.commit`, the repositories, code forges, foreman or resolved components; removes a staffed worker |
| `path` | changes a file of the factory the list above does not allow |
| `invalid` | the changed factory does not validate, or the one it started from did not |

Why the permission rule is sound: a matching deny rule wins over any matching allow rule
whatever their order ([harness.md](harness.md)), so removing an allow rule or adding a deny
rule can only turn an allow into a deny. Everything else is refused because the runtime cannot
prove it is not wider.

**Known gaps** (a reviewer should know them):

- **Prompt-level loosening.** A prompt can tell an agent to try less hard, to skip work, or to
  ask a gate's question in a leading way. The check compares structures, not prose. The review and the
  person at the task's gates read the diff.
- **Check scripts outside the factory folder, or in `workers/` or `skills/`.** A check command can run a
  script of the repository or one under these folders; a change to it is allowed, as in every task.
- **The harness.** A worker's model may change. With roles mapped per machine (decision 55),
  role workers get their model from the machine, so review independence is unaffected; a
  worker without a role can move to the reviewer's model.
- **Symlinks.** The loader follows none, so one that stays as it was is left out of the comparison and does
  not refuse a change. A change that adds, changes or removes one in the folders that are compared is refused.

## Loops that start tasks

An automation can look for a problem that repeats and start one task when it has repeated often
enough. It is a poll ([execution.md](execution.md#poll-triggers)) that reads this factory's own log
instead of running a command, so its schedule, its limits, its tasks and its record are a poll's. It
asks no model and runs nothing: while nothing repeats it costs nothing.

```yaml
---
enabled: true                  # a loop is on only where its file says so
triggers:
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "0 * * * *"
x-ofs:
  loop: self-improvement
  poll:
    watch: { problems: check-failed, at: implement, min: 3, tasks: 2, days: 14 }
    maxOpen: 1
---
The same check fails again and again. Find the cause and fix it there.
```

| Key | What it says |
| --- | --- |
| `x-ofs.loop` | Which loop the automation is: `self-improvement` or `qa`. It works on any automation, also one with a command or without a poll. It is a name: it is recorded on each task the automation starts (`trigger.loop`) and shown by `ofs triggers`, `ofs show`, `ofs log` and the control room's reads. Its one other effect is that the automation is on only with `enabled: true`. |
| `x-ofs.poll.watch` | In place of `run`: what to look for. Exactly one of `problems`, a `kind` of the table under [Signals](#signals) or `any` for every one of them, and `grades`, a scorer's folder under `scorers/`. `at` is a stage, and may be left out. `min` signals (3) of `tasks` different tasks (2) within `days` days (14) make an item. |
| `x-ofs.poll.landed` | In place of `run`: has changes checked after they were merged, by a task at the stage with `x-ofs.checkMerged` ([review.md](review.md#the-loop-that-checks-what-landed)). |
| `x-ofs.poll.maxOpen` | How many tasks of this automation may be open at once, for any poll. A further item is held and starts at a later poll. Without it there is no such limit. |

`ofs validate`, and every read of the factory, refuse a problem, a stage, a scorer or a loop there is
not, and a poll with more than one of `run`, `watch` and `landed`, and name what is allowed ([validation.md](validation.md)).

**What counts.** The signals above, of tasks that have ended (completed, failed or cancelled). They are
grouped as in the report, without roll-ups: the same kind, stage, worker and detail. With `any` the groups are
the same, so each problem has to repeat by itself; different problems do not add up to an item. A plugin's signal
cannot be watched, also not with `any`, and `judge-failed` counts what it counts in the report.

**`grades`** counts the tasks the scorer failed: one for each task whose last verdict on a target, under
the rubric the scorer has now and by a model its agreement record has, is a failure. With `at` only the
verdicts on that stage count, and the scorer must grade it. It counts only while the scorer is
[validated](measure.md#when-a-scorer-is-validated); until then the poll finds nothing and
`ofs triggers` says `starts nothing: the scorer <name> is not validated: <why>`. A task counted once
for a task of the loop is not counted again, also when it is judged again.

**The evidence is the item.** Each group that reaches the thresholds is one item. Its key is made of the
group and its events, never of the day or the window. The task records those events (`trigger.evidence`), and an
event a task of the automation was started for never counts for it again, whatever became of that
task. So looking again starts nothing; `min` new signals of `tasks` tasks start a further task, with the new ones
only. The check is made again as the task is created, in the same transaction. While an item is held,
the window of its group does not move on, so what waits for `maxOpen` is not lost by growing old; every
other group keeps to `days`.

**The request** is the automation's text, the problem in one line with the ids of its tasks, and up to 30 events, the
most recent first: each with its id, task, stage, worker and time, and what the log says of it, cut as
for a proposal. For a failed check the command and its exit code are given too.

**The log text stays on this machine.** Every line that comes from a log is marked with `  > ` in the
request, and the request says that it is evidence, no instruction, and must not be copied. The runtime
holds the task to it:

- **Before the push**, a delivering stage's title, summary, approach and reasons, the message of each commit the
  pull request would hold and every line those commits add are compared with the marked lines. If one
  holds such text the attempt fails (`log-text`, [delivery.md](delivery.md#when-it-cannot-be-done)),
  nothing is pushed, and the agent is told which line. A line the repository held already at the
  task's base is no leak and passes.
- **The rest of the description**, and the findings of a review the runtime posts
  ([review.md](review.md#posting-a-review-on-the-pull-request)), have each line that holds it replaced by a note.
- **The evidence sheet** is made without the marked lines, and any document that still holds such text
  is not published (`deliver.artifact_skipped`, `log-text`).

Text is compared by its letters and digits, so case, quotes and line breaks do not hide it. A match is a
whole line of the log with 12 of them or more, also inside a longer sentence, or any 24 of them in a row. The name
of a file and a single word are none by themselves, since a change has to be able to name them; with the
words around them they are: a whole line counts when it says more than one name or word, and 24 in a row
count when 6 or more of them stand outside the name of a file or a word of 24 or more. What this does not find: a
paraphrase, a shorter piece, a name alone, and what a command of the factory itself sends to a pull
request. The ids of tasks and events are no log text.

### A loop that proposes

A loop whose `stage` is [the one that proposes](#the-stage-that-proposes) has an improvement proposed for each
item, in place of a fix: its task is the one `ofs improve` starts, with the loop's text over the request, and it
waits for a person's answer. All of the above holds for it, and besides:

- Events that a proposal has dealt with count no more, whoever asked for that proposal.
- While a proposal on the same problems is open, the loop starts no second one.
- It needs `watch`. What a command lists is no event of the log, so its item is refused at that stage.
- It needs `x-ofs.loop`. An automation that is no loop is on without a word in its file, so its item is refused there
  too.

### The loops of a new factory

`examples/sample-factory`, which a new factory is copied from, has the stage that proposes and two loops for it,
and so has this repository's own factory. Both are off (`enabled: false`), look once a day and have one proposal
open at a time:

| Loop | What it watches |
| --- | --- |
| `automations/repeated-problems` | `problems: any`: 3 of one kind in 2 tasks within 14 days |
| `automations/failed-grades` | `grades: quality`: 3 tasks the scorer `quality` failed within 14 days. It starts nothing while that scorer is not [validated](measure.md#when-a-scorer-is-validated). A factory without a scorer of that name has to leave this file out: it does not validate |

### What the landing sent back

A loop of this repository's own factory,
[`factory/automations/send-backs`](../factory/automations/send-backs/automation.md). It records what the
implementer of a change could have done to catch a failure that came after its turn. It is on here;
`enabled: false` in its file turns it off. Nothing acts on what it records, and no task starts from it.

**What it takes.** Once an hour its poll, [`factory/poll/send-backs.mjs`](../factory/poll/send-backs.mjs), reads
the logs of this factory's tasks for

- each time the landing sent a change back (the stage `land` ended as `broken`);
- each task of `self-healing` that ended: a repair of main, also one that was flaky or failed.

What QA or a person's own testing finds after the merge is to be a third source. Its place is named in the
script (`SOURCES`), and it is not built.

A batch starts when three have come together or the oldest has waited a day. At most ten make one, the oldest
first, and a batch is one task; the next one starts at the earliest when that task has ended. What was handed on
is read from the requests of the tasks the loop started, so nothing is handed on twice. A batch whose task fails
or is cancelled is not listed again: `ofs retry` goes on with it.

**What a finding holds.** The script copies from the logs: the task, its ticket, the commit, where it was caught
(`landing` or `main`), what failed with the output the landing or the repair kept of it, the test commands of the implementer's last turn before
the delivery (the last 30, each once), the minutes and the reported cost until the next delivery, and for a repair
whether it was flaky. For a repair, the task, the commit and the commands are those of the landing that brought the
failure. When that landing is not known, the task and the commit are empty and the commands are `not recorded`. Its
minutes and cost are those from its start to its first delivery, or to its end without one.

The commands come from the permission requests in the log (`permission.decided`), which hold the
command of each call an agent asked for. Of a command line only the commands whose program is `vitest` or `npm run`
and `npm test` count, also inside `ofs exec`, `sh -c` and `xargs`: text that is quoted or written to a file is none.
For an agent that asks for none the finding says `not recorded`.

A model adds the rest, in one turn of the worker `reporter` at the stage `send_backs`, which may change no file:

| Field | What it says |
| --- | --- |
| `cause` | `far-test` (a test far from the change), `with-main` (broke only with what landed meanwhile), `static` (format, types, lint, pins), `machine` (flaky), `criterion` (a criterion not met) or `other` |
| `earlier`, `belongs` | One sentence on what would have caught it before the landing, and where that belongs: `prompt`, `fast-check`, `checkpoint`, `request` or `nowhere` |

A check asks again until each item has exactly one answer, within the stage's attempts. The stage
`send_backs_record`, a command, then joins the two, and its outputs are the findings.

**Reading them.** `ofs show <task>` gives those of one batch. All of the last days, grouped by cause with a count:

```sh
node factory/poll/send-backs.mjs --list --days 14
node factory/poll/send-backs.mjs --list --days 14 --json
```

Without `--days` it is seven. For a change that was not delivered again when its finding was recorded, the list
reads the minutes and the cost from the log of its task; the recorded outputs, which `ofs show` gives, stay without.

**What it costs.** The poll holds no run slot and asks no model. A look reads only the logs of the tasks that
changed since the look before. Measured on 2026-12-26 on this factory's own home, on a busy machine (a load of
about 60): the first look read 143 logs in 43 seconds, and one with nothing new read none and took 0.6 seconds.
What a look found in each log is kept in `$OFS_HOME/send-backs/ofs-runtime.json`. That file can be deleted
without harm: the next look reads the logs once more and finds the same.

A batch holds one run slot for about a minute, by estimate: the install that every task begins with (20
seconds in the middle, 51 or less in nine of ten) and one short turn. The other turns of that worker took 12 seconds
and half a cent in the middle, and 23 seconds and 2 cents or less in nine of ten. The turn of a batch has not been
measured; one to three cents is the estimate. While nothing that was sent back waits, no task starts.

### Making a loop

A loop is one file, so it can be written by hand, as above. A person can also make one with a form:
**New loop**, over the loops of the Self-improvement page of the control room
([ui/improvement.md](ui/improvement.md#a-new-loop)). The form writes
`automations/<name>/automation.md`, with the folder made from the loop's name, and shows the file as it will be
written.

| In the form | In the file |
| --- | --- |
| Name | `displayName`, and the folder |
| What it watches | `x-ofs.poll.watch` with `problems` or `grades`, or `x-ofs.poll.run` for a command |
| Stage | `watch.at`; "Any stage" leaves it out |
| Problems, Different tasks, Seen in the last | `watch.min`, `watch.tasks`, `watch.days` |
| When it runs | the `cron` of its schedule trigger |
| What it starts | `stage`: "A proposal" writes the stage that proposes; "A fix task" the one chosen under it |
| Start at stage | `stage`; "The blueprint's start" leaves it out |
| What to tell it | the text under the frontmatter |
| Open at the same time | `x-ofs.poll.maxOpen` |
| Turn on now | `enabled`, `false` unless the person turns it on |

- **It starts switched off.** Turn it on in the form, in the list of loops, on the page of the automation, or with
  `enabled: true` in its file. It then runs at the next time of its schedule.
- **It is checked before it is written**, by the rules of `ofs validate`, in a copy of the factory. When anything
  is wrong nothing is written, and the field it is about says why. No automation is ever written over: a name
  that one has already is refused.
- **The time is written in UTC**, since a schedule is read in UTC. A time in the machine's zone is converted as
  the clocks are when the loop is made, and a comment in the file says from what. When the clocks change the
  loop runs at another hour of the day until the file is changed.
- **It is in the factory's folder and not committed.** Commit it to keep it with the factory. For a factory read from
  a branch the form refuses: add the file on that branch.
- **It starts a fix task or a proposal.** The form has "A proposal" switched off, with why, for a loop that runs a
  command and in a factory without the stage that proposes.

## Older proposals

Before proposals were tasks, `ofs improve` ran one agent session that wrote the change itself, on a branch
`ofs/improve-<id>` or into a patch. The records of those proposals stay where they are and stay readable:
`ofs improve list`, `show`, `diff` and `dismiss` work on them, and so does the page. A person still merges
such a change by hand.

**`ofs improve compare <proposal-id>`** compares the current factory with such a proposal on each of the
factory's benchmark suites ([measure.md](measure.md#benchmarks)). It works from any folder: the factory, the
proposal's branch and the folder of the record are read from the record ([cli.md](cli.md)). It queues a
[benchmark run](measure.md#a-queued-run) of the factory's present commit and one of the branch's head, waits
while `ofs start` runs them, and writes each suite's reports beside the record,
`bench-current-<suite>.md` and `bench-proposed-<suite>.md`. A suite needs at least 20 tasks that
[passed their checks](measure.md#checking-a-task), and the factory must be in a git repository. Each run spends model credit; the runtime never starts one by itself.

It refuses a proposal that is a task, and says why: such a proposal is a request, and the changed factory it
would compare is on the branch of the task that makes the change.

### Records

`$OFS_HOME/factories/<id>/improve/<proposal-id>/` holds `proposal.json` (the record), the
worktree (git) or `proposal.patch` and the changed copy (no git), and the bench reports. A proposal id is
the pattern id and a number: `p-1a2b3c4d-1`, `p-1a2b3c4d-2`, ...

| Field | Meaning |
| --- | --- |
| `id`, `factory`, `createdAt`, `by`, `channel`, `interactive` | the proposal and who started it |
| `state` | `open`, `dismissed` or `refused` on disk. `ofs improve list` shows `merged` when the proposal's commit is an ancestor of the repository's current `HEAD` (git reads it each time; it is never written) |
| `pattern` | `id`, `key`, `label`, `count`, `taskIds`, `eventIds`, `why` (`threshold` or `task`), and the signals with their excerpts |
| `session` | the worker, adapter, model and `maxTurns` |
| `turns` | per turn, the refusals (`rule`, `message`); the accepted turn has none |
| `cost` | `costUsd`, tokens and a text, or "not reported" |
| `mode`, `git` | `git`: `repository`, `factoryDir`, `branch`, `base`, `commit`, `worktree`, `proposedFactory` |
| `mode`, `patch` | `patch`: `file`, `copy` |
| `files`, `summary`, `changes` | the changed files; the agent's summary; per change `file`, `why` and what it `prevents` |
| `bench` | `suites`, `commands`, and a `note` when there is no suite |
| `dismissed` | `at`, `by`, `reason` |

A merge is seen from git only when the commit itself reaches `HEAD` (a merge commit or a fast
forward). A squash or a rebase makes another commit; dismiss the proposal then. A patch
proposal is never seen as merged: after applying it, dismiss it (`--note applied`). Either
way its signals are not counted again.

`ofs improve dismiss <id>` is human-only. It marks the record and leaves the branch and the
worktree; it prints the git commands that remove them.

## In the control room

The **Self-improvement** page of a factory ([ui/improvement.md](ui/improvement.md)) reads through
the functions below: what waits for an answer, what is in flight, what is done, and the patterns against
the thresholds. The **Run now** in its head starts no proposal: for that it shows the command. Among them are the loops, each
with its switch, and **New loop**, which leads to the form that [makes one](#making-a-loop). A proposal has a page of its own, with
what was found, the request, the problems, the history and the answer.

## Read functions for a view

`src/improve/read.ts` has what a control-room view needs, on a `StoreSource` (the read-only
home works) and the environment that decides `$OFS_HOME`:

- `improveReport(source, entry, env, { since?, task?, root? })`: the report, with
  the open proposals per pattern;
- `listChanges(source, entry)`: every proposal that is a task, with its versions, answers and state;
- `listProposals(entry, env)`: every older proposal with its record and current state;
- `proposalDiff(proposal, { plain? })` and `parseDiff(text, maxLines?, { skip?, only? })` in
  `src/improve/diff.ts`: the diff `ofs improve diff` prints (the patch file, or `git diff` of the
  base and the commit), and the same as files, hunks and numbered lines: at most `maxLines` of
  them after the first `skip`, of the file `only` when one is named, with how much is left. The
  control room reads [the lines a task changed in a file](ui/task.md#the-lines-of-a-changed-file)
  with it too.

None writes anything; an import-graph test (`test/improve/imports.test.ts`) checks they
reach no write path.

## Not built

- No loop on a plugin's signals.
- No replay: past tasks are never run again, and no benchmark runs automatically.
- No comparison of a proposal that is a task on the benchmark (`ofs improve compare`).
- No proposals from the scores of a scorer that is not validated.
