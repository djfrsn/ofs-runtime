# CLI

`ofs` runs the factories registered on this machine. Everything it writes is under
`$OFS_HOME` (default `~/.ofs`); see [`config.md`](config.md). Output is plain text, stable
and without colour; commands that a script or an agent reads also take `--json`.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Done. A task completed, or it waits at a gate as designed. |
| 1 | A task failed or was cancelled, a run stopped with an error (for example an agent that is not signed in), a `doctor` check failed, or `ofs validate` found errors in the factory. |
| 2 | Usage or configuration error: bad arguments, an unknown or ambiguous id or factory, an invalid factory or config, a factory this machine cannot run, a gate answer that is not allowed, a human-only command inside an agent session, another `ofs start` running. |

## Choosing the factory

Commands that act on one factory take `--factory <name | id | path>`. Without it, the
current directory decides:

1. inside a registered factory's folder: that factory;
2. else inside a git checkout: the factory whose `repositories` hold the checkout's
   repository, found by its git remotes (HTTPS and SSH URLs, parsed into forge host, owner
   and name) or by a mapped checkout path. Exactly one match selects it; none or several is an
   error that lists the candidates.

Task and gate ids (`t-k3m9qa`, `g-x7cw2p`) are looked up across every registered factory, so
`show`, `log`, `answer`, `cancel`, `retry` and `resume` need no `--factory`.

## Commands

### `ofs validate <dir> [--json] [--source <path-or-git> ...] [--refresh] [--offline]`

Validates a factory folder. See [`validation.md`](validation.md). `--source` adds a component
source for `extends` (a registry directory, or a git address such as `owner/repo#ref`);
`--refresh` fetches git sources again; `--offline` uses only the cache.

### `ofs resolve <dir> [--json] [--source <path-or-git> ...] [--refresh] [--offline]`

Prints the expanded factory: the effective workers, the blueprint graph after every `extends`
is expanded, and the version each shared component resolved to. See
[`components.md`](components.md).

```console
$ ofs resolve examples/extends-factory
factory extends-sample
foreman: foreman
components:
  blueprint warp/draft-review@^2 -> 2.1.0 (path:../components)
  ...
```

### `ofs register <path> [--checkout owner/name=<dir> ...] [--json]`

Validates the factory and records it in the machine config. Registering the same folder again
refreshes its entry. Each `--checkout` maps a repository as `ofs checkout` does.

```console
$ ofs register ../factories/web --checkout example-org/web=.
registered web-factory (web-factory-3f9a1c2e) at /path/to/factories/web
  repository example-org/web: /path/to/src/web
```

### `ofs unregister <factory>`

Removes a factory from the registry. Its tasks and state stay under
`$OFS_HOME/factories/<id>`.

### `ofs checkout <owner/name> <dir>`

Maps a repository to a local checkout. The directory must be a git work tree (its top level is
recorded). Warns when no remote of the checkout is that repository. Use `forge:owner/name` when
the registered factories declare the repository on several forges.

```console
$ ofs checkout example-org/web ~/src/web
example-org/web -> /path/to/src/web
```

### `ofs list [--json]`

Registered factories with their path, running and queued tasks, and open gates.

### `ofs doctor [--json]`

Checks the Node version, that `git` runs, that each adapter's command is installed (a missing
adapter that no factory uses is a warning), that each registered factory is still valid and
runnable here, and that each of its repositories has a checkout that is a git work tree.
It sends no prompt to any model. Exit 1 when a check fails.

### `ofs run "<request>" [--factory F] [--stage S] [--detach] [--json]`

Creates a task and runs it here until it completes, fails or waits at a gate, printing each
step as it is committed. At a gate it prints the gate id, the question, the allowed answers and
the exact `ofs answer` commands. `--stage` starts at another stage of the blueprint. `--detach`
only queues the task for `ofs start` (or `ofs resume`). Refuses (exit 2), before any agent turn,
a factory that is invalid or asks for something this machine cannot enforce (for example hooks).

```console
$ ofs run "Fix the failing date test"
  task created: "Fix the failing date test"
  scope root entered (worker foreman)
    edge start -> implement (by code)
    stage implement started (visit 1, child run, worker implementer)
    ...
    check tests: passed
    gate ship opened (completion) [answers: approve, reject]
task t-k3m9qa waits at a gate
gate g-x7cw2p  web-factory / task t-k3m9qa / stage implement / gate ship  (open 0s)
  question: The tests pass. Ship the change?
  ...
  answers: approve, reject
  answer with: ofs answer g-x7cw2p approve   or   ofs answer g-x7cw2p reject
```

