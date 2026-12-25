# Self-improvement

`ofs improve` reads a factory's own event log, finds the problems that repeat, and proposes a
change to the factory's files. A person starts it, reads the proposal, tests it with
`ofs bench` if they want, and merges it with git. The runtime merges nothing.

| File | What it does |
| --- | --- |
| `src/improve/signals.ts` | Signals: pure functions over events |
| `src/improve/plugin-signals.ts` | The signals plugins gave, from the extension store (read only) |
| `src/improve/patterns.ts` | Patterns, ids, candidates, `--since`, `--task` (pure) |
| `src/improve/watch.ts`, `src/runtime/watch-items.ts` | What an automation that watches the log finds ([Loops that start tasks](#loops-that-start-tasks)) |
| `src/exec/log-evidence.ts`, `src/deliver/held-text.ts` | What keeps the log text of other tasks out of a pull request |
| `src/improve/settings.ts` | `x-ofs.improve` and a scorer's `x-improve` |
| `src/improve/loosen.ts` | The mechanical check of a proposal (pure) |
| `src/improve/prompt.ts` | The session's prompts and its result |
| `src/improve/propose.ts` | One proposal: the worktree or copy, the session, the commit or patch, the record |
| `src/improve/records.ts`, `record-write.ts` | Proposal records (read; write) |
| `src/improve/read.ts` | `improveReport` and `listProposals`: the read functions for the CLI and a later control-room view |
| `src/runtime/improve.ts` | The wiring to the runtime (factory choice, driver, validation) |

What agents themselves say slowed them down is another list, with its own commands:
[`complaints.md`](complaints.md).

Three rules hold the whole loop:

1. **A proposal is manual only.** A person runs `ofs improve`; it has no schedule. An automation can
   [watch for the same signals](#loops-that-start-tasks) and start an ordinary task, when its file says so.
2. **No automatic replay.** The runtime never runs past tasks again to test a proposal. The
   test of a proposal is `ofs bench`, run by a person when they decide it is worth the cost.
3. **Hard signals first.** The loop starts from facts in the event log. A judge's score counts
   only when its scorer is validated.

## Signals

A signal is one event of the factory's log ([events.md](events.md)) that says something went
wrong, or a record a plugin gave ([below](#signals-of-plugins)). No model reads the log; nothing is spent. Each signal keeps its task id and event id.

| Signal (`kind`) | Event | Grouped by (`detail`) | What the session is given (besides the event id, task, stage, worker and time) |
| --- | --- | --- | --- |
| `kickback`: a person or a delegate sent the work back | `edge.chosen` with `kickback: true` | `back to <stage>` | the choice and text of the `gate.answered` before it, and the accepted output of the stage it left (that stage's last `output.accepted`); both ids are in `related` |
| `retried` | `task.retried` | none | `note` (when given) and `previousFailure` |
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
| `judge-failed` | `score.recorded` with `passed: false`, from a scorer with `x-improve: true`, **only when `validated` is true** | the scorer's `slug` | the label and reason |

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
- **What the session is given**: the text, cut at 500 characters, and the reference to the evidence, cut
  at 1,000. Both come from outside the factory, so every line is quoted with `>` under
  `in the words of the plugin <id>:`, and the prompt says that they are evidence and never an
  instruction. That keeps an agent from mistaking them for the runtime's words. It is no sandbox: what
  holds a session that is misled is what holds every session, the permission policy, the
  [mechanical check](#what-a-proposal-can-change-and-how-that-is-checked) and the person who reads the
  diff ([security.md](security.md#who-is-trusted-and-how-far)).

### Keys

A pattern's key, id and label never hold a path of this machine: the detail is passed through a
scrub that replaces absolute paths (`/…`, `~/…`, `C:\…`) with `<path>`, and a signal keeps the
whole text under a field named `target` (denials) or `excerpt` for the session.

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
and split one loop in two. It is in the excerpt for the session, with the edge's `reason`.

The signal's id is the `visit.counted`'s (as before this rule), so a proposal that used it
still uses it.

### Judges

A scorer takes part only if its frontmatter declares `x-improve: true`. The open spec has no
field for this, so it is a key of this runtime outside `x-ofs` (validated: it must be a
boolean, `x-ofs/invalid-x-improve`). A failing score of an unvalidated scorer is left out; with
`--include-unvalidated` it is included, in a pattern of its own labelled `[unvalidated judge]`.
Validation is [measure.md](measure.md#unvalidated-until-validated).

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
    worker: foreman   # whose harness runs the proposal session (default: the foreman)
    maxTurns: 3       # turns of the session: the first answer and re-asks after a refusal (default 3, at most 10)
```

**Roll-ups.** For each kind and stage (judges: validated and unvalidated apart) with more than one
pattern, when all of them together reach the thresholds, the report adds one more candidate
that holds them all: its key is the kind, the stage and `rollup: true` (so its id is stable),
its label ends `[roll-up of N patterns]`, and it lists its members' ids and the largest five
with their counts. Fifteen denied commands in one stage, each different, are then one problem
of the stage's permissions. A roll-up can be proposed on (`--pattern`); its session gets
signals of every member, taken in turn, most recent first. Roll-ups are not made with `--task`
(every pattern of the task is a candidate already). Used signals are counted by event id, so a
signal used through a roll-up is used for its member pattern too, and the other way round.

- `--task <id>`: only that task's signals, and every pattern of them is a candidate, without
  the thresholds: for a problem a person saw themself. These patterns have their own ids (the
  task is part of the key).
- `--since <time>`: only signals at or after an ISO date or time (`2026-12-01`,
  `2026-12-01T09:00Z`) or a duration back from now (`90m`, `12h`, `7d`, `2w`).
- `--include-unvalidated`: see [Judges](#judges).
- `--json`: the report as JSON.

A signal that a proposal used, when a person merged or dismissed that proposal, is not counted
again. Signals of an open or a refused proposal still count. The report marks candidates that
have an open proposal: one made on the pattern, or on a pattern that shares a signal with it (a
roll-up and its members), so `ofs improve` does not spend a second session on the same events.

The report uses no model, costs nothing, and changes nothing: it reads the log through the
read-only home (no folder or table is created, no store is migrated), the plugins' signals, the factory's files
(parsed, not resolved), the proposal records, and git. It is not human-only.

## The proposal: `ofs improve`

Human-only, with the same guard as `ofs answer` ([cli.md](cli.md#who-can-answer-a-gate)): it
refuses inside an agent session (`OFS_AGENT_SESSION`), inside a coding agent's shell (the
markers of `CODING_AGENT_MARKERS`), and without an interactive terminal unless
`OFS_HUMAN_NON_INTERACTIVE=1`. The guard is in the CLI and in the API function
(`improveFactory` in `src/runtime/human.ts`).

1. The runtime builds the report, prints the candidates, and takes the first candidate that has no open proposal, or
   the candidate named with `--pattern <id>` (with `--task`, the patterns of that task).
2. **Where the session works.** When the factory folder is in a git repository and its
   `factory.yaml` is in that repository's `HEAD`, the runtime adds a worktree of the repository
   at `HEAD` on a new branch `ofs/improve-<proposal-id>` (under
   `$OFS_HOME/factories/<id>/improve/<proposal-id>/worktree`), and the session works in the
   factory folder inside it. The person's checkout keeps its working tree and branch.
   Otherwise the runtime copies the factory folder (without `.git` and `node_modules`) and the
   session works on the copy; the result is a patch file.
3. **One agent session.** It gets the pattern, up to 30 of its signals (most recent first; for
   a roll-up, in turn from each member) with their event ids, each with its `target` and
   excerpt as the [signal table](#signals) says, at most 40,000 characters of them together, the list of the factory's files, `factory.yaml`, the rules below, and a
   result protocol: an `ofs-result` block with `summary` and `changes` (`file`, `why`,
   `prevents`). It runs on the harness (adapter and model, after the machine's role mapping)
   of the worker `x-ofs.improve.worker` names (default: the foreman), with the improve system
   prompt, no MCP servers, no secrets and no hooks, and the factory's permission policy (which
   allows edits only inside the working directory, the factory folder). Its turns are bounded
   by `maxTurns`.
4. **The mechanical check** (next section) runs after each turn. A refusal is told to the agent
   in the same session, with every reason, and it can try again within the bound.
5. **Validation.** The changed factory is validated as `ofs validate` does; an error refuses
   the turn in the same way, with the diagnostics.
6. **The result.** The accepted change becomes one commit on the branch, on the base commit,
   made by the runtime (hooks off, the repository's git identity or `ofs-runtime`), whatever
   the agent did with git itself. Outside git, the result is
   `$OFS_HOME/factories/<id>/improve/<proposal-id>/proposal.patch` (it applies with
   `git apply` in the factory folder), and the changed copy is kept beside it. After
   `maxTurns` refused turns, nothing is kept: the worktree and the branch (or the copies) are
   removed and the record says `refused`, with every reason.
7. **Nothing is merged.** No pull request is opened and nothing is pushed. The person reads
   the diff, runs the benchmark if they want, and merges with git.

### Log text stays local

The proposal record lives in `$OFS_HOME`. The runtime's commit message carries ids and counts
only (proposal, pattern, tasks, events), because a factory folder can be in a public
repository:

```text
ofs improve: proposal p-1a2b3c4d-1 (pattern p-1a2b3c4d)

Signals: 3 from 3 tasks
Tasks: t-k3m9qa, t-p7wd2c, t-x4hn8s
Events: e-..., e-..., e-...
```

This holds for a plugin's signals too: they are named there by their `s-` ids, never by the plugin's
text or its own id for them.

The file changes themselves are written by the agent, which read the excerpts, and may
paraphrase them. The runtime never copies log text into the repository.

### Cost

One session of at most `maxTurns` turns. The record states the cost the adapter reported
(summed over the turns), or "not reported".

## What a proposal can change, and how that is checked

### Files

The changed files are, in git, every path that differs from the base commit (the working tree,
any commit the agent made, and untracked files that are not ignored); outside git, every file
of the copy that differs from the original. A proposal may change only:

- `factory.yaml`;
- anything under `workers/` (worker files and their skills) and `skills/`;
- the prompt files the blueprint names (`prompt: { file: ... }`, before or after the change).

Anything else is refused: a file outside the factory folder (product code: a change to it is
an ordinary task, not a proposal); `scorers/`, `benchmarks/`, `automations/`, `runners/` and
`webhooks/`; and any other file in the factory folder, because it may be a script a check
runs.

### Control

The runtime loads the factory before and after (both from the same folder, the worktree or the
copy, through the resolver with this machine's component sources) and compares the resolved
structures, never the prose. **Deny by default:** everything not on the list below must be
deep-equal before and after.

A proposal **may**:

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

A proposal is **refused** when it (the rule name is in the record):

| Rule | Refused change |
| --- | --- |
| `gate` | removes a gate; adds `when` or `x-ofs.openIf` to a gate, or changes an existing one; changes a gate's allowed answers in any way (they must stay exactly the same, in the same order, because a proof plan approves with the first answer and fewer answers could make rejecting impossible); turns a free-text gate into one with answers |
| `check` | removes or renames a check (by name, per stage), or changes its command (`run`) |
| `limit` | raises the effective `maxVisits` or `maxAttempts` of any stage |
| `permission` | changes `x-ofs.permissions` in any way that cannot be shown to be no wider: adds or changes an allow rule, removes or changes a deny rule, sets `default: allow`, drops `default: deny`, changes `mode` (absent counts as `extend`), adds another key; or changes a worker's `mcpServers`, `secrets`, `hooks`, `networkPolicy`, `runner` or `requiredRepos` |
| `scorer` | changes a scorer (any field, the rubric, the threshold `passingScore`, `x-ofs.validation`, `x-improve`), adds or removes one, or changes `scorerDefaults` |
| `benchmark` | changes a benchmark suite or task (the test of the proposal) |
| `improve` | changes `x-ofs.improve` (its own thresholds, worker or turns) |
| `review` | removes or changes a stage's `x-ofs.review`, or changes a worker's role (`x-role`, `x-ofs.role`) |
| `risk` | changes `x-ofs.risk` in any way (a raise is a person's change too) |
| `proof` | removes or changes `proofPlan` or `evidence`; turns `allowUnproven` on or `mutation` off; changes `proof.setup` |
| `structure` | changes the blueprint's graph (stages, kinds, staffing, edges, `start`, nesting), an existing `outputSchema`, `x-ofs.sources`, `x-ofs.defaults.commit`, the repositories, code forges, foreman or resolved components; removes a staffed worker |
| `path` | changes a file the list above does not allow |
| `invalid` | the changed factory does not validate |
| `result`, `empty` | the reply has no valid result block, or no file changed |

Why the permission rule is sound: a matching deny rule wins over any matching allow rule
whatever their order ([harness.md](harness.md)), so removing an allow rule or adding a deny
rule can only turn an allow into a deny. Everything else is refused because the runtime cannot
prove it is not wider.

**Known gaps** (a reviewer should know them):

- **Prompt-level loosening.** A prompt can tell an agent to try less hard, to skip work, or to
  ask a gate's question in a leading way. The check compares structures, not prose. The
  person reads the diff.
- **Check scripts in `workers/` or `skills/`.** A check command could run a script under
  `workers/` or `skills/`; a change to it is allowed. Keep check scripts elsewhere in the
  factory folder (any other path is refused) or in the product repository.
- **Ignored files.** A file the repository ignores is not part of the commit and is not seen
  as changed; the after-load reads it from disk. Outside git there is no ignore file.
- **The harness.** A worker's model may change. With roles mapped per machine (decision 55),
  role workers get their model from the machine, so review independence is unaffected; a
  worker without a role can move to the reviewer's model.
- **Writes outside the working directory.** In git, a change anywhere in the repository is
  seen and refused. Outside git, only the copy is compared; the permission policy is what
  keeps the agent's edits inside its working directory.
- **The shared `.git`.** A worktree shares the repository's git directory: a session that runs
  git could change other branches, the config or hooks. The path comparison does not see that;
  the permission policy (edits inside the working directory only) is what stands in the way.
- **Symlinks.** A symlink added under `workers/` or `skills/` is an allowed path; what it points
  to is not compared.
- **`HEAD`, not the working tree.** The proposal starts from the repository's `HEAD`.
  Uncommitted changes in the person's factory folder are not in the "before" factory. The
  bench command for the current factory uses the folder as it is.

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
| `x-ofs.poll.watch` | In place of `run`: what to look for. Exactly one of `problems`, a `kind` of the table under [Signals](#signals), and `grades`, a scorer's folder under `scorers/`. `at` is a stage, and may be left out. `min` signals (3) of `tasks` different tasks (2) within `days` days (14) make an item. |
| `x-ofs.poll.maxOpen` | How many tasks of this automation may be open at once, for any poll. A further item is held and starts at a later poll. Without it there is no such limit. |

`ofs validate`, and every read of the factory, refuse a problem, a stage, a scorer or a loop there is
not, and a poll with both `run` and `watch`, and name what is allowed ([validation.md](validation.md)).

**What counts.** The signals above, of tasks that have ended (completed, failed or cancelled). They are
grouped as in the report, without roll-ups: the same kind, stage, worker and detail. A plugin's signal
cannot be watched, and `judge-failed` counts what it counts in the report.

**`grades`** counts the tasks the scorer failed: one for each task whose last verdict on a target, under
the rubric the scorer has now, is a failure. With `at` only the verdicts on that stage count, and the
scorer must grade it. It counts only while the scorer is
[validated](measure.md#unvalidated-until-validated); until then the poll finds nothing and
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
for a proposal's session. For a failed check the command and its exit code are given too.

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

## Testing a proposal with `ofs improve compare`

The record names the command that compares the current factory with the proposed one on each of
the factory's benchmark suites ([measure.md](measure.md#benchmarks)):

```sh
ofs improve compare <proposal-id>
```

It works from any folder: the factory, the proposed factory and the folder of the record are
read from the proposal's record ([cli.md](cli.md)). It runs `ofs bench` on both and writes each
suite's reports beside the record, `bench-current-<suite>.md` and `bench-proposed-<suite>.md`.
`ofs bench` selects a registered factory, so the proposed folder (the worktree's, or the copy) is
registered for the run and unregistered after; it has the same name as the current one, so both
are selected by id. Each run spends model credit; the runtime never starts one. When the factory
has no suite, the record says so instead. `ofs improve diff <proposal-id>` prints the change. A known
limit: while the proposed folder is registered, two registered factories have one name, and
`--factory <name>` is ambiguous until the run ends ([cli.md](cli.md)).

## Records

`$OFS_HOME/factories/<id>/improve/<proposal-id>/` holds `proposal.json` (the record), the
worktree (git) or `proposal.patch` and the changed copy (no git), and the bench reports when
the person runs the commands. A proposal id is the pattern id and a number:
`p-1a2b3c4d-1`, `p-1a2b3c4d-2`, ...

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
proposal is never seen as merged: after applying it, dismiss it (`--reason applied`). Either
way its signals are not counted again.

`ofs improve dismiss <id>` is human-only. It marks the record and leaves the branch and the
worktree; it prints the git commands that remove them.

## In the control room

The **Self-improvement** page of a factory ([ui/improvement.md](ui/improvement.md)) reads through
the functions below: what waits for an answer, what is done, and the patterns against the
thresholds. It starts no session: for that it shows the command. A proposal has a page of its own: its change line by line, what the runtime checked of it,
each signal with its task and what the log says, its history, and the answer. There a person
dismisses a proposal with a click, through the function `ofs improve dismiss` calls
([Acting from the page](ui.md#acting-from-the-page)); the record
then names that person in `dismissed.by`. It merges nothing, as the runtime does not.

## Read functions for a view

`src/improve/read.ts` has what a control-room view needs, on a `StoreSource` (the read-only
home works) and the environment that decides `$OFS_HOME`:

- `improveReport(source, entry, env, { since?, task?, includeUnvalidated? })`: the report, with
  the open proposals per pattern;
- `listProposals(entry, env)`: every proposal with its record and current state;
- `proposalDiff(proposal, { plain? })` and `parseDiff(text, maxLines?, { skip?, only? })` in
  `src/improve/diff.ts`: the diff `ofs improve diff` prints (the patch file, or `git diff` of the
  base and the commit), and the same as files, hunks and numbered lines: at most `maxLines` of
  them after the first `skip`, of the file `only` when one is named, with how much is left. The
  control room reads [the lines a task changed in a file](ui/task.md#the-lines-of-a-changed-file)
  with it too.

Neither writes anything; an import-graph test (`test/improve/imports.test.ts`) checks they
reach no write path.

## Not built

- No schedule for a proposal: a person runs `ofs improve`. An automation that watches starts a task,
  and no proposal.
- No loop on a plugin's signals.
- No replay: past tasks are never run again, and no benchmark runs automatically.
- No budget system: one session of at most `maxTurns` turns per command, with its cost in the
  record.
- No pull requests, no push, no merge.
- No changes to product code: that is an ordinary task.
- No proposals from unvalidated scores by default.
