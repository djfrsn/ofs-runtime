# ofs-runtime

[![ci](https://github.com/gigabrain-os/ofs-runtime/actions/workflows/ci.yml/badge.svg)](https://github.com/gigabrain-os/ofs-runtime/actions/workflows/ci.yml)

A runtime for the [Open Factory Spec](https://github.com/warpdotdev/open-factory-spec) (OFS) v0.2.0.

An OFS *software factory* is a folder of plain files: `factory.yaml`, a few workers (prompts
with a model), and a *blueprint* of stages, transitions and human gates. `ofs-runtime` reads
that folder and runs the blueprint, stage by stage, through coding agents such as Claude Code,
Codex, OpenCode or Antigravity. The process is enforced in code, not by asking a model to follow it:

- **Stages and transitions.** The runtime decides which stage runs next. An agent only does the
  work of its stage, or picks one of the edges the blueprint offers.
- **Checks.** A stage can name commands (for example `npm test`). The runtime runs them itself;
  a stage is not done until they pass.
- **Work without a model.** A stage's work can be a command instead of an agent turn: the
  runtime runs it in the shell the factory names and takes the stage's outputs from a JSON file
  the command writes. An edge can carry a condition on those outputs, and the runtime follows it
  with no model call. Checks, those commands and the proof commands are the factory author's,
  run by the runtime; they are not under the agents' permission policy.
- **Human gates.** A task stops at a gate until a person answers it with `ofs answer`, or a
  **delegate** that person declared answers it for them (`ofs answer --as <delegate>`: the gates a
  delegate may answer are listed in the machine config, and the log says `by: "delegate"` with the
  name). There is
  no agent tool that answers a gate. An edge can carry a condition on that answer
  (`x-ofs.when: { gate, equals }`), so the answer decides where the work goes next in code, with
  no model call.
- **Permissions.** Agents ask the runtime before running a command or editing a file. One policy
  applies to every agent; `git push`, `gh pr merge`, `sudo`, the `ofs` commands that no agent of
  a task may run and anything that names the state folder outside the task's workspace are denied by default.
- **Isolation.** Each task works in its own git worktree on a branch `ofs/<task>` — or
  `ofs/<key>-<task>` when the task carries a ticket key (`ofs run --ticket`). The files and
  the branch you have checked out are not changed; your repository's `.git` gains the task branch
  and a worktree entry.
- **A complete log.** Every decision, turn, check, gate answer and commit is an event in an
  append-only log (`ofs log <task>`). A task whose process crashes resumes from its last committed step.
- **Documents of a task.** A spec, a design or a mock-up belongs to the task, not to a pull
  request: attach one when you start it (`ofs run --attach design.html`) or let a stage write one
  (`x-ofs.documents`). Every later stage is given its text, the control room shows it in a
  sandboxed frame, and `ofs document <task> <name>` writes it out.

- **Proof, not claims** (optional). A person approves how each acceptance criterion will be
  proven before work starts; afterwards the runtime runs those proofs itself in a clean checkout
  and writes an evidence sheet. What the agent says about its own results is ignored.
- **Independent review** (optional). A review stage gets a new session, sees only the criteria,
  the diff and the runtime's evidence, and runs on the most independent model your machine has.

The runtime is generic: it holds no workflow of its own. The factory files decide everything.

**Status:** v0.3.0. It runs real factories on real models, on one machine. It is young: read
[Known limits](#known-limits) and [`docs/status.md`](docs/status.md) before relying on it.

## Requirements

- Node.js 24 or later, npm, git.
- One coding agent that is set up on this machine: Claude Code, Codex, OpenCode or
  Antigravity. Claude Code
  works out of the box when you are signed in to it: its ACP adapter is a dependency of this
  package. See [Agents](#agents) for the programs of the others.
- Nothing else. One agent is the only credential a factory needs with every default: no second
  agent, no other key, no GitHub sign-in and no `gh`. A task then ends as commits on a local
  branch. Each of the others is asked for only by a factory or a machine config that names it:
  `gh` and its sign-in by a stage that declares a delivery
  ([`docs/delivery.md`](docs/delivery.md)).
- No configuration but one file, and that only when the agent is not Claude Code on its own
  login. The runtime uses the agent whose variable it finds, in the environment or in
  `~/.ofs/.env`: Claude Code (`CLAUDE_CODE_OAUTH_TOKEN`), then Codex (`CODEX_API_KEY`), then
  OpenCode (`OFS_OPENCODE_MODEL`, the model you serve yourself). To choose the agent, or to name
  one you signed in to with its own login, list your agents: `OFS_HARNESSES=codex,claude-code`.
  The first of the list is the default. With two agents set up, the change
  is made on the first and reviewed on the other. The change is made on the agent's flagship
  model and every other role runs on a cost-efficient one. `ofs doctor` says which agent was chosen and
  which variable said so. [`docs/config.md`](docs/config.md#which-agent-the-runtime-uses) has
  the whole rule.
- macOS or Linux; Windows is tested by CI only: the deterministic tests run on `windows-latest`,
  and no real-model run has been made there.

## Install

```sh
git clone https://github.com/gigabrain-os/ofs-runtime.git
cd ofs-runtime
npm install        # also builds dist/
npm link           # puts `ofs` on your PATH
ofs doctor         # checks Node, git, the adapters, their sign-in and your registered factories
```

To try it without `npm link`, run `node dist/cli/main.js` in place of `ofs`, or
`npx github:gigabrain-os/ofs-runtime <command>` from any folder. The package is not on npm.

Everything the runtime writes — the machine config, each factory's state and event log, and the
task worktrees — is under `$OFS_HOME`, which defaults to `~/.ofs`; set `OFS_HOME` to put it
somewhere else, and `ofs doctor` prints the folder in use as its first line. See
[Everything under `$OFS_HOME`](docs/config.md#everything-under-ofs_home).

## Quickstart (5 minutes)

This runs the sample factory in `examples/sample-factory` (plan, approve, implement, review,
report) on a tiny demo project. It spends a few short turns on the agent this machine is set up
for ([Requirements](#requirements)): on a Claude sign-in, Opus for the change and Sonnet for the rest; the
table in [`docs/config.md`](docs/config.md#the-model-of-a-role-nobody-mapped) has the others. The factory's files are the same for all of them.

**1. Make the demo project a git repository of its own.** From the `ofs-runtime` folder:

```sh
cp -R examples/demo-app ~/ofs-demo-app
git -C ~/ofs-demo-app init -q
git -C ~/ofs-demo-app add -A
git -C ~/ofs-demo-app commit -qm "demo app"
```

**2. Register the factory and say where its repository is checked out.** The factory names its
repository `example/demo-app`; the machine config maps that name to your folder.

```sh
ofs register examples/sample-factory --checkout example/demo-app=$HOME/ofs-demo-app
```

**3. Start a task.** Run it from inside the checkout, so the runtime knows which factory you mean:

```sh
cd ~/ofs-demo-app
ofs run "Add a function farewell(name) to greet.js that returns 'Goodbye, <name>!', with a test."
```

The foreman writes a plan and the task stops at the first gate:

```console
task t-uesnkw waits at a gate
gate g-639h9s  sample-factory / task t-uesnkw / stage plan / gate plan_approval  (open 0s)
  question: Read the plan. Approve it, or ask for a revision and say what to change.
  ...
  answer with: ofs answer g-639h9s approve   or   ofs answer g-639h9s revise
```

**4. Answer the gate yourself.** Use the gate id your task printed:

```sh
ofs answer g-639h9s approve
```

The implementer makes the change, the runtime runs `npm test`, a reviewer with a fresh session
reads the diff, and the foreman reports:

```console
    check tests: passed
    committed 2 files in github:example/demo-app as 3ed903b88b1e
    ...
task t-uesnkw completed
  github:example/demo-app: branch ofs/t-uesnkw
    see the result: git -C ~/ofs-demo-app log --oneline 06ccd24fd577..ofs/t-uesnkw
```

**5. Look at what happened.**

```sh
ofs show t-uesnkw          # state, outputs, branch and commits
ofs log t-uesnkw           # every event of the task
git diff HEAD ofs/t-uesnkw # the change, on its own branch
ofs clean --all            # remove finished worktrees and scratch folders (branches and logs stay)
ofs ui                     # the control room: the same in your browser, live; answer gates there too
```

`ofs answer` must run in your own terminal. It refuses inside a coding agent's shell: that is
the point of a human gate. If a model name in the sample is not offered to your account, the task
stops with the agent's message and tells you how to continue; change `workerDefaults.model` in
`examples/sample-factory/factory.yaml` and run `ofs resume <task>`.

## Sign-in and billing

The runtime never signs you in, never stores a credential and never reads an agent's. It starts the
agent's own program, which uses the sign-in that agent already has on this machine.

- **Claude with a subscription:** sign in to Claude Code as usual, or run `claude setup-token`
  and export the result as `CLAUDE_CODE_OAUTH_TOKEN`.
- **`ANTHROPIC_API_KEY` is removed from the agent's environment by default**, together with
  `ANTHROPIC_AUTH_TOKEN` (and `OPENAI_API_KEY` for Codex). A key in your shell would otherwise
  bill API credit instead of your subscription without telling you.
- **If you do want to bill an API key** (or to use a gateway), say so in `~/.ofs/config.yaml`:

  ```yaml
  adapters:
    claude-code:
      stripEnv: false
  ```

- Provider routing (`ANTHROPIC_BASE_URL`, Bedrock and Vertex variables, `AWS_*`) is kept, except
  that a gateway's `ANTHROPIC_BASE_URL` and the `ANTHROPIC_AUTH_TOKEN` that authenticates against
  it are kept or removed together: `stripEnv: false` keeps both, the default removes both.
- **`ofs doctor` checks the sign-in before any turn is paid for**: it opens one session per
  adapter, sends no prompt, and reports the agent's own error when nobody is signed in.

One entry per sign-in case, with the exact config and whether it was ever run with a real
credential: [Signing in](docs/harness.md#signing-in). Also
[`docs/config.md`](docs/config.md).

## Agents

Every agent is driven over the [Agent Client Protocol](https://agentclientprotocol.com) (ACP).
A worker's `harness.type` selects the adapter; a worker that names none runs on the agent the
machine is set up for ([`docs/config.md`](docs/config.md#which-agent-the-runtime-uses)).

| `harness.type` | Program | Tested with | Result |
| --- | --- | --- | --- |
| `claude-code` | `@agentclientprotocol/claude-agent-acp` 0.118.1 (bundled, with Claude Code 2.1.347) | Haiku 4.5, Opus 5.5 | **Tested.** On 0.118.1: the adapter test (a bug fix with a check, session resume, a denied command). The rest of this row was run on 0.66.0 and not again: A bug fix with a check, session resume, a denied command, a gate and its answer (entered by the test or the test operator, not by a person), a benchmark. Permission requests go through the runtime's policy. |
| `codex` | `codex-acp` 1.1.7 with Codex CLI 0.156.1 (install it yourself) | `gpt-5.6-luna` | **Partly tested.** The whole-runtime run passed twice (fix, check, gate, an answer entered by the test, report). Codex ran in its own sandbox and sent no permission request, so the runtime's policy was not exercised; the preset says so (`permissionRequests: false`), and `ofs validate` and `ofs doctor` warn for every worker that can run on it. Session resume and reasoning levels: not tested. |
| `opencode` | `opencode acp` 1.18.30 (install it yourself) | one free hosted model | **Partly tested.** Same run as Codex, passed twice. It sent no permission request either: its own permission settings applied. Session resume: not tested. |
| `antigravity` | `agy acp` 1.6.4 (install it yourself) | `gemini-4-hydrogen` | **Partly tested.** A read, an edit, refused commands, a cancel, a time limit, session resume and commands left in the background, each in a short turn; no whole-runtime run. Permission requests go through the runtime's policy. It runs no turn in a folder with hooks or plugins for it ([what it does and does not](docs/harness.md#antigravity)). |
| anything else | any ACP agent, added under `adapters:` in the machine config | none | **Untested.** |

All of these runs were on macOS. The table says what was run, not what should work.

## The CLI

| Command | What it does |
| --- | --- |
| `ofs validate <dir>` | Checks a factory folder against the spec's schemas and cross-file rules. |
| `ofs resolve <dir>` | Prints the factory after every `extends` is expanded. With a task id instead, it marks a task a person finished by hand (below). |
| `ofs register <dir>`, `unregister`, `checkout`, `list`, `doctor` | The machine's registry of factories and repository checkouts. |
| `ofs models <adapter>` | The models and reasoning levels that agent offers on this machine, and its default. Sends no prompt, spends nothing. |
| `ofs run "<request>"` | Creates a task and runs it here until it completes, fails or waits at a gate. |
| `ofs start [--drain] [--serve]` | One long-running process for every registered factory, with a global parallel limit. `--serve` serves the control room with it, in a process the runner supervises. |
| `ofs stop [--now]`, `ofs restart` | Stop that process after its running steps, and wait for it; `restart` then takes its place, for example after an update. |
| `ofs triggers [<automation>]` | The polls and schedules `ofs start` fires: each one's last run and next due time, or one automation's runs. Reads only. |
| `ofs triggers run <automation>` | Runs an automation once, now, also one that is off: the runner takes the request at its next look. |
| `ofs gates` | The open gates of every factory (`ofs inbox` is its older name). |
| `ofs answer <gate> [choice]` | Answers a gate. For a person, or a delegate they gave it to (`--as`). |
| `ofs gate note <gate> --note "..."` | Says on an open gate who is looking at it and what they are doing. It answers nothing and stops nobody from answering. |
| `ofs say <task> "..."` | Writes to an agent of a running task. It gets your words in the turn it is in, or with its next prompt; `--after-turn` holds them until its turn ends. For a person, or a delegate they gave it to (`--as`). |
| `ofs tasks`, `show <task>`, `log <task>` | What is running, a task's state, and its full event log. |
| `ofs meets [<commit>]` | Which open tasks would conflict with each other, or once a commit has landed, found by merging them. Reads only. |
| `ofs verify <task>`, `verify --all` | Rebuilds a task from its events and reports where the state rows the runtime reads no longer agree with them. Reads only. |
| `ofs pause <task>`, `ofs stop <task>`, `ofs resume <task>` | Pause one task when what runs has ended, or end what runs now and pause it, and let it go on; the rest of the factory goes on. For a person, or a delegate they gave it to (`--as`). |
| `ofs cancel`, `retry`, `reopen`, `resume`, `clean` | Stop a task, retry a failed or cancelled one, open a completed or failed one again from a stage (each for a person, or a delegate they gave it to with `--as`), continue one, remove finished worktrees. |
| `ofs rename <task> "<name>"` | Changes a task's friendly name, in any state; an empty name takes it away. |
| `ofs resolve <task> --note "..."` | Records that a person finished a failed or cancelled task's work by hand. The status does not change. For a person, or a delegate they gave it to (`--as`). |
| `ofs accept <task>`, `accept --all` | Move a task to the factory's present files; without it a task runs to its end on the files it started with. For a person; for one task also a delegate they gave it to (`--as`). |
| `ofs evidence <task>` | Writes the task's evidence sheet: one HTML file with every criterion, its status and its proof. |
| `ofs score <task>` | LLM-judge scorers on finished tasks. |
| `ofs bench <suite>`, `bench list`, `show`, `now`, `cancel`, `report` | Queues a benchmark that compares configurations; `ofs start` runs it where tasks leave room. For a person. |
| `ofs bench candidate`, `check`, `tasks`, `accept`, `leave-out` | Turns a finished task into a benchmark task and checks it; a comparison takes only tasks that passed. Accepting one is for a person. |
| `ofs bench reviewers` | Plants known bugs in changes and counts how many each reviewer model catches. |
| `ofs queue <command>` | The tasks that are planned, each with its request, criteria and documents: lanes, the Backlog and drafts. `ofs start` starts them in their turn. |
| `ofs complaints [<group>]` | What agents said slowed them down, similar complaints as one group, the worst first. Reads only. |
| `ofs complaints fix <group>`, `dismiss <group>`, `take-out <complaint>` | Starts one task that fixes a group, puts it away until a new complaint comes in, or takes one complaint out of its group. For a person. |
| `ofs reviews` | How long a factory's reviews take, what they cost, what they find and how often approved work was sent back, by reviewer model and risk tier. Reads only. |
| `ofs numbers` | Time, cost and agent hours of a factory, by the place its turns and commands ran at. Reads only. |
| `ofs qa` | Record what was found in a task's change after it was merged, list it, or start a task for it. `ofs qa check` has a second agent look for it. |
| `ofs autonomy replay`, `autonomy record` | What a gate's policy says of past tasks, and how it compares with what people answered. |
| `ofs view check <file>` | Checks a plugin's view for the control room against its schema and limits. |
| `ofs mcp` | The MCP server for your own coding agent. |

One factory per project, at any path; one runtime for all of them. Inside a checkout, commands
find the factory that drives that repository. Full reference: [`docs/cli.md`](docs/cli.md).

## Use it from Claude Code (the integration)

The Claude Code integration lets the Claude Code session you are working in hand work to your factory and check
on it. It can start tasks, rename them, and read tasks, gates and logs. It has no tool to answer a gate, cancel, pause, stop, resume, retry, reopen,
resolve or write to a running task: you do those on the command line, or a delegate you gave them to.

```sh
claude plugin marketplace add gigabrain-os/ofs-runtime
claude plugin install ofs@ofs-runtime
```

`ofs` must be on your `PATH` (see [Install](#install)). Other MCP clients can run `ofs mcp`
directly. Details and the integration's evals: [`docs/mcp.md`](docs/mcp.md).

## Write your own factory

Start from [`examples/sample-factory`](examples/sample-factory) and the
[spec](https://github.com/warpdotdev/open-factory-spec). Its scorer `quality` judges whether a finished
task did what was asked, when you ask: `ofs score <task> --scorer quality`
([`docs/measure.md`](docs/measure.md#the-built-in-scorer-quality)). Its two self-improvement loops are off until
you switch them on ([`docs/improve.md`](docs/improve.md#the-loops-of-a-new-factory)). The runtime's own settings sit under the
`x-ofs` key, which other OFS tools ignore:

```yaml
stages:
  implement:
    worker: implementer
    prompt: Make the change described in the plan.
    x-ofs:
      checks:
        - name: tests
          run: npm test
      maxAttempts: 3          # re-asks when a check or the output shape fails
    gates:
      ship:
        prompt: The tests pass. Ship the change?
        outputs: "'approve' or 'reject'."
        x-ofs:
          answers: [approve, reject]
    to: end
```

A stage can run a **command** instead of an agent turn (`x-ofs.run`), and an edge can be decided
by a stage's output or by a gate's answer with no model call;
[`examples/command-factory`](examples/command-factory) shows the first two and
[`examples/sample-factory`](examples/sample-factory) the gate's answer. A command stage can also ask to be **run again later**, which is how a wait is
written — the command runs on an interval until it succeeds, and the task holds no run slot in
between — and the blueprint can declare **`x-ofs.finally`** steps that run once each time the
task ends, however it ends, without changing its result;
[`examples/wait-factory`](examples/wait-factory) shows both. Details:
[`docs/execution.md`](docs/execution.md).

Work can also **arrive by itself**. An automation with a schedule trigger and `x-ofs.poll` is a
poll trigger: `ofs start` runs its command when the schedule is due, the command lists items
(open issues with a label, pull requests to review) one JSON object per line, and each new item
starts one task, once ever for its key. Every poll is in the factory's poll log, and a task a
trigger started names its automation and item in `ofs show` and `ofs log`;
[`examples/poll-factory`](examples/poll-factory) lists two items from a file
([`docs/execution.md`](docs/execution.md#poll-triggers)). An automation with a schedule and no poll
starts one task at each time, with its text as the request, until `enabled: false` in its file
switches it off ([`docs/execution.md`](docs/execution.md#schedules-that-start-a-task)).

A stage can also **deliver** (`x-ofs.deliver`): when its checks pass and the runtime has made its
commit, the runtime pushes the task's branch and opens the pull request with `gh`, or updates the
one that is already open — so a retried task and a restart after a crash never open a second one.
The description has a fixed form: the summary, the ticket, the approach with the key functions of
the change as links to their lines, the test plan the runtime builds from its own log, and the
factory's own review when it asks for one. The stage's agent supplies the words, never a ticked
box or a link; `git push` and every `gh` command that opens or changes a pull request stay denied
to agents, and a delivering stage's turn may not change files. The stage can name the GitHub
**identity** its `gh` commands act as (`x-ofs.deliver.as`) — a factory used by a team acts as a
tool of the team — and the machine config says where that name's token comes from. It can also
publish the documents the runtime already makes **on the pull request**
(`x-ofs.deliver.artifacts`, off by default): the evidence sheet, the reviews as one HTML document,
and every document attached to the task, each under one fixed name per task, with a refused
publish recorded and never failing the delivery.
[`examples/deliver-factory`](examples/deliver-factory) implements, reviews and
delivers, and so does [`factory/`](factory/factory.yaml), the factory this repository uses on
itself. Details: [`docs/delivery.md`](docs/delivery.md).

A team that does not land on main can start from two more:
[`examples/branch-factory`](examples/branch-factory) lands each task on the long-lived branch it was
started from, and [`examples/pick-factory`](examples/pick-factory) picks changes from that branch
into one pull request.

After the pull request is open, people review it. A factory can **wait for that review and act on
it**: a command stage asks `gh` for the pull request's review state until a person has approved it
or asked for changes, a read-only stage (`x-ofs.readOnly`) plans the fix and names the level each
part of it will be validated at, a person approves that plan at a gate, and the fix is made, proven
at exactly that level and pushed to the same pull request. Every edge of the loop is decided by an
output or by a person's answer, and a long exchange asks a person at the loop's visit limit instead
of failing. [`examples/review-loop-factory`](examples/review-loop-factory) is the whole loop.
Details: [`docs/review-loop.md`](docs/review-loop.md).

`ofs validate <dir>` tells you what is wrong, with the file and the place in it. Shared
components (`extends: warp/<name>@<version>`) are resolved from a local folder or a git
repository you configure; [`examples/extends-factory`](examples/extends-factory) shows how.

## Control room

`ofs ui` opens a page on this machine over every registered factory. New events appear while
it is open. Its pages:

- **Dashboard**: what needs you now in every factory (open gates, failed and held tasks), each
  factory's state, and whether a runner (`ofs start`) is alive, with buttons to start and stop it.
- **Inbox**: the gates of a factory that wait, answered in place, and those that were answered,
  with who answered and how.
- **Tasks**, and the page of a task: what happened stage by stage, with turns, checks, documents,
  evidence, the acceptance criteria and every human intervention; pause, stop, resume, cancel, retry and resolve.
- **New task**: write what a task should do, and start it.
- **Blueprint** and **Workers**: the factory drawn from the validated files: stages, loops, gates,
  workers, permissions.
- **Metrics**: how tasks ended, what they needed and what they cost. A cost that was not reported
  is never shown as zero.
- **Scorers**, **Benchmarks** and **Self-improvement**: what `ofs score`, `ofs bench` and
  `ofs improve` recorded. A person starts, follows and cancels a benchmark run there, and opens any
  of its trials. All three are experimental and out of sight until you switch them on in Factory
  settings, App.

It listens on `127.0.0.1` only, answers only requests for its own address, and loads nothing from
another site. It acts as whoever started it, with the rights the command line gives them, through
one set of routes that ask for the page's own origin and a token of the session; every read opens
the state stores read-only. There is no login: any process on this computer can use it while it
runs. **`ofs ui --read-only`** changes nothing and shows the commands instead. See [`docs/ui.md`](docs/ui.md). This
repository was changed through its own factory while the page was built;
[`docs/dogfood.md`](docs/dogfood.md) says how it runs, and the
[history](docs/history/dogfood-2026-12.md) has the tasks, with the costs and what went wrong. A
task of that factory ([`factory/`](factory/factory.yaml)) implements, has the diff reviewed on
another model, lets the runtime open the **pull request**, and then waits at its `ship` gate,
unless the change is one that [lands without an answer](docs/delivery.md#what-lands-without-an-answer):
after `ship` the runtime checks the change on main's newest commit and pushes it, and `rework`
sends the task back and updates the same pull request. The
gate decides whether to open from the base the runtime's own log holds, so a task cannot steer
past it by moving a ref in its worktree.

## Proof and the evidence sheet

"The tests pass" from an agent proves nothing. With proof settings a factory works like this:

1. A plan stage lists each acceptance criterion and how it will be proven: a command, a red/green
   test (it must fail on the base commit and pass on the final one), a screenshot or video
   script, a metric with a threshold, a file checked by digest, or "a person must look".
2. You approve that plan at a gate, commands included. Implementation cannot start before that.
   A criterion with no proof blocks the plan, or is carried as "unproven" if the factory allows
   it. It is never dropped.
3. After the work, the **runtime** runs every proof in a clean checkout of the final commit and
   records the result with digests in the event log. Evidence the agent supplies is ignored, and
   changes to existing test files named in a proof are flagged.
4. `ofs evidence <task>` writes one self-contained HTML file: each criterion as pass, fail,
   unproven or needs-human, with the output inline, the commits, the reviewer, and what was not
   proven. No network, no scripts.

Try it with [`examples/proof-factory`](examples/proof-factory). Details:
[`docs/proof.md`](docs/proof.md).

## Review policy

- **Roles in the factory, models on the machine.** A worker says `x-role: reviewer`; your
  `~/.ofs/config.yaml` says which adapter and model that role uses here. The same factory runs on
  a machine with only Anthropic models, only OpenAI models, or both:

  ```yaml
  roles:
    foreman: { adapter: claude-code, model: sonnet }   # the foreman too: see below
    implementer: { adapter: claude-code, model: opus }
    reviewer:
      adapter: claude-code
      model: sonnet
      escalation: { model: claude-fable-5 }        # a stronger model, for high-risk changes
      candidates:                                   # other providers, if you have them
        - { adapter: codex, model: gpt-5.6-luna, escalation: { model: gpt-6.1-sol } }
  ```

- **Give every worker a role, the foreman included.** A worker without one runs on what the
  factory files say, on every machine, so one worker left out keeps calling that provider. `ofs
  validate` and `ofs doctor` warn when a factory uses roles on some workers only
  (`roles/partial`) and name the workers and the adapter they run on. Mixing is allowed; the
  warning only makes it visible.

- **The most independent reviewer available** is chosen against the author of the change: a
  different model family first, then a different model, then the same model in a new session.
  Equally independent ones take turns, and one at its usage limit is passed over.
  The level is recorded in the log and on the evidence sheet. Model names are examples: use the
  ones your account offers.
- **The reviewer sees only the criteria, the diff and the runtime's evidence**, always in a new
  session. It answers each acceptance criterion as met or not met; beyond the criteria only a
  security hole, lost data or a regression sends a change back, and the runtime derives the
  verdict. It never sees the author's conversation or summary; a question an agent asked at a gate
  in the middle of its work is shown with its answer.
- **Risk tiers** are computed from factory rules (paths touched, diff size, whether tests
  changed) and a tier you declare with `ofs run --risk`. Low: machine checks only. Medium: the
  reviewer. High: an escalation model, chosen for independence among the entries that have one
  (so give an independent candidate its own `escalation`); with none set, the standard model, and
  the log and the sheet say so. A model can raise the tier, never lower it.

- **Each review on the pull request** (off by default). `x-ofs.postReview` on a review stage has
  the runtime post that review as a GitHub review — one comment per finding on its file and line,
  and a finding on a line the diff does not hold in the review's body — under an identity of its
  own, so teammates read and reply to it where they read the change. A posting that fails is
  recorded and never fails the task.

Try it with [`examples/review-factory`](examples/review-factory), and the posting with
[`examples/post-review-factory`](examples/post-review-factory). Details:
[`docs/review.md`](docs/review.md).

## Scorers and benchmarks

- **Scorers** (`ofs score`) run an LLM judge on a finished task. A scorer's grades are recorded and
  hidden until a person's labels agree with it on the tasks it failed (`ofs score agreement`, or
  the label walk of the control room).
- **Benchmarks** (`ofs bench`) run each configuration (for example two models) on tasks pinned to
  commit SHAs, each trial in a repository of its own that holds nothing later. The outcome comes
  from check commands, run on the agent's change in a fresh copy; the judge's opinion is reported
  separately. A configuration the provider refused (an unusable model id, for example) is reported
  as not run with the reason instead of as failed tasks. A person queues a run of at least 20 tasks
  and 3 trials (or a try-out of one configuration), and `ofs start` runs it side by side in the places
  real tasks leave free, and goes on with it after a restart. `ofs bench candidate` makes a task from
  finished work, and a comparison takes only tasks that passed five checks.
  [`examples/bench`](examples/bench) is a small reproducible fixture.

Details: [`docs/measure.md`](docs/measure.md). A real comparison of four agent and model
combinations is in [`docs/benchmarks.md`](docs/benchmarks.md).

## Self-improvement

`ofs improve --report` reads a factory's event log and groups what went wrong (work a person
sent back, retries and cancels, failed checks, refused outputs, rework, denied permissions,
failures, and failing scores of validated judges that opt in) into patterns; a pattern with 3
signals from 2 tasks is a candidate. No model, no cost.

`ofs improve` (a person, in their own terminal) starts a task that reads such a pattern, changes
nothing, and proposes one change in words. A person approves it, changes the request, sends it back or
rejects it. An approval starts an ordinary task with that request, which goes through the checks, the review
and the gates of every task. The runtime refuses, in such a task, a change to a scorer, a benchmark or an
automation, and one that removes or weakens a gate, a check, a limit, a permission, review or proof, and
tells the agent why: [`docs/improve.md`](docs/improve.md).

An agent whose work is done may also say what slowed it down: a flaky test, a slow script, a document
that is wrong. `ofs complaints` lists these, similar ones as one group and the worst first, and a person starts a task
that fixes one with `ofs complaints fix <group>` or puts it away with `dismiss`. Nothing starts by
itself, and one line in `factory.yaml` turns it off: [`docs/complaints.md`](docs/complaints.md).

## Known limits

Compared with the spec, this version does not do the following. Where the spec says a runtime
must reject what it cannot enforce, the runtime rejects it at `ofs validate` or before a run.

- **Local machine only.** Agents run as you, on this machine, in a git worktree. A worker with a
  `runner` is rejected unless you acknowledge local execution in the machine config. There is no
  container or remote sandbox.
- **No network policy.** A worker with a `networkPolicy` is rejected.
- **No hooks.** A worker with `hooks` is rejected.
- **No secret injection for agents.** `harness.auth.source: secret` is rejected and no credential
  value ever reaches an agent, a check or a proof command. Workers use the sign-in of the agent on
  this machine. The runtime handles two kinds of credential itself. One is the token of a **named
  GitHub identity** a delivering stage asks for (`x-ofs.deliver.as`): it goes to the `gh` processes of
  that one delivery, is held in memory only, and is scrubbed out of every text that could reach an
  event or a log ([`docs/delivery.md`](docs/delivery.md)). The other is a **plugin's**, from a source
  you name: it goes to that plugin's process and is held in memory only
  ([`docs/plugins.md`](docs/plugins.md#credentials)).
- **Only schedules are fired.** `ofs start` fires an automation with a schedule trigger, as a poll
  or as the start of one task ([`docs/execution.md`](docs/execution.md#poll-triggers)). Webhooks and
  event triggers are validated but never fired; a person can run such an automation with
  `ofs triggers run`.
- **Code forges: one pull request per task, on GitHub.** A stage with `x-ofs.deliver` has the
  runtime push the task's branch and open or update its pull request with `gh`
  ([`docs/delivery.md`](docs/delivery.md)); `git push` and every `gh` command that opens or
  changes a pull request stay denied to agents, while reading one is allowed.
  A factory that declares no delivery leaves its result as commits on a local branch. A task
  started on top of another one (`ofs run --onto <task>`) is delivered against its parent's branch
  and put into a GitHub stack with `gh stack link` (the `github/gh-stack` extension); that was
  run once against GitHub, with two tasks. A delivering stage can name the **identity** its `gh`
  commands act as (`x-ofs.deliver.as`), and the machine config says where that name's token comes
  from — the machine's own `gh` sign-in, a variable, a program that prints one, or a GitHub App;
  that was run once against GitHub, with a GitHub App. A review stage can have each of its reviews
  posted on the pull request as a GitHub review (`x-ofs.postReview`), under an identity of its own;
  that was run against GitHub with three tasks, under a GitHub App
  ([`docs/status.md`](docs/status.md)). Not yet: a force push (never in this version), any forge
  but GitHub, and a task whose change spans several repositories.
- **Shared components.** Withdrawn releases and "keep the version already applied" (a lock file)
  are not implemented. Warp's public components are not bundled (they carry no license); point a
  source at them yourself.
- **Permissions depend on the agent asking.** Claude asks the runtime before each tool call.
  Codex and OpenCode asked nothing in the test runs, so only their own sandbox or settings
  limited them. Antigravity asks too; a hook in the repository could answer for the runtime, so it
  runs no turn beside one.
- **The human-only guard is not a security boundary.** It stops a well-behaved agent and
  accidents. The permission rules behind it match a command's text and the paths it names: a
  script file or a variable gets past them ([`docs/harness.md`](docs/harness.md#permission-policy)
  lists what they cover). A process that runs as your OS user could still write the state store. `ofs verify
  <task>` finds a state store written that way afterwards: it rebuilds the task from its events
  and reports every row that the events do not lead to. A task leaves a gate only when the log
  holds the answer; a gate row written by hand opens the gate again. An event appended to the
  log by such a process is not detected, and a task position written past a gate is only
  reported.
- **A scorer shows no grade** until you validate it: at least 20 labels of yours by default, 10 of
  them on tasks its judge failed. One that has failed fewer tasks cannot be validated yet.
- **Proof commands run as you.** They are written by an agent, shown to you at the plan gate and
  checked against the deny list, then run by the runtime outside the agent's permission policy.
  Read the plan before you approve it. Screenshot and video proofs need your own browser script;
  the runtime bundles no browser.
- **A reviewer on Codex or OpenCode** is limited by that agent's own sandbox, as above.
- **One stage at a time per task.** Several tasks run in parallel, within the machine's limit
  (`limits.parallelRuns`, default 2) or the factory's own number (`ofs queue slots total`).
- **A stage is an agent turn or one command.** A command stage (`x-ofs.run`) runs a command and
  can ask to be run again later, which is how a wait is written, but there is nothing else
  between those two kinds of stage. Its commands, and the `x-ofs.finally` steps, run as you,
  outside the agents' permission policy, like checks: read the factory files before you run them.
  Each of `sh`, `bash`, `pwsh`, `powershell` and `cmd` is tested by running it; on Windows `sh`
  and `bash` are Git for Windows', never WSL's.
- **A wait costs a poll, not a process.** A waiting task holds no run slot and nothing else, but
  the runtime only notices that its time has come when something looks at the factory: an
  `ofs start` process, or `ofs run` / `ofs resume` waiting in the foreground. With nothing
  running, a wait simply stands still until one of them is started again.

[`docs/decisions.md`](docs/decisions.md) lists every choice that the spec left open.

## Documentation

| | |
| --- | --- |
| [`docs/architecture.md`](docs/architecture.md) | The layers, the state folder, the `x-ofs` settings |
| [`docs/cli.md`](docs/cli.md) | Every command, exit codes, who can answer a gate |
| [`docs/config.md`](docs/config.md) | The machine config |
| [`docs/another-machine.md`](docs/another-machine.md) | What another machine needs before it takes a factory's tasks, a browser for its browser checks included |
| [`docs/validation.md`](docs/validation.md) | Every rule `ofs validate` checks |
| [`docs/components.md`](docs/components.md) | `extends`, sources, versions, parameters |
| [`docs/execution.md`](docs/execution.md), [`docs/events.md`](docs/events.md) | How a task runs; the event log |
| [`docs/harness.md`](docs/harness.md) | ACP adapters, the environment, the permission policy |
| [`docs/mcp.md`](docs/mcp.md) | The MCP server and the Claude Code integration |
| [`docs/measure.md`](docs/measure.md) | Scorers and benchmarks |
| [`docs/autonomy.md`](docs/autonomy.md) | The policy that says which changes need no person at a gate, in shadow mode |
| [`docs/benchmarks.md`](docs/benchmarks.md) | A real run: Claude Opus and Sonnet, a local model through OpenCode, Codex |
| [`docs/review.md`](docs/review.md) | Roles per machine, risk tiers, the most independent reviewer, `ofs bench reviewers` |
| [`docs/proof.md`](docs/proof.md) | Proof plans, evidence the runtime collects, the evidence sheet |
| [`docs/delivery.md`](docs/delivery.md) | The push and the pull request the runtime opens, and what a person sets up for it |
| [`docs/releasing.md`](docs/releasing.md) | How every tested version of this repository is released by itself, and how to put another release system in its place |
| [`docs/deploying.md`](docs/deploying.md) | How a factory puts the newest release of an application to work, checks that it is healthy and goes back when it is not, and how this repository's factory does it for the runtime itself |
| [`docs/review-loop.md`](docs/review-loop.md) | The review loop from people: the wait on the pull request, the fix plan approved at a gate, the update push |
| [`docs/ui.md`](docs/ui.md) | The control room (`ofs ui`): its page, numbers, acting and security model, browser tests |
| [`docs/improve.md`](docs/improve.md) | `ofs improve`: signals, patterns, proposals, what a proposal may change and how it is checked |
| [`docs/complaints.md`](docs/complaints.md) | `ofs complaints`: what slowed agents down, how it is grouped and what that misses, dismissing a group and starting its fix |
| [`docs/queue.md`](docs/queue.md) | The queue: planned tasks in lanes, the Backlog and drafts, what a change does to the order, and bringing in plans kept as files |
| [`docs/plugins.md`](docs/plugins.md) | Plugins: writing, installing, enabling and checking one, the protocol, and what is not built yet |
| [`docs/dogfood.md`](docs/dogfood.md) | This repository changed through its own factory: the rules in force, how many tasks at once, failed tasks with cause and fix |
| [`docs/principles.md`](docs/principles.md) | What the project is trying to be, in three parts, and what every feature is designed and reviewed against |
| [`docs/security.md`](docs/security.md) | The level of security the project needs, as a threat model: what is protected, from whom, how far, and what is left open on purpose |
| [`docs/quality.md`](docs/quality.md) | The quality gate: what `npm run check` rejects, and the pins that may only fall |
| [`docs/removed.md`](docs/removed.md) | What was taken out of the runtime, why, and how to bring it back |
| [`docs/status.md`](docs/status.md) | Each milestone, its eval, and the real result |
| [`docs/roadmap.md`](docs/roadmap.md) | What remains, and a proposed order |
| [`docs/design/direction.md`](docs/design/direction.md) | Where the project is going, decided 2026-12-22: the three shapes it runs in, who may act, the words, and the order of work. Read first |
| [`docs/design/contributions.md`](docs/design/contributions.md) | How a plugin adds to the control room: views from registered components (built), and records the host draws |
| [`docs/design/language.md`](docs/design/language.md) | The control room's design language: the rules a page or a plugin's view is built and reviewed by |
| [`docs/design/plugins.md`](docs/design/plugins.md) | The design of runtime plugins, of which [`docs/plugins.md`](docs/plugins.md) is built: an extension host fed by events, and outcomes that arrive after delivery |
| [`docs/history/`](docs/history/README.md) | What is no longer an instruction: plans that are built or dropped, dated studies, the record of past tasks. Its index says what is where |
| [`HUMANS.md`](HUMANS.md) | For a person who works on this: what you do by hand, starting with play testing the factory |

## Development

```sh
npm install --prefix app # once: the page of `ofs ui` has its own dependencies
npm run check      # the quality gate: types, format, pinned lint, tests with a coverage floor
npm run test:real  # drives real agents; spends model credit; never runs in CI
npm run test:browser # the control room in your installed Chrome (see docs/ui.md)
```

The deterministic tests use a scripted fake agent and a mock ACP agent. See
[`CONTRIBUTING.md`](CONTRIBUTING.md).

## License

MIT. The vendored JSON Schemas in `schemas/ofs-0.2.0/` come from the Open Factory Spec and keep
their own license file.
