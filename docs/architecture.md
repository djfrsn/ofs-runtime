# Architecture

`ofs-runtime` reads a factory written in the [Open Factory Spec](https://github.com/warpdotdev/open-factory-spec)
(v0.2.0, pinned to commit `b1eb020`), and runs its blueprint. Agents do the work
inside a stage. The runtime, which is ordinary code, decides what happens between
stages.

The [runtime verification plan](design/runtime-verification.md) proposes how to check
the execution protocol against a bounded model and replay its traces in tests.

## Layers

| Layer | Folder | Input | Output |
| --- | --- | --- | --- |
| Load | `src/load` | a factory directory | `LoadedFactory` + diagnostics |
| Resolve | `src/resolve` | `LoadedFactory` + component sources | `EffectiveFactory` + diagnostics |
| Execute | `src/exec` | `EffectiveFactory`, a state store, an `AgentDriver` | task runs, gates, traces |
| Harness | `src/harness` | adapter config | an `AgentDriver` over ACP |
| Interfaces | `src/registry`, `src/runtime`, `src/cli`, `src/mcp` | the user, the user's agent | the machine config and registry, the assembled runtime, commands (docs/cli.md), MCP tools |
| Measure | `src/measure` | scorers, benchmark suites | scores, comparison reports |
| Autonomy | `src/autonomy` | a gate's policy, the task's log and diff, a scorer | what the policy would have done at the gate, recorded, and its record against people's answers (docs/autonomy.md) |
| Documents | `src/documents` | files a person or a stage attached | `document.attached` events, the prompt section, the text of an HTML page (docs/execution.md) |
| Queue | `src/queue` | the user, the user's agent, plans kept as files | planned tasks in lanes, the Backlog and drafts, in the factory's store, and whose turn the next free slot is: the runner starts that task (docs/queue.md) |
| Deliver | `src/deliver` | a stage's commit, the task's log, `git` and `gh` | the task's branch on the remote, a pull request whose description is built from the log, and the documents of the task published on it (docs/delivery.md) |
| Identity | `src/identity` | the machine config's `identities`, the repository a step acts on | the token of the identity a step names, as the environment of that step's one `gh` process (docs/delivery.md) |
| Plugins | `src/plugins` | the plugins a person installed and enabled on this machine | a process per start, what the plugin registered, a report; the published events delivered to it from the runner, and the records it answers with in the extension store (docs/plugins.md). `src/plugins/sdk` is what a plugin imports |
| Telemetry | `src/telemetry` | the runtime's operations as they run, the memory of its processes, a task's log | the records of what each operation took and each process held, the trace of one task, and when memory jumped (docs/telemetry.md) |
| Published events | `src/published` | a factory's event log, read-only | the versioned events a plugin may see (docs/published-events.md) |

The shared types are in [`src/model/types.ts`](../src/model/types.ts).

The `ofs` command is split once more inside its folder: `src/cli/commands` declares each command
(its name, arguments, options and help text) and `src/cli/actions` holds the work, which the
command loads when it runs, so a run pays only for what it uses (decision 364,
[`quality.md`](quality.md#how-long-a-command-takes-to-start)). The entry `bin` points at is a
bundle of the declarations alone (372).

## Runtime home

Everything the runtime writes on a machine is under one directory: `$OFS_HOME`,
default `~/.ofs`. Factory files never hold machine paths.

```text
$OFS_HOME/
  config.yaml                         # machine config: registered factories, checkouts, adapters, sources, limits (docs/config.md)
  runtime.db                          # machine-wide run slots, the `ofs start` lock and heartbeat with the tasks it holds back and why, the request of `ofs stop`, the agents at a usage limit
  telemetry.db                        # what the runtime's own operations took and what memory it held, 14 days of it (docs/telemetry.md)
  cli/<hash>/                         # the `ofs` that commands the runtime runs find first on their PATH (docs/config.md)
  cache/components/                   # fetched shared components (git sources)
  factories/<factory-id>/state.db     # one state store per factory
  factories/<factory-id>/workspaces/  # one workspace (git worktree or plain folder) per task
  factories/<factory-id>/evidence/    # evidence sheets written by `ofs evidence` (docs/proof.md)
  factories/<factory-id>/proof/       # temporary clean checkouts while the runtime proves a plan
  factories/<factory-id>/improve/     # older `ofs improve` proposals: a record, a worktree or a patch, bench reports (docs/improve.md)
  plugins/                            # installed and linked plugins, and what each is enabled for (docs/plugins.md)
  setting-changes.jsonl               # the settings and the automations changed from the control room (docs/ui/settings.md)
```

`<factory-id>` is a slug of the factory name plus a short hash of the factory's
absolute path. Tests set `OFS_HOME` to a temporary directory.

## Extension fields

The spec lets tools add fields with an `x-` prefix. This runtime reads only the
`x-ofs` key. Its shape is validated by `schemas/x-ofs.schema.json`.

| Where | Field | Meaning |
| --- | --- | --- |
| stage | `x-ofs.checks` | List of `{ name, run, timeoutSeconds? }`. The runtime runs each command in the task workspace after the stage's turn. A non-zero exit sends the output back to the stage; the stage does not advance. |
| stage | `x-ofs.run` | `{ shell, command, cwd?, timeoutSeconds?, exitCodes?, env?, retry? }`: the stage's work is this command, run by the runtime instead of an agent turn. Its outputs are the JSON object it writes to `OFS_OUTPUTS_FILE`. `exitCodes` maps a code (or `default`) to `success`, `fail` or `retry`, and `retry` (`{ intervalSeconds, maxRuns?, timeoutSeconds?, unchangedSeconds?, backoff? }`) runs the command again later, which is how a wait is written. Not combinable with `checks`, `review`, `evidence`, `turn` or nested stages. See [`execution.md`](execution.md). |
| stage | `x-ofs.deliver` | `true` or `{ base?, draft?, review?, as? }`: when this leaf stage's checks pass and the runtime has made its commit, the runtime pushes the task's branch and opens the pull request, or updates the one that is open. The stage's turn supplies only the words of the description (the title, the summary, the approach and the key functions) and may not change files. `as` is the name of the GitHub identity the delivery's `gh` commands act as; the machine config says where that name's token comes from, and `git push` is not changed by it. Not combinable with `run`, `review`, `outputSchema` or nested stages. See [`delivery.md`](delivery.md). |
| stage | `x-ofs.documents` | List of `{ path, name? }`: files of the folder the stage works in that the runtime attaches to the task as documents when the stage completes, with its commit. They are shown on the task page and given to later stages as text. On a stage an agent works or on a command stage (`run`); not combinable with nested stages. See [`execution.md`](execution.md#documents-of-a-task). |
| blueprint | `x-ofs.finally` | An ordered list of `{ name, shell, command, cwd?, timeoutSeconds?, env? }`: steps the runtime runs once each time the task reaches an end, however it ends. A step that fails is logged and changes nothing about the task. See [`execution.md`](execution.md). |
| blueprint | `x-ofs.checkpoints` | An ordered list of `{ name, stage }`: the places `ofs answer --to` may let a task run to. The task stops when that stage ended and its own gates are answered. See [`execution.md`](execution.md#running-to-a-checkpoint). |
| stage | `x-ofs.maxAttempts` | How many times the stage is asked again in one visit after a failed check or an invalid output (default 3). After that the task fails. |
| stage | `x-ofs.maxVisits` | How many times a task may enter the stage (default 5). The counter is in the state store. Exceeding it fails the task, unless the stage carries `x-ofs.atVisitLimit`. A round only the moved target branch caused does not count. See [`execution.md`](execution.md#visits). |
| stage | `x-ofs.maxTargetRounds` | How many rounds may start at the stage in one task only because the target branch moved and conflicts with the work (default 3). Past it a stage with `x-ofs.atVisitLimit` asks a person, and in any other the entry counts toward `x-ofs.maxVisits`. See [`execution.md`](execution.md#visits). |
| stage | `x-ofs.atVisitLimit` | `{ accept: <stage or end> }`: an edge or a delivery's return that would enter the stage past `maxVisits` opens the runtime's own `visit-limit` gate instead of failing the task — `accept` (go on along `accept`; not offered when a delivery sent the work back or `x-ofs.maxTargetRounds` is reached), `again` (one more round: the stage is entered once more, and each other stage of its loop may be entered once past its own limit until the task is back at the stage or leaves the loop) or `stop`. See [`execution.md`](execution.md#the-gate-at-a-visit-limit). |
| stage | `x-ofs.outputSchema` | JSON Schema for the stage's structured outputs. Invalid outputs are rejected and the stage is asked again. |
| stage | `x-ofs.session` | `worker` (default): one conversation per task and worker. `fresh`: a new conversation for each visit. |
| stage | `x-ofs.readOnly` | `true`: the stage's turn may not change files, as a review stage's may not — it writes the stage's outputs and the stage that follows makes the change. Not combinable with `run` or nested stages; no effect beside `review` or `deliver`. See [`execution.md`](execution.md#turns-that-may-not-change-files). |
| stage | `x-ofs.decisions` | `true`: the stage's outputs carry the list `decisions`, what the request did not settle, each with what was unclear, what was chosen and the alternative. The runtime checks the list, gives each entry an id (`D1`, ...) and shows the open ones to the reviewer and at gates. Not combinable with `run`, `review`, `deliver` or nested stages. See [`execution.md`](execution.md#recorded-decisions). |
| stage | `x-ofs.review` | `true` or `{ author?, maxDiffBytes?, rules? }`: the stage is a review. Risk tier, the most independent reviewer, a fresh session, a prompt of criteria, diff and evidence only, an answer per acceptance criterion, and a verdict the runtime derives. See [`review.md`](review.md). |
| stage | `x-ofs.proofPlan` | `{ gate, approve? }`: the stage returns an `x-proof` plan (how each acceptance criterion will be proven); a person approves it at `gate`. See [`proof.md`](proof.md). |
| stage | `x-ofs.evidence` | `collect`: after the stage's checks and the runtime's commit, the runtime proves the approved plan in clean checkouts and records the evidence. Refuses to start without an approved plan. |
| stage | `x-ofs.ui` | `{ icon?, tint? }`: the icon and the tint of the stage in the control room's Blueprint, each by name. It changes nothing a task does. See [Stage icons and tints](#stage-icons-and-tints). |
| stage | `x-ofs.group` | A name: the group the stage is drawn in, in the control room's Blueprint. It changes nothing a task does. See [Groups of stages](#groups-of-stages). |
| gate | `x-ofs.answers` | Allowed answers. `ofs answer` rejects anything else. |
| gate | `x-ofs.openIf` | `{ run }`. A mechanical condition instead of `when`: the gate opens if the command exits 0. Or `requested`: it opens only when the stage's agent asks for it in the middle of its work. |
| gate | `x-ofs.cancel` | The answers, among `x-ofs.answers` and not in `x-ofs.rework`, that cancel the task. See [`execution.md`](execution.md#gates). |
| gate | `x-ofs.rework` | The answers, among `x-ofs.answers`, that send the task back to work wherever their edge leads: such an answer may carry new criteria and its edge is a kickback even into a stage that comes after the gate's own. Left out, back is a stage the task entered no later than the gate's own. See [`execution.md`](execution.md#gates). |
| gate | `x-ofs.answeredBy` | `person`: only a person may answer this gate, never a delegate the machine config declares. Left out, anyone the machine allows may. See [`cli.md`](cli.md#who-can-answer-a-gate). |
| gate | `x-ofs.preApprovable` | The answer, among `x-ofs.answers`, that an approval given earlier with `ofs answer --to` gives here while the task runs to its target. Left out, the gate always stops the task. See [`execution.md`](execution.md#running-to-a-checkpoint). |
| gate | `x-ofs.autonomy` | `{ require?, never?, judge, votes? }`: the policy that says which changes need no person here. It is recorded and changes nothing. See [`autonomy.md`](autonomy.md). |
| gate | `x-ofs.ui` | `{ icon?, tint? }`: the icon and the tint of the gate in the control room's Blueprint, as for a stage. |
| edge | `x-ofs.when` | `{ output, of?, equals \| in }` or `{ gate, of?, equals \| in }`: a condition on a stage's output or on a gate's answer that the runtime follows with no model call, beside the `when` sentence other tools read. `workUnchanged: true` beside an `output` (without `of`) asks as well that the task's branch is at the commit it was at when the stage was last left with that value. See [`execution.md`](execution.md). |
| edge | `x-ofs.targetMoved` | `true`: the task goes back along this edge only because its target branch moved and conflicts with the work, so the round does not count toward `x-ofs.maxVisits`. See [`execution.md`](execution.md#visits). |
| factory | `x-ofs.sources` | Component sources for `extends` (git sources and paths relative to the factory root). |
| factory | `x-ofs.permissions` | The permission policy for agent tool calls: `{ default?, mode?: extend \| replace, rules? }`, each rule with an `action` (allow or deny) and its matchers. |
| factory | `x-ofs.risk` | `{ default?, rules?, testFiles? }`: the mechanical risk tier of a review from the task's diff (rules on `paths`, `minDiffLines`, `testFilesChanged`). See [`review.md`](review.md). |
| worker | `x-role` | The worker's role. The machine config's `roles` maps it to an adapter and a model. See [`review.md`](review.md). |
| worker | `x-ofs.ui` | `{ icon? }`: the icon of the worker in the control room, by name or as a picture in the worker's folder. It changes nothing a task does. See [Worker icons](#worker-icons). |
| factory | `x-ofs.improve` | `{ minSignals?, minTasks? }`: when a pattern of signals is a candidate for `ofs improve` (defaults 3 and 2). `worker` and `maxTurns` are read and do nothing. See [`improve.md`](improve.md). |
| factory | `x-ofs.agentTests` | `{ queue?, prompt? }`: what agents are told about running tests and builds of their own. `queue: true` (default `false`) tells them to use the machine's work pool; `prompt` replaces the default text. See [`work-pool.md`](work-pool.md#what-agents-are-told). |
| factory | `x-ofs.complaints` | `false`: the agents are not asked what slowed them down, and nothing of it is recorded (default `true`). See [`complaints.md`](complaints.md). |
| factory | `x-ofs.keepResultsDays` | How many days what came back in a turn is kept, 1 to 3650 (default 14). See [`events.md`](events.md#what-came-back-in-a-turn). |
| factory | `x-ofs.telemetry` | `{ keepDays? }`: how many days what the runtime's own operations took is kept, 1 to 3650 (default 14). See [`telemetry.md`](telemetry.md#where-it-is-kept-and-for-how-long). |
| MCP server entry | `x-ofs.transport` | `http` or `sse`: how a remote MCP server (one with a `url`) is reached. On entries of the factory, `workerDefaults` and workers. |
| factory | `x-ofs.defaults` | Defaults for `maxAttempts` and `maxVisits`; `commit`: `auto` (default, the runtime commits a leaf stage's uncommitted work in the task's git worktrees when the stage ends) or `off`. |
| factory | `x-ofs.proof` | `{ allowUnproven?, mutation?, setup? }`: carry criteria without a proof as unproven; the mutation check; a command run in each clean checkout before a proof. |
| factory | `x-ofs.request` | `{ criteria?: optional \| required, maxCriteria? }`: what a request must come with. `maxCriteria` (1 to 50, off unless set) is the most acceptance criteria a task may have in force: a request with more is refused before the task exists, and so is an answer at a gate that would leave more. `criteria: required` refuses a task without acceptance criteria (`ofs run --criteria`, `start_task`'s `criteria`) before it exists; `optional` is the default. See [`cli.md`](cli.md#ofs-run-request---factory-f---stage-s---risk-lowmediumhigh---effort-l---criteria-file---name-n---ticket-k---onto-t---branch-b---lands-in-b---caused-by-t---attach-file---detach---json). |
| factory | `x-ofs.tracker` | `{ name, url }`: the factory's issue tracker and the https address of a key, with `{key}` where the key goes. A task's ticket (`ofs run --ticket`) becomes one line of the pull request's description. See [`delivery.md`](delivery.md). |
| factory | `x-ofs.taskTag` | The tag of the line that names a task, `<tag>: <task id>`: letters, digits and hyphens, default `ofs-task`. The runtime ends a pull request's description with the line, and the runner finds a failed task by it in its target branch. See [`delivery.md`](delivery.md#the-line-that-names-the-task). |
| scorer | `x-ofs.validation` | `{ minSamples, minAgreement }`: when human-label agreement validates the scorer (defaults 20 and 0.8). See [`measure.md`](measure.md). |
| scorer | `x-ofs.maxAttempts` | Re-asks after a judge answer that is not one of the labels. |
| scorer | `x-improve` | `true`: the scorer's failing scores, once it is validated, are signals for `ofs improve`. Warp's `selfImprovement` key maps to it and stays refused. See [`improve.md`](improve.md#judges). |
| benchmark task | `x-ofs.checks` | Commands run in the trial workspace after the run; their exit codes decide the outcome. |
| benchmark task | `x-ofs.gateAnswers` | Scripted gate answers by gate name (or `<stage>/<gate>`); an unscripted gate ends the trial as `needs_human`. |
| benchmark task | `x-ofs.origin`, `x-ofs.otherTests` | The work the task was made from (`change`, `task?`, `author?`), and the checks that are the repository's other tests and not the exam. See [`measure.md`](measure.md#checking-a-task). |

### Stage icons and tints

The Open Factory Spec lets a tool add `x-` fields to a stage and to a gate, as to the factory
itself, so the choice is written where the stage is, under this runtime's `x-ofs` key:

```yaml
stages:
  plan:
    x-ofs:
      ui: { icon: map, tint: teal }
    gates:
      plan_approval:
        x-ofs:
          ui: { icon: check }
```

Both keys are optional, and each stands by itself. A stage that names no icon has the one the
control room gives it: by its kind and its name (triage, review, spec or plan or design, implement
or build or fix, security), else the cube; a gate has the hand. A stage that names no tint has the
one that goes with that icon. On a stage that holds nested stages the choice is drawn in the lists
and in the head of its panel; its card in the drawing has no icon.

The names are one list, `src/app/stage-looks.ts`, which `ofs validate`, the control room's server
and its page share. A name that is not in it is a **warning** (`x-ofs/unknown-icon`,
`x-ofs/unknown-tint`) that names the stage, the value and the list: the stage is then drawn as if
the key were not there, and tasks run as before. Any other key under `x-ofs.ui`, or a value that is
not a name, is an error of the schema, as everywhere under `x-ofs`.

| Icon | What it shows |
| --- | --- |
| `cube` | A cube: the icon of a stage with no other |
| `sun` | A sun with rays: triage |
| `flower` | Four petals: a specification or a plan |
| `atom` | Two crossed orbits: implementing |
| `shield` | A shield with a tick: security |
| `eye` | An eye: a review |
| `hand` | A raised hand: a gate |
| `check` | A tick |
| `lock` | A padlock |
| `search` | A magnifying glass |
| `branch` | A branch of a repository |
| `factory` | A factory building |
| `robot` | The head of a robot: a worker |
| `bolt` | A lightning bolt |
| `pin` | A pushpin |
| `chart` | Bars of a chart |
| `trophy` | A cup |
| `trend` | A line that rises, with an arrow |
| `code` | Two angle brackets |
| `tray` | A tray for what comes in |
| `plug` | A plug |
| `send` | A paper plane |
| `map` | A folded map |
| `play` | A triangle that points right |

| Tint | What it is |
| --- | --- |
| `teal`, `sand`, `plum`, `slate`, `blue`, `rose` | The six tints of a tile, the same as a factory's icon has in the sidebar; each has a light and a dark form |
| `neutral` | No tint: the grey of a stage with none |

A tint only tells one stage from the next. It says nothing by itself, and the control room never
shows a state by it. `examples/sample-factory` sets both.

### Groups of stages

A stage may name the group it is drawn in, on the control room's Blueprint page:

```yaml
stages:
  implement:
    x-ofs: { group: Change }
  deliver:
    x-ofs: { group: Change }
```

The key is optional, and it changes the drawing only: which stages a task takes, and what an agent
is told, are the same with and without it. The name is any text that is not blank; names, and how
many there are, are the factory's own. Stages of one scope that follow each other on the normal path
and have the same name stand in one box, with their detours: a detour belongs to the group of the
stage it leaves, unless it has another name. A box needs two stages with the name. A stage with a
name anywhere else stays in its place and shows the name over its card, and so does one that is alone
with its name. Any other stage without the key stands outside of every box. The page never guesses a group,
and says nothing where there is none ([ui/blueprint.md](ui/blueprint.md)).
`examples/review-loop-factory` names two groups.

### Worker icons

A worker's icon is chosen in this order:

1. The one its `worker.md` names:

   ```yaml
   x-ofs:
     ui:
       icon: writer        # an icon by name, or ./icon.svg
   ```

2. The one of its role: `x-role`, then `workerRole`. A role with the name of an icon
   has that icon, and five have another: `implement` has `implementer`, `review` has `reviewer`, `spec`
   has `planner`, `qa` has `tester`, `reporter` has `writer`.
3. The robot, `worker`.

The names are one list, `src/app/worker-icons.ts`: `foreman`, `lifecycle`, `researcher`, `planner`,
`designer`, `implementer`, `reviewer`, `tester`, `debugger`, `security`, `writer`, `release`, `triage`,
`analyst`, `optimizer`, `oncall` and `worker`. They are for workers only; a stage has
[its own](#stage-icons-and-tints), and a worker has no tint.

A value with a dot or a slash is the path of a picture, from the worker's folder: an `.svg` or a `.png`
of at most 256 KB, drawn as it is. A square one on a grid of 16 stays sharp at every size. Only a
file in the worker's own folder is read: a path that leaves it is refused, and so is a symlink. A shared
worker staffed as it is has no folder in the factory, so it can have an icon by name only.

A name that is not in the list, or a picture that cannot be shown, is a **warning**
(`x-ofs/unknown-icon`) that names the worker, the value and the reason; the worker has the robot, and
tasks run as before. The picture is a file somebody wrote, so the control room sends it as an image
under a policy that runs no script ([`ui.md`](ui.md#security-model)).

## Execution model

- A **task** is one run of the blueprint for one request.
- Each **scope** has a worker that drives it. A stage with the same worker runs
  in that worker's conversation. A stage with another worker is a child run.
- By default a task has one conversation per worker (`sessionKey = task + worker`).
- After a leaf stage's turn the runtime, in this order: parses and validates the
  outputs, runs the stage's checks, evaluates the stage's gates in order, then
  picks the next edge.
- An unconditional edge is followed by code. For a conditional list, the scope's
  worker is asked to pick one, and the runtime accepts only an index in the list;
  a list whose edges carry `x-ofs.when` is followed by code too, from a stage's
  output.
- A leaf stage with `x-ofs.run` runs a command instead of a turn: no session, no
  cost, outputs from a file, and any end but a successful one fails the task —
  unless the code maps to `retry`, when the task waits (`waiting_retry`, holding
  no run slot) and the command runs again at the recorded due time.
- The blueprint's `x-ofs.finally` steps run at every end of the task, after the
  event of that end; a step that fails changes nothing about the task.
- A gate without `when` always opens. With `when`, the scope's worker decides;
  with `x-ofs.openIf`, a command decides. A stage can also ask for one of its own
  declared gates before its work is done.
- An open gate is a row in the state store. The task stops. Only `ofs answer`
  writes the answer. No agent tool can.
- Every step is committed to the state store before the next one starts, so a
  task continues after a crash from the last committed step.

## Agent turn protocol

The runtime asks each agent to end its turn with one fenced block. It parses the
last block of that kind and ignores the rest of the message.

````text
```ofs-result
{ "status": "done", "outputs": { ... } }
```
````

- Stage turn: `status` is `done`, or `needs_gate` with `gate` (a gate declared on
  the stage) and `question`. Beside the `outputs` of `done` there may be `complaints`, what slowed the
  agent down ([`complaints.md`](complaints.md)), and `try`, one line of what a person does to see that the change
  works ([`execution.md`](execution.md#marking-a-version-done)).
- Edge turn: `{ "edge": <1-based index>, "reason": "..." }`.
- Gate turn: `{ "open": true | false, "reason": "..." }`.
