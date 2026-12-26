# Machine config

Everything that is specific to one machine lives in `$OFS_HOME/config.yaml` (default
`~/.ofs/config.yaml`): which factories are registered and where, where the repositories
they drive are checked out, adapter overrides, limits. Factory files never hold machine
paths: `factory.yaml` names repositories by owner and name, and this file maps each one to
a local checkout.

`ofs register`, `ofs unregister` and `ofs checkout` write the file. You can also edit it by
hand. The runtime validates it on every read and refuses to work with an invalid file
(exit code 2, every problem listed). Writes are atomic (a temporary file renamed over the
old one). A change of `limits.parallelRuns` alone (Factory settings in the control room) or of where
one registered factory is read from (there, or `ofs register` with `--branch` or `--worktree`)
changes that setting in the text and keeps the rest of the file, comments included; a file in a form
that does not allow it, such as an alias, is refused and left as it is. Every other change writes
the file anew, without its comments.

## Full example

```yaml
# Registered factories. Written by `ofs register`; the id names the state folder
# ($OFS_HOME/factories/<id>) and is a slug of the name plus a hash of the path.
factories:
  - id: web-factory-3f9a1c2e
    name: web-factory
    path: /path/to/factories/web
  - id: docs-factory-8b07d4aa
    name: docs-factory
    path: /path/to/factories/docs
    # Read the factory from what origin/main holds instead of the files in its folder
    # (see "Where a factory is read from" below). Written by `ofs register --branch`.
    source:
      branch: origin/main

# Repository -> local checkout (a git work tree). Key: owner/name, or forge:owner/name
# when the factories on this machine declare the same owner/name on several forges.
# Written by `ofs checkout` and `ofs register --checkout`.
checkouts:
  example-org/web: /path/to/src/web
  github:example-org/docs: /path/to/src/docs
  gitlab:example-org/docs: /path/to/src/docs-mirror

# Adapter overrides and additions, merged into the built-in presets (docs/harness.md).
adapters:
  claude-code:
    stripEnv: false          # keep ANTHROPIC_API_KEY: this machine bills an API key
  codex:
    # The preset declares `permissionRequests: false` (Codex asks the runtime nothing in the
    # mode the preset runs it in), so `ofs validate` and `ofs doctor` warn with
    # `harness/permissions-not-enforced` for every worker that can run on it, a role's review
    # candidates included. A machine that has configured Codex to ask says so here.
    capabilities: { permissionRequests: true }
  example-agent:             # any other agent that speaks ACP
    command: example-agent
    args: [--acp]
    capabilities: { loadSession: true, permissionRequests: true, mcp: { stdio: true } }

# The harness type that a worker's `model: <id>` shorthand selects. Optional, for a machine that
# sets no variable: it wins over every one. Left out, the runtime chooses from the environment
# ("Which agent the runtime uses", below), and `ofs register` never writes it.
defaultHarness: claude-code

# Component sources for `extends`, looked in after a factory's own `x-ofs.sources`.
sources:
  - git: example-org/factory-components
    ref: main

limits:
  parallelRuns: 2            # tasks running at the same time, of all factories together
  factories:                 # optional share per factory (by name or id)
    docs-factory: 1

# The commands the runtime runs for a factory (a stage's x-ofs.checks, a gate's x-ofs.openIf,
# a proof command, a benchmark task's checks, a command stage's x-ofs.run, a poll trigger's
# x-ofs.poll.run and x-ofs.poll.claim) get a cleaned environment: a fixed list of variables a shell and the common tools need, and the names below.
# Each entry is an exact variable name or a prefix ending in `*`; a name is passed when this
# machine's own environment has it. See "What a command sees" below.
commands:
  env:
    pass:
      - NPM_CONFIG_*
      - SSH_AUTH_SOCK

# Machine-level permission policy override, applied before each factory's x-ofs.permissions.
permissions:
  mode: extend
  rules:
    - action: deny
      commands: ['\bnpm\s+publish\b']
      reason: nothing is published from this machine

# Workers that name a `runner` run on this machine (there are no remote runners yet).
acknowledgeLocalRunners: false

# The MCP server (`ofs mcp`, docs/mcp.md): start a detached `ofs start --drain` for tasks
# queued through MCP when no runner is running.
mcp:
  autoStart: true

# A failed task whose work reached its target branch by another road: the runner marks it as
# resolved by itself (docs/cli.md, "Resolved by the runtime"). `false` leaves that to a person.
resolve:
  auto: true

# Roles (docs/review.md): the adapter and model of each worker role on this machine. A worker
# with `x-role: reviewer` runs on this mapping instead of its own model. Map every role the
# factory declares, the foreman's included (it also proposes a task's acceptance criteria in a
# factory that has them proposed, so a small model here keeps that cheap); a worker without a role keeps the factory's own
# model (`ofs validate` warns with `roles/partial`).
roles:
  foreman: { adapter: claude-code, model: sonnet }
  implementer: { adapter: claude-code, model: opus }
  reviewer:
    adapter: claude-code
    model: sonnet
    escalation: { model: claude-fable-5 }   # high-risk reviews
    # More reviewers; the most independent one is used, and equally independent ones take turns
    # (docs/review.md, "Reviewers take turns"). For any other role: who works when the
    # role's own agent may not (see `roles` below).
    candidates:
      - adapter: codex
        model: gpt-6.1-sol
  # Who checks a change after it was merged (docs/review.md, "An agent that checks after the
  # merge"), in the form of `reviewer`. Without it the reviewer's candidates do.
  # qa:
  #   adapter: codex
  #   model: gpt-6.1-sol

# Named GitHub identities (docs/delivery.md): a step the runtime runs with `gh` can act as one
# (`x-ofs.deliver.as` on a delivering stage), and this file says where that name's token comes
# from. The factory holds the name only. The reserved name `default` always means this machine's
# own `gh` sign-in, declared or not, and is what a step that names none acts as.
identities:
  me:
    source: gh              # this machine's own `gh auth login`: what has always happened
  ci:
    source: env             # the token is this variable of the runtime's own environment
    name: OFS_GH_TOKEN
  vault:
    source: command         # the program is run without a shell; its trimmed stdout is the token
    run: [print-github-token, --field, token]
  team-bot:
    source: app             # a GitHub App: the runtime makes a short-lived installation token
    appId: 0
    installationId: 0
    keyFile: /path/outside/every/repository/app.pem

# Delegates (docs/cli.md, "Who can answer a gate"): named answerers that may answer a gate for
# you with `ofs answer <gate> <choice> --as <name>`. Each rule names one factory (by id or name);
# `*` is refused. `stage` narrows the rule to one stage's gate; without `answers` the rule allows
# every answer the gate declares. A gate with `x-ofs.answeredBy: person` refuses every delegate.
# `accept` names the factories whose changed files the delegate may accept for a task
# (`ofs accept <task> --as <name>`); left out, none. `commands` gives it commands for the tasks
# of a factory: retry, cancel, resolve, say (`ofs retry <task> --as <name>`), and mark, the marks
# only a person may give (`ofs mark ... --as <name>`, `ofs done <version> --as <name>`, which needs
# reopen too when something is wrong); left out, none.
delegates:
  foreman-bot:
    gates:
      - factory: web-factory
        gate: ship
        stage: review
        answers: [approve]
      - factory: docs-factory
        gate: ship
    accept:
      - factory: web-factory
    commands:
      - factory: web-factory
        commands: [retry, say]

# Your name on the events you cause (docs/events.md, "Who caused an event"). Left out, it is the
# operating system's user name; the variable OFS_ACTOR wins over both.
actor:
  name: alex

# Token prices (see below): US dollars per million tokens, over the built-in table. An entry
# replaces the built-in entry of that model id as a whole. `aliases` maps a name one adapter
# reports (Claude Code answers `claude-haiku-4-5` with its own short name) to a model id above.
prices:
  models:
    gpt-6.1-sol: { input: 2, cachedInput: 0.1, output: 10 }
  aliases:
    claude-code:
      haiku: claude-haiku-4-5
```