When the machine's parallel limit is reached, the command says that it waits for a free slot.
When another process already runs the task, it follows that task's log instead.

### `ofs start [--drain]`

The long-running runtime process for every registered factory. It picks up queued tasks, tasks
whose gate has been answered, and tasks left running by a process that died (once their lease
expired), within the parallel limit. One per `$OFS_HOME`: a second one exits with code 2. Its
heartbeat tells `answer` and `retry` that a runtime process will continue the task. `--drain`
exits when nothing is runnable. A task whose run stops with an error is not retried for a
minute (with `--drain`, not again in this process). Ctrl-C stops after the running steps.

```console
$ ofs start --drain
runtime started: 2 factories, up to 2 tasks at a time (drain)
running web-factory t-k3m9qa (queued)
web-factory t-k3m9qa waiting_gate at gate ship (g-x7cw2p)
runtime stopped: 1 run, 0 with errors
```

### `ofs inbox [--json]`

The open gates of every factory, each labelled with its factory, task, stage, gate name,
question, allowed answers and age.

### `ofs answer <gate-id> [choice] [--text "..."] [--no-run] [--json]`

Records the human's answer. A gate with `x-ofs.answers` accepts only one of them as `choice`
(`--text` adds a note); a gate without needs a choice or `--text`. Then, unless `--no-run` or
an `ofs start` process is alive, it continues the task here. It refuses to run inside an agent
session (`OFS_AGENT_SESSION` set), and the default permission policy denies `ofs answer` to
agents.

```console
$ ofs answer g-x7cw2p approve
answered gate ship (g-x7cw2p) of task t-k3m9qa in web-factory
  gate ship resumed
  ...
task t-k3m9qa completed
```

### `ofs tasks [--factory F] [--json]`

Tasks of the chosen factory; of every factory when neither `--factory` nor the current
directory chooses one.

### `ofs show <task> [--json]`

Status, position (scope and phase), open gates, accepted outputs, workspace and the cost the
agents reported.

### `ofs log <task> [--json]`

The task's event log: one line per event with time and sequence number, or with `--json` one
JSON event per line as stored. See [`events.md`](events.md).

### `ofs cancel <task> [--reason "..."]`

Cancels a task that has not finished. Human only (refused inside an agent session).

### `ofs retry <task> [--note "..."] [--no-run] [--json]`

Makes a failed task runnable again from the step that failed, then continues it here unless
`--no-run` or a runtime process is alive. Human only.

### `ofs resume <task> [--json]`

Continues a task here: a queued one, one whose gate was answered, or one left running by a
process that stopped. A task at an open gate stays there (the command shows the gate).

### `ofs mcp`

The MCP server over stdio, for the user's own coding agent (see [`mcp.md`](mcp.md)). Its tools
start tasks and read factories, tasks, gates and logs; none answers a gate, cancels or retries a
task, registers a factory or changes this config. Stdout carries protocol messages only; logs go
to stderr. It exits when the client closes its stdin.

### `ofs score <task> [--scorer <name>] [--factory F] [--ignore-sampling] [--force] [--json]`

Runs the factory's scorers (LLM judges) on a finished task and records each result in the event
log. Every score is marked `unvalidated` until the scorer has an agreement record. See
[`measure.md`](measure.md).

`ofs score agreement <scorer> --labels <file>` compares the judge's labels with labels a person
wrote (a YAML or JSON file mapping task ids to labels) and stores the agreement rate.

### `ofs bench <suite> [--configuration <name> ...] [--task <slug> ...] [--trials N] [--json] [--out <file.md>] [--keep-workspaces] [--factory F]`

Runs a benchmark suite of the factory: every configuration on every task, each trial in a clean
worktree at the task's pinned commits. The outcome comes from the task's check commands; the
judge's verdict is reported separately. Prints a comparison of the configurations and stores it.
Benchmark trials never appear in `ofs tasks` or `ofs inbox`.

`ofs bench report <run-id> [--json] [--out <file.md>]` prints a stored report again.