## Fields

| Field | Default | Meaning |
| --- | --- | --- |
| `factories` | `[]` | Registered factories: `id`, `name`, absolute `path` of the folder holding `factory.yaml`, and `source` (optional): where the factory's files are read from. Left out, the working tree of `path`; `{ branch: <name> }`, the commit that branch of `path`'s repository names ([below](#where-a-factory-is-read-from)). A commit id, `HEAD`, a `refs/…` name and anything that is not a branch name are refused with the config's other problems. |
| `checkouts` | `{}` | Repository key (`owner/name` or `forge:owner/name`) to the absolute path of its checkout. |
| `adapters` | none | Passed to `resolveAdapters`: override any field of a preset, or add an adapter (a new one must set `command`). |
| `defaultHarness` | chosen from the environment | Harness type of the `model:` shorthand and of a role this file does not map. Wins over every variable; left out, see [Which agent the runtime uses](#which-agent-the-runtime-uses). |
| `sources` | `[]` | Component sources (`{ git, ref?, path? }`, or `{ path }` with an absolute path) for the `extends` of every factory on this machine. They are looked in, in this order, after the factory's own `x-ofs.sources`; the first that holds the component is used ([`components.md`](components.md#sources)). |
| `limits.parallelRuns` | `2` | How many tasks and trials of [benchmark runs](measure.md#a-queued-run) run at once, over all factories, also those with a [number of slots of their own](queue.md#pauses-and-slots) ([below](#what-the-limits-mean-now)). |
| `limits.factories` | `{}` | How many of those a factory may have at most, keyed by factory name or id. Ignored for a factory with its own number. |
| `limits.work.units` | one a core | The size of the machine's work pool: the work units that heavy commands of every factory share ([`work-pool.md`](work-pool.md)). A stage's check and a command stage's command take their declared `weight` of it (default 1), and so does any command run with `ofs exec`. Whether agents are told to use that is the factory's choice ([`x-ofs.agentTests`](work-pool.md#what-agents-are-told)). A whole number, at least 1. |
| `limits.work.weights` | `learn` | `learn`: once a command has run three times, it is charged the units it measured (processor time over wall time) when that is more than was declared; `all` and `0` are kept. `declared`: always what the factory or `--weight` says. Windows measures no processor time, so there it is always as declared. |
| `commands.env.pass` | `[]` | Names of this machine's own environment that a command the runtime runs for a factory (a check, a gate's `openIf`, a proof command, a benchmark task's check, a command stage's `x-ofs.run`, a poll trigger's `x-ofs.poll.run` and `x-ofs.poll.claim`) may see, besides the fixed list below. An exact variable name, or a prefix ending in `*` (`NPM_CONFIG_*`). A name is passed when this machine's environment has it; one it lacks is not an error. Anything that is not a list of such strings is refused with the config's other problems. On Windows names are compared without regard to case. |
| `permissions` | none | A policy override (`default`, `mode: extend \| replace`, `rules`), the shape of `x-ofs.permissions`. |
| `acknowledgeLocalRunners` | `false` | Without it, a worker that names a `runner` is refused (`harness/runner-local-only`). |
| `roles` | none | Role name to `{ adapter, model, reasoningLevel?, family?, escalation?, candidates? }`. A worker that declares the role (`x-role`) runs on this adapter and model. The role that writes code is `implementer`; `worker` is its older name: it is read as the same role for one version, here and in `x-role`, and `ofs validate` and `ofs doctor` warn and say what to write. A file that gives both with different values is refused with a message that names both keys (915). `escalation` (`{ model, adapter?, reasoningLevel?, family? }`) is used for high-risk reviews; `candidates` are more reviewers (each with an optional `escalation`; at high risk only entries that have one are considered, when any has), of which equally independent ones [take turns](review.md#reviewers-take-turns), and for every other role the agents that take its work, tried in their order, on a task nobody attends when the role's own agent is for attended work only, as Antigravity is on a person's sign-in ([`execution.md`](execution.md#an-agent-for-attended-work-only)); `family` overrides the derived model family. An unmapped role or an unknown adapter is an error (`roles/unmapped`, `roles/unknown-adapter`); a factory that declares roles on some of its workers only is a warning (`roles/partial`), because the others run on the factory's own adapter and model whatever is mapped here. `reasoningLevel` here is the level every task of that role runs at; one task can ask for another with `ofs run --effort` ([`cli.md`](cli.md#ofs-run-request---factory-f---stage-s---risk-lowmediumhigh---effort-l---criteria-file---name-n---ticket-k---onto-t---branch-b---lands-in-b---caused-by-t---attach-file---detach---json)). See [`review.md`](review.md). |
| `actor.name` | the operating system's user name | The person's name in the `actor` of the events they cause on this machine ([`events.md`](events.md#who-caused-an-event)). `OFS_ACTOR` in the environment of a command wins over it, unless it cannot be a name: then it is ignored with a warning. `actor.name` is one line of plain text, not empty; anything else is refused with the config's other problems. |
| `resolve.auto` | `true` | The runner (`ofs start`) marks a failed or cancelled task as resolved by itself when a commit of its target branch names it or holds the work it committed, and records [a near match](cli.md#a-near-match) for a person to answer; it reads the branch from `refs/remotes/origin/<branch>` of the checkout ([`cli.md`](cli.md#resolved-by-the-runtime)). With `false` a task is resolved only with `ofs resolve`, by a person or a delegate given that command, and nothing is fetched for it; what the runtime resolved before stays. |
| `resolve.fetchMinutes` | `5` | How many minutes apart the runner fetches the target branch of such a task from `origin`, into `refs/remotes/origin/<branch>` of the checkout. It fetches only while there is an unresolved failed or cancelled task of the last 14 days that has commits. `0` turns the fetch off: the branch is then looked at when something else moves it. A whole number, at least 0; anything else is refused with the config's other problems. |
| `mcp.autoStart` | `true` | When `start_task` (MCP) queues a task and no `ofs start` process is alive, start a detached `ofs start --drain`. With `false` the task stays queued until the user runs `ofs start`. |
| `identities` | none | Identity name (letters, digits, `-`, `_`) to one source: `{ source: gh }`, `{ source: env, name: <VARIABLE> }`, `{ source: command, run: [<program>, <arg>…] }` or `{ source: app, appId, installationId, keyFile }`. A delivering stage names one with `x-ofs.deliver.as` and the `gh` commands of that delivery act as it ([`delivery.md`](delivery.md#the-identity-a-delivery-acts-as)). An unknown key, an unknown source and a name that is not a name are refused with the config's other problems; `keyFile` must be absolute. The reserved name `default` means this machine's own `gh` sign-in and can only be declared as `{ source: gh }`. A name a factory uses and this file does not declare is an on-machine error (`identity/unmapped`), as an unmapped role is. |
| `prices` | none | Token prices per model, over the built-in ones: `models` (model id to `{ input, cachedInput, cacheWrite?, output }` in US dollars per million tokens) and `aliases` (adapter name to the names that adapter reports for a model id of `models`). An entry replaces the built-in entry of the same model id as a whole. See "Token prices and the estimated cost of a turn" below. |
| `delegates` | none | Delegate name (letters, digits, `-` and `_`) to `{ gates?: [ { factory, gate, stage?, answers? } … ], accept?: [ { factory } … ], commands?: [ { factory, commands } … ] }`, with at least one of the three. `accept` lists the factories whose changed files that delegate may accept for a task with `ofs accept <task> --as <name>`; a config without it declares no such delegate. `commands` lists, for one factory a rule, which of `retry`, `reopen`, `cancel`, `pause`, `stop`, `resume`, `resolve`, `say` and `mark` that delegate may run for its tasks with `--as <name>`; the default is none, a rule of `gates` or `accept` gives no command, and any other command name is refused ([`cli.md`](cli.md#a-delegate-that-is-given-a-command-ofs-retry--reopen--cancel--resolve--say-task---as-delegate)). `gates` lists the gates that delegate may answer for you with `ofs answer --as <name>`. `factory` names one factory by its id or its name; `*` is refused, in all three lists, so several factories need one rule each. `stage` narrows a rule to the gate of one stage; a rule without it covers that gate in every stage that declares it. `answers` limits the rule to those choices; without it the rule allows every answer the gate declares. A rule is matched by the factory, the gate name and the stage, in that order, and the first rule that covers the gate is the one recorded in `gate.answered`. Unknown keys and a name with other characters are refused with the config's other problems. See [`cli.md`](cli.md#who-can-answer-a-gate). |

## How the runtime uses it

- **Permission policy** of a factory: the runtime default, then `permissions` here, then the
  factory's `x-ofs.permissions` (each applied with `applyPolicyOverride`). An invalid override
  refuses the factory rather than dropping a rule.
- **Checkouts.** For each task, each non-deferred repository of the factory gets a git
  worktree of its checkout under `$OFS_HOME/factories/<id>/workspaces/<task>/<repo>`, on a new
  branch — `ofs/<task>`, or `ofs/<key>-<task>` when the task carries a ticket key (decision
  404) — cut from the checkout's default branch tip (`origin/HEAD`, else `HEAD`),
  from the newest commit of the branch the task names or its factory declares, fetched then
  ([`delivery.md`](delivery.md#the-branch-of-a-task)), or
  from the branch of the task this one was started on top of (`ofs run --onto`,
  [`delivery.md`](delivery.md#a-task-on-top-of-another-task)).
  The checkout's working tree and current branch are never changed. The checkout key with a
  forge is used first when the repository declares one; then `owner/name`.
- **Parallel limit.** A task holds a run slot only while a runner works on it (a task waiting
  at a gate holds none). Slots live in `$OFS_HOME/runtime.db`, shared by `ofs start` and
  foreground `ofs run`, `ofs answer`, `ofs retry` and `ofs resume`; a foreground command that
  finds no free slot says so and waits. A slot whose process died or whose heartbeat stopped
  is taken over. A task whose automation says `x-ofs.poll.urgent: true` gets the next free slot
  before the others ([execution.md](execution.md#poll-triggers)), and so does one that asks for the
  step an answered gate released, or to run the command of a stage again after it waited
  ([work-pool.md](work-pool.md#work-that-was-accepted)). How long a task waited for its slot is in
  its log (`slot.waited`, [events.md](events.md#runners)).

### What the limits mean now

A factory can have a number of slots of its own, set with [`ofs queue slots`](cli.md#the-queue) and kept with its
queue. Factories with their own number share nothing with the others.

- **`limits.parallelRuns`** is the most that runs at once on the machine, whatever numbers the factories have. What the own
  numbers leave of it is shared by the factories that have none, and is the number their lanes split.
- **`limits.factories`** is how much of it one of those may have. For a factory with its own number it is ignored.

`ofs start` says once which key of `limits.factories` is ignored, when the own numbers are more together than
`limits.parallelRuns`, and which factories have no slot left ([the rule](queue.md#pauses-and-slots)).

### When the config is read

A running `ofs start` reads this file again, so most edits need no restart:

| What | When an edit applies |
| --- | --- |
| `roles` (adapter, model, `reasoningLevel`, `escalation`, `candidates`, `family`) | At the next turn of every task, also one that is running. A reviewer is chosen when its review stage is entered, and all turns of that visit run on it, unless its agent reaches a usage limit and [another one takes over](review.md#reviewers-take-turns). |
| `factories`, `limits`, `resolve` | At the next look for work (about every half second). A lower limit stops no task that runs. |
| `limits.work` | When the process builds the factory, as `adapters` below; the runtime then keeps it in `runtime.db` for `ofs exec`, which reads no config. |
| `checkouts` | At the next run of a task. |
| `defaultHarness`, `sources` | For tasks started after the edit. They are part of how the factory's files are read, and an open task keeps [its copy](execution.md#the-factory-a-task-runs-under) until `ofs accept`. |
| `commands.env.pass` for a poll's command | At the next poll of a trigger. |
| `adapters`, `permissions`, `acknowledgeLocalRunners`, `commands.env.pass`, `identities`, `prices` | When the process builds the factory: at the next run of one of its tasks that starts while none of its tasks runs on the same [copy of its files](execution.md#the-factory-a-task-runs-under). `ofs restart` applies them for certain. |

The conversation of a task goes on when its role's model changes: the agent's session is loaded and
set to the new model, or, on another adapter, a new session is given the earlier turns
([`harness.md`](harness.md#sessions)). `turn.started` and `turn.completed` name the model of each
turn. A level a task asked for with `ofs run --effort` still wins.

**A key that was removed** ([`removed.md`](removed.md)) is accepted for one version, with any
value, and does nothing. `ofs start`, `ofs doctor` and the commands that work with tasks say so
once on standard error:
`warning: <file>: <key> does nothing now: <what holds in its place>; remove it`.

**An invalid file stops nothing that runs.** While the file cannot be parsed, breaks a rule, or
maps a role in a way this machine cannot run (a role a factory needs is missing, or its adapter is
not one the process knows), a process that read a valid config before goes on with that one. It
prints one line with the file and the error, once until the error changes. A command that starts
with an invalid file refuses it, as before.

For a role this machine cannot run, that holds only while the process keeps the factory's build,
which is while a task on the same files runs. The next build is made with the roles as the file
has them: it is refused, `ofs start` prints why and skips the tasks on those files until the file is fixed (it
looks again every minute), and its tasks wait where they are; none of them fails.

## Which agent the runtime uses

A worker that names no harness, and a role this file does not map, run on one agent: the one this
machine is set up for. A person says which by the variable that agent needs anyway, in the shell
or in the env file, and writes nothing else (decisions 772 and -2).

**To choose, list your agents in `OFS_HARNESSES`: the first is the default.** With
`OFS_HARNESSES=codex,claude-code`, Codex makes the change and Claude Code reviews it.

The choice, first match wins:

1. `defaultHarness` in this file, for a machine that sets no variable. When `OFS_HARNESSES` is
   set too, `defaultHarness` wins: its agent makes the change, and the agents of the list are
   still set up for the review.
2. The first agent of `OFS_HARNESSES` whose program is on this machine. The variable lists the
   agents you have, by name and separated by commas (`OFS_HARNESSES=claude-code,codex`), and is
   how an agent you signed in to with its own login is named, since no variable shows a login.
   The first makes the change and the next reviews it. A name that is no adapter fails
   `ofs doctor` (decision 775).
3. The first agent, in the order `claude-code`, `codex`, `opencode`, that one of its variables
   names (set and not empty). Such an agent that the list does not hold comes after the list.
4. `claude-code`, as before there was a choice: the agent a person signed in to with its own
   login needs no variable.

| Agent | Named when one of these is set | Its model variable |
| --- | --- | --- |
| `claude-code` | `CLAUDE_CODE_OAUTH_TOKEN`, `CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_VERTEX`; `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` only on a machine whose `adapters.claude-code.stripEnv` keeps them | `OFS_CLAUDE_CODE_MODEL`, optional |
| `codex` | `CODEX_API_KEY`; `OPENAI_API_KEY` only when `adapters.codex.stripEnv` keeps it | `OFS_CODEX_MODEL`, optional |
| `opencode` | `OFS_OPENCODE_MODEL` | `OFS_OPENCODE_MODEL`, **required** |
| `antigravity` | None: name it in `OFS_HARNESSES` | `OFS_ANTIGRAVITY_MODEL`, optional |

- Only the names are looked at: whether a variable is set, never what it holds. A variable the
  adapter's `stripEnv` removes before the agent starts does not count
  ([`harness.md`](harness.md#signing-in)), and neither does a switch set to `0` or `false`.
- No session is opened to choose. The choice is made by every command, and a session costs a
  process and seconds; `ofs doctor` opens the sessions and says whether the chosen agent is
  signed in. So agents you signed in to with their own logins are listed in `OFS_HARNESSES`.
- The first agent a variable names is the choice even when its program is not installed:
  `ofs doctor` then fails on that program, and the work is not moved to an agent you did not
  name. A further agent counts as set up only when its program is here (it would be given the
  review); one that is not is named as not used on `ofs doctor`'s `config` line.
- **OpenCode is for a model you serve yourself**, today: nobody is known to use it for anything
  else with this runtime. It has no default model, so `OFS_OPENCODE_MODEL` names the one to use
  (`ofs models opencode` lists what it offers), and that variable alone sets it up. Listed in
  `OFS_HARNESSES` without it, OpenCode is not used, and `ofs doctor` says so. It reviews another agent's change only when
  it is the only other agent set up.
- **Antigravity** is chosen only by name. It uses its own sign-in, which no variable shows, and a
  `GEMINI_API_KEY` in the environment does not set it up by itself
  ([`harness.md`](harness.md#antigravity)).
- A worker that names a model and no role keeps that model on the chosen agent. An agent that
  does not offer it fails the turn where the session is set up, before a prompt is sent, and
  lists the models it offers (`Agent codex rejected model sonnet. It offers: ...`); the runtime
  puts no other model in its place. Give such a worker a role (`x-role`), as the sample factory
  does.
- The choice and its source are recorded on `task.created` (`harness: { type, source, by }`,
  source `configured`, `env`, `detected` or `default`; `by` is the variable's name), and the
  runtime never writes a harness it chose into this file.
- Every process that works on a task should see the same variables: a runner started from a
  shell without them chooses differently. The env file is read by all of them. Changing the
  choice changes which agent the next turn of an open task would run on, so a factory whose
  workers name only a model is held like any changed factory ([`execution.md`](execution.md)).

### The model of a role nobody mapped

A role with no entry under `roles` runs on the chosen agent, and the role `reviewer` on another
agent when one is set up. The role `qa` gets the reviewer's entry and its candidates
([review.md](review.md#an-agent-that-checks-after-the-merge)). The model comes from one table in `src/harness/env.ts`, as of
2026-12-22: the agent's flagship for the role that makes the change (`implementer`), a
cost-efficient model for every other role. It is an opinion about the models that exist now; a
release updates it as models appear and are retired, and an entry under `roles` wins at any time.

| Agent | `implementer` | `reviewer` | every other role (foreman, reporter, judge) |
| --- | --- | --- | --- |
| `claude-code` | `opus` | `sonnet` | `sonnet` |
| `codex` | `gpt-6.3-astra` | `gpt-6.3-astra` | `gpt-6.1-terra` |
| `opencode` | `OFS_OPENCODE_MODEL` | `OFS_OPENCODE_MODEL` | `OFS_OPENCODE_MODEL` |
| `antigravity` | `gemini-4-carbon` | `gemini-4-neon` | `gemini-4-hydrogen` |

Claude Code's are its own short names, which it moves to the current model of each tier. Codex's
are ids of the built-in price table, because Codex reports no cost. Codex reviews on
`gpt-6.3-astra` and not on its cost-efficient model: it is the only Codex model this repository
has a review result for ([the dogfood record](history/dogfood-2026-12.md), "Reviewers compared": every planted bug
caught, no false alarm); `gpt-6.1-terra` has not been measured as a reviewer. Claude Code reviews
on `sonnet`, which that comparison measured too. Antigravity's are ids it offered on 2026-12-25 that
have a built-in price; none was measured here in any role. `OFS_CLAUDE_CODE_MODEL`,
`OFS_CODEX_MODEL` or `OFS_ANTIGRAVITY_MODEL`, when set, is the model of every role on that agent.

Which agent and model each role gets, by what is set up:

| Set up | `implementer` | `reviewer` | other roles |
| --- | --- | --- | --- |
| Claude Code | `claude-code` `opus` | `claude-code` `sonnet` | `claude-code` `sonnet` |
| Codex | `codex` `gpt-6.3-astra` | `codex` `gpt-6.3-astra` | `codex` `gpt-6.1-terra` |
| OpenCode | `opencode`, your model | `opencode`, your model | `opencode`, your model |
| Claude Code and Codex | `claude-code` `opus` | `codex` `gpt-6.3-astra` | `claude-code` `sonnet` |
| Claude Code and OpenCode | `claude-code` `opus` | `opencode`, your model | `claude-code` `sonnet` |
| Codex and OpenCode | `codex` `gpt-6.3-astra` | `opencode`, your model | `codex` `gpt-6.1-terra` |
| Antigravity | `antigravity` `gemini-4-carbon` | `antigravity` `gemini-4-neon` | `antigravity` `gemini-4-hydrogen` |
| Claude Code and Antigravity | `claude-code` `opus` | `antigravity` `gemini-4-neon` | `claude-code` `sonnet` |
| Claude Code, Codex and OpenCode | `claude-code` `opus` | `codex` `gpt-6.3-astra` | `claude-code` `sonnet` |

With `OFS_HARNESSES=codex,claude-code`, the two change places: `codex`
`gpt-6.3-astra` makes the change and `claude-code` `sonnet` reviews it. Where a person maps
`implementer` to an agent under `roles`, the default reviewer is another agent than that one.

### The env file

`$OFS_HOME/.env` is optional. Its lines are `NAME=value` (an `export ` before the name, one pair
of quotes around the value, `#` comment lines and blank lines are allowed; nothing is expanded).
Every `ofs` command reads it before it runs and treats each name as if it had been exported in
the shell: the agents get them with the rest of the environment, under the same `stripEnv` rule,
and a command the runtime runs for a factory gets none it would not get from the shell
([below](#what-a-command-the-runtime-runs-sees-and-why)). A name the real environment already
holds is never replaced, and `OFS_HOME` is never read from the file. The runtime does not print,
log or record a value from it. Keep the file readable by you alone (`chmod 600`): the runtime
does not change its mode.

**An API key written here.** An adapter's `stripEnv` removes the provider's API keys from the
agent's environment so that a subscription sign-in is used and not credit billed by use
([`harness.md`](harness.md#environment)). One case is left out (decision 776): a
key written in this file, with no other credential of that agent set (`CLAUDE_CODE_OAUTH_TOKEN`
for `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN`, `CODEX_API_KEY` for `OPENAI_API_KEY`), is the
credential you chose: it is kept, it sets the agent up, and `ofs doctor` says on the adapter's
line `credential: ANTHROPIC_API_KEY, an API key: metered billing, not a subscription`. With a
subscription token set too, the key is removed as before and doctor says which is used. A key
that is only in your shell is removed as before, because an agent's own login is a file the
runtime cannot see and a key left in a shell must never start billing. A `stripEnv` the machine
config sets is applied as written. The names the file holds (never a value) are passed on in
`OFS_ENV_FILE_NAMES`, which is how this rule knows a key was written here.

```sh
# ~/.ofs/.env, one of:
CLAUDE_CODE_OAUTH_TOKEN=...     # Claude Code, from `claude setup-token`
CODEX_API_KEY=...               # Codex
OFS_OPENCODE_MODEL=...          # OpenCode, with the model you serve: a name from `ofs models opencode`
OFS_HARNESSES=codex,claude-code # to choose among several, or signed in with their own logins: the first makes the change
OFS_HARNESSES=antigravity       # Antigravity alone, signed in with its own login
ANTHROPIC_API_KEY=...           # an API key as the only credential: kept for the agent, billed by use
```

## Where a factory is read from

A registered factory's definition — `factory.yaml`, its workers, prompts, scorers and every
other file of its folder — is read from one of two sources (decisions 414 to 417):

- **The working tree** (the default, no `source`): the files in the registered folder as they
  are, whatever branch is checked out and whatever is not committed. This is the way to try a
  change to a factory from your own folder.
- **A branch** (`source.branch`): the files of the factory's folder at the commit a branch of
  that folder's repository names, never the working tree. Name a local branch (`main`) or a
  remote-tracking one (`origin/main`); a commit id is refused, since the source is a name that
  moves. A name is looked up as git looks it up: a local branch of that name first, then a
  remote-tracking one. An alias is not a branch: `origin/HEAD`, or any symbolic ref, is refused
  with the name of the branch it points to. This is the way to say "our factory is what is on
  main".

Set it with `ofs register <path> --branch <name>`, and change it later with the same command:
`ofs register <path> --branch <other>` names another branch, and `ofs register <path>
--worktree` goes back to the working tree. Registering again without either keeps the source the
entry has. `ofs register` validates the factory from the source it sets, so a branch whose
factory is not valid is refused, and so is a change of the source that would rename the factory
(its id, and so its tasks, follow the name): change the source while the names agree. Registering
a factory read from a branch again, after the branch moved to a commit that names it differently,
is refused for the same reason. Changing the source of a factory registered already is for a
person, like accepting a changed factory: inside a coding agent, or without an interactive
terminal (unless `OFS_HUMAN_NON_INTERACTIVE=1`), `--branch` or `--worktree` that would change it is
refused; registering it again as it is is not. The same holds for a factory whose state store
holds tasks, also once it is no longer registered: unregistering it, and registering its folder
again (same name, so the same id and store) with another source than its newest task was
started from, are a person's commands. A first registration of a folder with no store, and one
with the source its tasks were started from, are not. A factory read from a branch may be registered by
a path your checkout does not hold (the branch holds the folder); one read from the working tree
needs the folder. When another command registers or unregisters the same folder while `ofs
register` validates it, `ofs register` writes nothing and asks to be run again, rather than undo
the other command. `ofs list` shows the source of each registered factory.

With a branch, the commit is resolved when a task is created: a remote-tracking branch is fetched
first (`git fetch <remote> +refs/heads/<branch>:refs/remotes/<remote>/<branch>`, ignoring the
remote's configured mappings, with no tags, no submodules, no `FETCH_HEAD`, no prune and no
hooks). When that fetch fails, the commit already there is used and the task's record says so,
naming the remote and git's exit code (never git's own output, which can hold an address or a
credential). The files of the factory's folder at that commit are copied out of git's objects
(no checkout, replace objects ignored) into `$OFS_HOME/factory-sources/<hash of the
path>/<commit>/`, written once and never changed; the runtime runs the factory from that copy.
The copy keeps the repository's layout, and beside the factory's folder it holds every folder of
the same repository that the factory's `x-ofs.sources` names by a relative `path` (such as
`../components`, or `..\components` on Windows, where the loader reads it so), at the same
commit, so its components resolve as they would in the working tree; a `path` outside the
repository is not copied. The copy holds plain files only: a symbolic link, a file name that is
not valid UTF-8 or not a plain relative name, or two names (of files, or of folders) that would
be one on a case-insensitive file system refuse the task, and a submodule is left out; a name is
copied as git holds it, a leading byte-order mark included. Before a copy is reused it is
verified against its commit: it must hold the same paths, and nothing else, with the same
contents by git's own object ids. A copy that does not (a file edited, even to the same length,
added or removed) is not used: it is copied again from git and the rebuild is written to
`$OFS_HOME/factory-sources/rebuilt.log`, so a resumed task runs its committed definition. A process
verifies a copy the first time it uses it and again only when the state of the copy's folder
changed (a file's size, inode, mode or times, or an entry added or removed); a task start or a
poll of `ofs start` otherwise reads the copy's two small records (`factory-path` and the list of
its files) and lists and stats its entries, and reads no file of the factory and runs no git. A
copy whose folder, `tree/` or `factory-path` is a symbolic link is not used either: it is
copied again. A copy whose commit git can no longer read cannot be verified, and refuses the task. Your checkout, index and branch
are never touched; the fetch updates only that remote-tracking branch, and your checkout may be on
a branch that does not hold the factory's folder at all, or holds a file or a symbolic link in its
place (a link is not followed: the folder is the registered path in the repository). A branch that does not exist, or a folder that is not in a git repository,
refuses the task (and `ofs register`) with a message that names `source.branch` and how to change
it; when a factory is chosen by the checkout and none matches, that message is given for each
factory whose branch could not be read.

The task runs on that commit to its end: a later commit on the branch, or a change of the
setting, affects new tasks only. A task created before this was recorded, or under the working
tree, reads the working tree. What a retry or a resume does when the definition changed is the
rule of [`execution.md`](execution.md#the-factory-a-task-runs-under). Every task records where
its factory was read from (`ofs show`, `--json`, the MCP task record and the control room's
`/api/task/<id>`).

### When the checkout is behind

A factory read from the working tree, or from a local branch, is as old as that branch: nothing
moves it. When the branch lacks commits of its own remote branch and one of them changes the factory,
these say so, with how many such commits there are and when the oldest of them was made:

- `ofs list`, on a line `behind:` of the factory (field `behind` with `--json`: `upstream`, `commits`,
  `missing`, `since`, `fetchedAt`);
- `ofs doctor`, on a line `<factory> files`, which is a warning and leaves the exit code alone;
- the Factory definition page of the control room, as a warning under its diagnostics.

```
the factory's files are old: behind origin/main since 2026-12-21 03:04 UTC by 4 commits that change
the factory, 100 with those that do not (origin/main as last fetched 2026-12-25 01:10 UTC); new tasks
run on the older files
```

- **What counts as the factory** is its folder and the folders beside it that `x-ofs.sources` names
  by a relative `path`. For a factory at the top of its repository every commit counts. Commits that
  change nothing of it alone are not spoken of.
- **Nothing is fetched** (D-missing-run-3). The remote branch is compared as it was last fetched,
  and the sentence says when that was: the last `git fetch` that found the branch as it is, or the
  last time the branch moved here, which a `git push` does too. A fetch that found nothing new leaves no
  trace here when it wrote no `FETCH_HEAD` or was made in another worktree of the repository, so the
  true time can be later. After a fresh clone git may not know it, and the sentence says so.
- **Nothing is said** where there is nothing to compare: outside git, on a detached HEAD, on a branch
  without a remote one, when git cannot read it, and for a source such as `origin/main`, which is
  fetched for every new task.

Nothing moves the checkout for you. What a task ran on is in `ofs show`.

### Which factory a new task gets

When the factory of a new task is chosen by the checkout `ofs run` (or the MCP `start_task`) is
run in, a remote-tracking source is fetched first and its `factory.yaml` is read there, so a
repository newly declared upstream chooses its factory; the task is created from the registry
entry as it was chosen, on that commit, even if the branch or the setting moves meanwhile. Other
commands that choose a factory (`ofs tasks`, `ofs show`, …) and `ofs doctor --offline` read the
branch as last fetched, without fetching; in a partial clone they fetch no missing file either
(`GIT_NO_LAZY_FETCH`), and a file the clone does not hold yet is reported; `ofs doctor
--offline` validates the factory without fetching a git component source either. `ofs improve`
reads its settings and scorers from the same source as the task it starts, and `ofs improve
--report` from the copy the control room reads. The control room fetches nothing and copies nothing: its map and its overview read the
copy of the commit the branch names as last fetched, and report a commit not copied yet (a task
created on it, or `ofs register`, copies it).

## Token prices and the estimated cost of a turn

Some adapters report what a turn cost and some only report its tokens
(`claude-code` reports a cost, `codex` and `antigravity` do not). A turn whose adapter reported
no cost is **not reported**, never zero — but when the runtime knows what that
turn's model charges, it records an **estimate** beside the tokens, in a field of
its own, so an estimate can never be read as a reported cost
([events.md](events.md#what-a-turn-cost)).

The prices are in US dollars **per million tokens**: `input` (tokens that were
neither read from nor written to the prompt cache), `cachedInput` (tokens read
from it), `cacheWrite` (tokens written to it) and `output`. `cacheWrite` may be
left out, and is then the `input` price — which is what a provider that
publishes no cache-write price charges for one.

The built-in table (`src/harness/prices.ts`) holds the models this repository's
documents and examples name, each taken from its provider's own published price
page:

| Provider | Page | Read on | Models |
| --- | --- | --- | --- |
| Anthropic | <https://platform.claude.com/docs/en/about-claude/pricing> | 2026-12-19; `claude-haiku-5-5` 2026-12-25 | `claude-fable-5`, `claude-haiku-4-5`, `claude-haiku-5-5` (a prompt of up to 100,000 tokens; a longer one costs five times as much) |
| OpenAI | <https://developers.openai.com/api/docs/pricing> | 2026-12-19 | `gpt-5.6-luna`, `gpt-6.1-sol`, `gpt-6.1-terra` |
| Google | <https://aistudio.google.com/docs/pricing> | 2026-12-25 | `gemini-4-carbon`, `gemini-4-neon`, `gemini-4-hydrogen`, `gemini-helium` |

A model whose price is not on its provider's page has **no** default:
`gpt-6.3-sol` ([benchmarks.md](benchmarks.md)) is not on the OpenAI page, and
Claude Code's short names `opus`, `sonnet` and `haiku` are not model ids on
Anthropic's page at all. Turns on them stay "not reported" until a person sets a
price or an alias here.

**How a model id is matched.** The model a turn records is looked up, in order,
as it stands; without a provider prefix (`openai/gpt-5.6-luna` →
`gpt-5.6-luna`); then each of those two without a trailing date
(`claude-haiku-4-5-20251001` → `claude-haiku-4-5`). Each of those is looked up in the
adapter's `aliases` table first and then in `models`. There is no other rule:
nothing is guessed from a prefix or a family name, so a model id the table does
not name has no price.

**What an alias does.** An alias maps a name one adapter reports to a model id in
`models` — it never carries a price of its own. It exists because an agent may
resolve a model name itself: Claude Code turns `claude-haiku-4-5` into its own
short name `haiku` and reports that back ([harness.md](harness.md)). Which
generation such a short name means depends on the account and changes over time,
so no short name has a default: map the ones your account uses.

Correcting a price does not rewrite history. Each estimate keeps the prices it
was computed from, so old turns keep the figures they were estimated at and only
later turns use the new price.

## What a command the runtime runs sees, and why

A stage's `x-ofs.checks`, a gate's `x-ofs.openIf`, a command stage's `x-ofs.run` and the steps of
the blueprint's `x-ofs.finally` ([execution.md](execution.md)) are run by the runtime itself, in
the task's workspace. Their
output goes to the event log, is stored as a blob, and is put into the agent's next prompt when
a check fails: a check that prints a credential would put it in all three. So they are **not**
given the runtime's own environment. They get two groups and nothing else:

1. **A fixed list**, in `src/exec/command-env.ts`, of what a shell and the common tools need to
   work at all. On POSIX: `PATH`, `HOME`, `USER`, `LOGNAME`, `SHELL`, `LANG`, every `LC_*`,
   `TZ`, `TMPDIR`, `TERM`. On Windows: `Path`, `PATHEXT`, `SystemRoot`, `SystemDrive`,
   `ComSpec`, `windir`, `USERPROFILE`, `USERNAME`, `HOMEDRIVE`, `HOMEPATH`, `APPDATA`,
   `LOCALAPPDATA`, `ProgramData`, `ProgramFiles`, `ProgramFiles(x86)`, `TEMP`, `TMP`,
   `NUMBER_OF_PROCESSORS`, `PROCESSOR_ARCHITECTURE`, `OS` (names compared without regard to
   case). Each group in that file says why it is there; nothing is added without a test that
   shows a command needs it.
2. **The names this machine allows**: `commands.env.pass` above.

On top of those the runtime sets `OFS_TASK_ID` and `OFS_STAGE` for the command (a command stage
also gets `OFS_TASK_BRANCH`, `OFS_OUTPUTS_FILE`, `OFS_VISIT_STARTED_AT`,
`OFS_STAGE_TIMEOUT_SECONDS`, `OFS_SCRATCH`, a `TMPDIR`, `TMP` and `TEMP` that name
[the task's scratch folder](execution.md#the-scratch-folder-of-a-task) in place of the machine's,
`GIT_OPTIONAL_LOCKS` with the runtime's own value or else `0`
([why](harness.md#the-files-of-other-tasks)),
and its own `x-ofs.run.env`, which adds names and
cannot replace those but the temporary folder and `GIT_OPTIONAL_LOCKS`, nor the marker below, decision 247; a `finally` step gets
`OFS_TASK_ID`, `OFS_TASK_BRANCH`, `OFS_TASK_STATUS` and `OFS_TASK_REASON` instead, under the same
rule, decision 279), and keeps
`OFS_AGENT_SESSION` exactly as it has it, so a command started by a runtime that itself runs
inside an agent session still cannot answer a gate. These win over both groups.

Every command, a `finally` step and a proof command included, also gets **`OFS_HOME`**, the
runtime's own home, and has a folder **first on its `PATH`** that holds an `ofs`: the CLI of
the runtime that runs the command, on the same Node. So `ofs` in a command never depends on what
is installed, and works on the runner's home and its work pool. Both win over everything,
`commands.env.pass` and a factory's own `env` too. The folder is `$OFS_HOME/cli/<hash>`, one for
each build that ran commands on this home; it is written when a command first needs it and
may be deleted while no runner runs (648, 649).

A check, a gate's `x-ofs.openIf` and a command stage also get **`OFS_TASK_BASE`**: the commit the
repository the command runs in was prepared at, from the task's log
([execution.md](execution.md#the-base-a-command-is-given)). The runtime sets it, or takes the name
away when the log holds no base, **after** this whole environment is built, and it takes away
every spelling of the name whatever its case (Windows resolves a variable without regard to
case) — so a machine that lists `OFS_TASK_BASE` in `commands.env.pass`, and a stage that names it
in `x-ofs.run.env`, reach no command under it, and a condition over what a task changed cannot be
steered by the task (decision 351). A `finally` step and a proof command are not given it.
Once a delivery synced the task's branch with its target, the base is measured from that
target ([delivery.md](delivery.md#syncing-with-the-target-branch), decision 409).

`ofs doctor` prints the names — never the values — a command would be given on this machine,
under a heading of its own, so a tool that cannot find a variable it needs is one list away
from the reason.

**The `git` and `gh` of a delivery** (`src/deliver/`, [`delivery.md`](delivery.md)) are under the
same rule (decision 293), with `GIT_TERMINAL_PROMPT=0` and `gh`'s own quiet settings on
top: a delivery runs with nobody at the terminal, and a credential of this machine reaches `gh`
only through the fixed list (`HOME`, and `USERPROFILE` and `APPDATA` on Windows, where a
`gh auth login` keeps its sign-in) or a name in `commands.env.pass` (`GH_TOKEN`). The runtime
never reads, prints or logs a token. The fetch and the merge of a target sync
(`x-ofs.deliver.sync`) run as that delivery's `git` does, with the same environment.

**A delivery that acts as a named identity** (`identities` above, `x-ofs.deliver.as`) adds
`GH_TOKEN` — and `GH_HOST` when the host is not `github.com` — to that same cleaned environment,
for the `gh` processes of that one delivery and for nothing else. Nothing else of the environment
changes, and no agent, check, `openIf`, proof command, command stage or `finally` step ever sees
it. The token is held in
this process's memory only, per identity, repository and permissions, until shortly before the
expiry the forge gave; it is never written to disk, to the state store, to an event or to a log,
and every text of a `gh` run made with it is scrubbed of it and of the App's JSON Web Token
([`delivery.md`](delivery.md#the-identity-a-delivery-acts-as)).

**The `git` of such a delivery** runs with that cleaned environment **minus** every variable the
identity could speak through: `GH_TOKEN`, `GH_HOST`, and the variable an `env` source names — even
when `commands.env.pass` lists it, because the push is git's own and may not act as the identity
(decision 330). Everything else reaches git unchanged, so the push keeps this machine's own
git credentials. A delivery that names no identity is not touched: git and `gh` get the same
cleaned environment they always did.

**The key file of an App identity** is read only to sign that JSON Web Token. It must be an
absolute path, must exist and be readable, and must be **outside** every folder a task of this
machine reaches: a registered factory's folder, the task workspaces under
`$OFS_HOME/factories/<id>/workspaces`, and every checkout `checkouts` maps. Each of those is its
own error, and no message ever names anything of the file's contents or its path.

That rule is about the **file**, not about the path as it is written: every symbolic link of the
key file, and of the folders it is held against, is resolved first, so a path that looks as if it
were elsewhere but leads into one of those folders is refused like any other (decision 329).

**Proof commands** (`src/proof/collect.ts`, [`proof.md`](proof.md)) and the **checks of a
benchmark task** (`ofs bench`, `src/measure/trial-exam.ts`) are under the same rule (decision
238). A proof command also gets its own `OFS_PROOF_*` and `OFS_EVIDENCE_DIR` variables, runs
with `OFS_AGENT_SESSION=1` and without `OFS_HUMAN_NON_INTERACTIVE`, and never gets the agents'
model credentials (`CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`,
`OPENAI_API_KEY`), even when `commands.env.pass` names one. A proof that needs a browser or
another tool of the machine needs the names that tool reads in `commands.env.pass`. A benchmark
task's check also gets `OFS_BENCH_TASK`.

Not under this rule:

- **Agent processes** ([`harness.md`](harness.md), `stripEnv`) keep theirs: the parent's
  environment minus billing keys and the markers of a nested session. An agent needs its own
  sign-in, which is exactly what a check may not see.
- **The runtime's own programs**: its `git` commands (worktrees, clean checkouts, fetching
  components), a reviewer benchmark's fixture generator, the program that opens the evidence
  sheet or the control room, and the runner the MCP server starts. Nobody writes these commands in a
  factory or a plan, and `git` may need the machine's credential helper or SSH agent.

## Everything under `$OFS_HOME`

```text
$OFS_HOME/
  config.yaml                          # this file
  .env                                 # optional: NAME=value lines read under the environment of every command (below)
  runtime.db                           # run slots, the `ofs start` lock and heartbeat with the tasks it holds back and why, the request of `ofs stop`, the agents at a usage limit
  cache/                               # fetched components (later)
  factory-sources/<hash>/<commit>/     # a factory's folder at a commit of its source branch, read once
  factory-sources/rebuilt.log          # one line for each copy that did not match its commit and was rebuilt
  factories/<id>/state.db              # one state store per factory: tasks, gates, events, sessions
  factories/<id>/blobs/                # long texts of the event log
  factories/<id>/commands/<task>/      # the outputs file of each command stage run (outside the worktrees)
  factories/<id>/workspaces/<task>/    # the task's worktrees (or a plain folder)
  plugins/                             # installed and linked plugins, and what each is enabled for (plugins.md)
  setting-changes.jsonl                # the settings and the automations changed from the control room: who, when, from what to what (ui/settings.md)
```

The runtime never signs anyone in and never stores or prints a credential value. Remote URLs
are shown as `host/owner/name`, never as written (a URL can carry a token).
