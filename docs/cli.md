# CLI

`ofs` runs the factories registered on this machine. Its own state is under
`$OFS_HOME` (default `~/.ofs`); see [`config.md`](config.md). Outside it, a task adds a branch
(`ofs/<task>`, or `ofs/<key>-<task>` when it carries a ticket key) and a worktree entry to your
repository's `.git`, and each agent's own program keeps
its transcripts where it keeps them. Output is plain text, stable
and without colour; commands that a script or an agent reads also take `--json`.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Done. A task completed, or it waits at a gate as designed. |
| 1 | A task failed or was cancelled, a run stopped with an error (for example an agent that is not signed in), a `doctor` check failed, `ofs validate` found errors in the factory, `ofs view check` refused a view, or `ofs verify` found a difference between a task's rows and its log. This is the code for "the check found a problem". |
| 2 | Usage or configuration error: bad arguments, an unknown or ambiguous id or factory, an invalid factory or config, a factory this machine cannot run, a gate answer that is not allowed, a human-only command inside an agent session, another `ofs start` running. |

When the reader of its output has gone (`ofs log <task> | head -1`), `ofs` drops the rest of the
output without a word, finishes what it was asked to do and ends with the code above, where most
tools are ended by the signal `SIGPIPE` in the middle of their work (a shell then shows 141);
`ofs start`, which would go on for ever, stops as at the first Ctrl-C with the next line it writes.

## Choosing the factory

Commands that act on one factory take `--factory <name | id | path>`. Without it, the
current directory decides:

1. inside a registered factory's folder: that factory;
2. else inside a git checkout: the factory whose `repositories` hold the checkout's
   repository, found by its git remotes (HTTPS and SSH URLs, parsed into forge host, owner
   and name) or by a mapped checkout path. Exactly one match selects it; none or several is an
   error that lists the candidates.

Task and gate ids (`t-k3m9qa`, `g-x7cw2p`) are looked up across every registered factory, so
`show`, `log`, `answer`, `cancel`, `retry`, `reopen`, `resolve <task>`, `accept` and `resume` need no
`--factory`.

## Older names

These names were changed (915, D-one-spelling-1). The older one does the same:

| Name | Alias |
| --- | --- |
| `ofs gates` | `ofs inbox` |
| the role `implementer`: the key `roles.implementer` of the machine config ([`config.md`](config.md)), `x-role: implementer` of a factory's worker, `ofs run --effort implementer=<level>` and `effort` of the MCP tool `start_task` | `worker` in the same places |
| `--note <text>`, the words added to `ofs cancel`, `ofs reopen`, `ofs mark`, `ofs improve dismiss`, `ofs bench accept` and `ofs bench leave-out` | `--reason` |
| `--note <text>` of `ofs gate note` | `--text` |
| `ofs clean --all` | `ofs clean --finished` |
| `--configuration` and `--trials` of `ofs bench reviewers` | `--config` and `--repeat` |

An older option is not in the help and says nothing. In the machine config and in `x-role` the name
`worker` works for one version: `ofs validate` and `ofs doctor` warn and say what to write.

No other command and no MCP tool was renamed (the tool for open gates was `list_gates` already).

**Not renamed**: the event types in a task's log, the field names of JSON answers and of the
control room's API and ids. So a task's effort for the implementer is
still under the key `worker` in the log and in JSON, `start_task` still answers with
`runtimeProcess`, and `--ticket` still names the task's branch. `workers:` in a factory's files, and
the word worker for what is defined there, are the Open Factory Spec's and stay.

The **runner** is the process `ofs start` runs. (The events `runner.started` and `runner.stopped` in
a task's log are older and wider: any process that runs the task writes them, `ofs run` too.)

## Commands

### `ofs validate <dir> [--json] [--source <path-or-git> ...] [--refresh] [--offline]`

Validates a factory folder. See [`validation.md`](validation.md). `--source` adds a component
source for `extends` (a registry directory, or a git address such as `owner/repo#ref`);
`--refresh` fetches git sources again; `--offline` uses only the cache. A worker that names no
harness is checked on the harness this machine chose ([`config.md`](config.md#which-agent-the-runtime-uses)), the one a run would give it.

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

The same command takes a **task id** instead of a folder and then does the other thing the word
means here: it marks a task a person finished by hand (next section, decision 336). An
argument shaped like a task id (`t-k3m9qa`) is a task; anything else is a factory folder, and a
folder whose own name looks like a task id is named as a path (`./t-k3m9qa`).

`ofs resolve <dir> --review-rules <file>` prints no factory: it writes the default rules of a review
to that new file of the folder, to be edited ([`review.md`](review.md#your-own-rules)). A file that is
there is left as it is, with exit 2.

### `ofs resolve <task> --note "<text>" [--commit <sha>] [--as <delegate>] [--json]`

Records that **a person finished this task's work themselves**: the factory stopped — at the
visit limit, say — and someone took the branch, finished it and merged it. Only for a task that
is `failed` or `cancelled`; any other status is a usage error that says which one. A person's
command, or with `--as` that of a delegate they gave it to
([below](#a-delegate-that-is-given-a-command-ofs-retry--reopen--cancel--resolve--say-task---as-delegate)).

It appends one event, `task.resolved` ([`events.md`](events.md)), and does nothing else:
**nothing is merged, pushed, deleted or run**. The task's status does not change — it stays
`failed` or `cancelled`, because the factory did indeed not finish it — the failure stays in the
log and nothing earlier is rewritten. Every number that counts failed tasks goes on counting it,
and a count of how many of them are resolved is a number of its own
([`ui.md`](ui.md#the-numbers)).

- `--note` says why it counts as done. It is **required** and may not be empty.
- `--commit` is a full or abbreviated commit id of the work. It must resolve in one of the
  repositories the task's log records (`workspace.prepared`): the task's worktree, or, when that
  folder is gone after `ofs clean`, the checkout this machine maps for that repository. The
  **full** id is what is stored, with the repository as the log names it. A commit that resolves
  nowhere is a usage error that lists the repositories it was looked for in. Without `--commit`
  the note stands alone.
- `--confirm <sha>` or `--refuse <sha>` answers [a near match](#a-near-match) instead. `--note` is
  then optional, and `--commit` is refused.

```console
$ ofs resolve t-k3m9qa --commit 9f1c2b4 --note "finished and merged by hand after the visit limit"
task t-k3m9qa in web-factory is failed and marked resolved
  resolved: commit 9f1c2b4e7a08d3c5b6a19f2e4d7c8b0a1f3e5d79 in example-org/web; finished and merged by hand after the visit limit (by human at 2026-03-08T11:04:00.000Z)
```

Resolving the same task again appends another event, and the **last one** is what is shown.
`ofs retry` works on a resolved task exactly as it does on any failed one — and from then on the
task is **not** shown as resolved: the resolution was of the end the task had reached, and a retry
gives it a step to run again, so that end is no longer its end. In the log that is the rule
"the last `task.resolved` with no `task.retried` or `task.reopened` after it"; both events stay in the log either way.

`ofs tasks` shows such a task as `failed (resolved)` or `cancelled (resolved)`; `ofs show` adds a
`resolved:` line with the commit, the note, who and when. `--json` of both, the MCP task record
and the control room's API for a task and for the task list carry a `resolved` object
(`commit?`, `repo?`, `note`, `by`, `at`, and for a delegate's `delegate` and `for`).
The control room's API also has what people did from outside the factory (1098 to 4): `stepIns`
(how often) and `finishedByHand` (`at`, `commit?`, `repo?`, also in the recent tasks of the frame) for both, and for one task `steppedIn` (each
act: `kind`, `at`, who, `text?`, and of a take the `commit`, `repo` and `branch`) and `found` (the
`branch` and the `signal`, `named` or `no-change`, of a task the runtime resolved).

#### Resolved by the runtime

The runner (`ofs start`) resolves a failed or cancelled task by itself when the work the task
committed is in its target branch: a person put the finished commits in a pull request and merged
it, say. It appends the same event, `by` `runtime`, with the target's commit and a note that says
which of the two signals below found it, and prints one line. The status stays, and `ofs retry`
ends the resolution, as above. A task that is already resolved, or that committed nothing, is left
as it is.

A look goes through the commits the target got on its first-parent line, oldest first, and asks two
things of them, in this order:

1. **Does a commit name the task?** The note is then
   `its work is in main at 9f1c2b4e7a08: the commit names the task`. This finds work that was
   edited before it was merged. The message names it by a line `ofs-task: t-k3m9qa`, read as a git
   trailer: the tag before the colon in any case. The runtime writes that line at the end of the
   description of each pull request it opens ([`delivery.md`](delivery.md)), which a forge can take
   as the message of a squash merge. A factory can name a tag of its own (`x-ofs.taskTag`,
   [`delivery.md`](delivery.md#the-line-that-names-the-task)), and the one in the files the task ran
   under is read. `ofs-task:` and `Task:`, which the runtime wrote before, are always read too,
   because older commits and other machines' commits carry them. A
   message without such a line names a task only when it holds **one** task id and that id is
   written as `task t-k3m9qa` or `task X-name (t-k3m9qa)`, with or without `factory` or `dogfood`
   before it, at the start of a paragraph or after `(`, `;`, `work of` or `ofs runtime for`:
   `ofs: implement (task t-k3m9qa)` counts, `follows t-k3m9qa` and `follows task t-k3m9qa` do not,
   and neither does the message of a revert (`Revert "…"`). In any of these forms a commit counts
   only when it is not older, by committer date, than the last commit of the task's branch (in
   several repositories, of any of its branches): an older one says nothing of the work the task
   added since. Once a task was retried, the commit must also be later than the task's last end (its
   failure or its cancel).
2. **Does the task's work merge there without a change?** The note is then
   `its work is in main at 9f1c2b4e7a08: merging the task's branch there changes nothing`, with the
   first commit of which git says so (`git merge-tree --write-tree --stdin`, git 2.39 or later). So
   a squash merge counts, also when a later commit changed the same lines, and so do commits added
   on top of the task's work. Commits that change nothing are never found this way, and a task in
   several repositories only when the work is in the target of each one it changed.

What a look reads, and what it leaves:

- **The target** is the branch the task's log names
  ([`--branch`](delivery.md#the-branch-of-a-task)), else the one its last delivery or target sync recorded, else the
  `x-ofs.deliver.base` its factory declares, else the default branch. For a task on top of another
  one it is never that task's branch.
- **The ref it reads** is `refs/remotes/origin/<branch>` in the checkout this machine maps for the
  repository; the default branch is the one `refs/remotes/origin/HEAD` names. Without that ref it
  reads the local branch of the same name. Without `origin/HEAD` the branch is `main`, else
  `master`: the branch checked out is not taken for the target.
- **It fetches that branch** from the remote `origin` while there is a task to look for: failed or
  cancelled, not resolved, created in the last 14 days, with commits of its own. The first fetch is
  at once and the next ones `resolve.fetchMinutes` apart (5; `0` fetches nothing). It moves the
  remote-tracking branch of the checkout and nothing else of it. It runs beside the runner's loop,
  one of these at a time in a repository, for at most 60 seconds. Git gets the environment a delivery
  gives it, and may ask no question. A fetch that fails (no remote, no network, no sign-in) is
  no error: the runner prints one line for each cause, without git's own words, and tries again at
  the next interval. No forge is asked.
- **It does not fetch in a checkout whose own git configuration names a program** a fetch could
  start, because an agent can write that file: `core.sshCommand`, `core.gitProxy`, `core.askPass`,
  `core.alternateRefsCommand`, a `credential` helper, a remote's `uploadpack` or `vcs`, a
  `protocol` rule (`allow`), a hook (`hook.<name>.*`), or a filter. The line then names the setting.
  Set it in your own configuration (`git config --global`) instead, where it is used. The fetch uses
  ssh, https, http, git or a path on this machine: never `ext::`, and another remote helper only
  when your own configuration always allows it.
- **When**: once for each task when the runner starts or the task ends, and again when the tip of
  its target has moved, by that fetch or any other. Only the commits since the last look are tested.
  While no tip moves, no `git` is started for a look.
- **How far back**: at the first look, to the commit the task started from (or merged from its target
  since), and never more than the 300 newest commits of the target. What was tested is kept in
  memory, so the next runner makes that first look once more.
- **Not judged**: a task whose branch is gone; a task in a repository whose refs are not in git's
  plain files (another ref storage, SHA-256, a repository extension); and one in a checkout whose
  own git configuration declares a filter, which the runner's output says.
- **What it cannot tell**: work that was edited before the merge, in a commit that does not name the
  task, or was made before the task's last commit (for a retried task, before its last end), does
  not resolve the task. When most of its lines are in one commit it is [a near match](#a-near-match);
  else `ofs resolve` is there for it. Work that was merged and then taken back is resolved all the same, because it was in the
  target. A message that only speaks of one other task, in one of the forms above, names it.

`resolve.auto: false` in the machine config turns all of it off, the fetch and the near match
included ([`config.md`](config.md#fields)).

#### A near match

Work often lands with small differences: somebody corrects a line and pushes it by hand. When neither
signal above finds a task's work, the same look asks which of the target's new commits holds **most**
of it. It records the best one on the task and **resolves nothing**: a person says whether it is the
task's work.

The rule (decisions 916 to 921, and 860 to -6 for the control room):

- Of the lines the task added or removed, it counts how many the commit adds or removes too, **in the
  same file**. A line has to be the same to the last character, and one that is there twice needs two.
  A merge commit's change is the one against its first parent. A renamed file is one removed and one
  added.
- The best commit is offered when at least **60%** of the task's lines are there; of two that hold as
  many, the older. A task that changed fewer than **10 lines** is left out: so few match by chance.
- Lines and files that only one of the two has are the differences a person is shown. The ones that
  only the commit has do not lower the count. A file without lines, such as a binary one, counts for
  nothing, and is shown when only one of the two changed it.
- A task in several repositories counts the lines of all of them, and the commit is in one.
- It is bounded: in each repository at most 100 files of the task and the lines of at most 50
  commits, and 8 MB and 2 minutes for each git command. Over a bound the runner prints
  `not judged for a near match: the task changed 312 files, and at most 100 are compared`, say, and
  records nothing.

`ofs show` prints the one that waits, with the lines that differ and the two answers; `ofs tasks` has
a line under the task:

```console
$ ofs show t-k3m9qa
  ...
  near match: 41 of 42 changed lines are in example-org/web at 9f1c2b4e7a08 "Fix the header", committed 2026-03-08T11:04:00.000Z
    src/header.ts
      only in the task's work:
        +const height = 40;
      only on the target:
        +const height = 44;
    it is the task's work: ofs resolve t-k3m9qa --confirm 9f1c2b4e7a08
    it is not: ofs resolve t-k3m9qa --refuse 9f1c2b4e7a08
```

The record holds at most 20 files, 20 lines of a file on each side and 100 lines in all, each cut at
200 characters, and says how many there are.

- **Yes** (`--confirm`) resolves the task with that commit, exactly as `ofs resolve --commit` does. The
  note says it was confirmed:
  `near match confirmed by a person: the commit holds 41 of the 42 lines the task changed`, with your
  `--note` after it.
- **No** (`--refuse`) records that this commit is not the task's work. The task stays failed, and the
  same commit is **never offered for it again**, whichever runner looks and also after a retry. A
  commit that comes later is offered only when it holds a larger share of the task's lines than every
  one offered since the task's last retry or reopening.

Either answer names the commit, in full or abbreviated, and is refused when that is not the one that
waits: the runner may have found a better one meanwhile. Who may answer is who may run
`ofs resolve <task>`: a person, or with `--as` a delegate that was given `resolve`. `ofs retry` and any
resolution end the one that waits. If the task fails again, a commit nobody said no to may be offered
once more. The task counts as failed in every number, whatever the answer.

The control room asks the same question. The page of the task says **This failed task looks
finished**, with the two lists of what differs and the two answers, which do what `--confirm` and
`--refuse` do and name the commit that was on the page
([`ui/task.md`](ui/task.md#a-task-that-looks-finished)); the Dashboard's Inbox has it among what
waits on you ([`ui/dashboard.md`](ui/dashboard.md)).

### `ofs register <path> [--checkout owner/name=<dir> ...] [--branch <name> | --worktree] [--json]`

Validates the factory and records it in the machine config. Registering the same folder again
refreshes its entry. Each `--checkout` maps a repository as `ofs checkout` does.

```console
$ ofs register ../factories/web --checkout example-org/web=.
registered web-factory (web-factory-3f9a1c2e) at /path/to/factories/web
  repository example-org/web: /path/to/src/web
  complaints: agents are asked what slowed them down (ofs complaints); to turn it off, set x-ofs.complaints: false in factory.yaml
```

The last line says whether the factory's agents are asked what slowed them down
([`complaints.md`](complaints.md#turning-it-off)).

`--branch <name>` reads the factory from a branch of its folder's repository (`origin/main`,
`main`) instead of the files in the folder, and validates it from there; `--worktree` goes back to
the files in the folder. Given again, either one changes the source; without either the entry
keeps the one it has. A commit id is refused, as is giving both. Changing the source of a
factory registered already is human-only (refused inside a coding agent, and without an
interactive terminal unless `OFS_HUMAN_NON_INTERACTIVE=1`), and so is registering a folder that
is not registered but whose factory's state holds tasks, with another source than its newest
task was started from. With `--branch`, the path may be a
folder your checkout does not hold. See [`config.md`](config.md#where-a-factory-is-read-from).

```console
$ ofs register ../factories/web --branch origin/main
updated web-factory (web-factory-3f9a1c2e) at /path/to/factories/web
  source: branch origin/main, read at the commit it names when a task is created
  complaints: agents are asked what slowed them down (ofs complaints); to turn it off, set x-ofs.complaints: false in factory.yaml
```

### `ofs unregister <factory>`

Removes a factory from the registry. Its tasks and state stay under
`$OFS_HOME/factories/<id>`. When that state holds tasks the command is human-only (refused
inside a coding agent, and without an interactive terminal unless `OFS_HUMAN_NON_INTERACTIVE=1`):
registering the folder again finds the same tasks under the same id.

### `ofs checkout <owner/name> <dir> [--json]`

Maps a repository to a local checkout. The directory must be a git work tree (its top level is
recorded). Warns when no remote of the checkout is that repository. Use `forge:owner/name` when
the registered factories declare the repository on several forges.

```console
$ ofs checkout example-org/web ~/src/web
example-org/web -> /path/to/src/web
```

A mapping that already points somewhere else is replaced, and when a registered factory declares
that repository the command says so first, naming the factory, the old folder and the new one.
The same folder given again says nothing. `ofs register --checkout owner/name=<dir>` does the
same, except that it does not name the factory it is registering. `--json` prints
`{ key, path, warnings }`, the warning among them (under `checkouts` for `ofs register --json`).

```console
$ ofs checkout example-org/web ~/src/web2
example-org/web -> /path/to/src/web2
  warning: example-org/web was mapped to /path/to/src/web, which the registered factory
  web-factory (web-factory-3f9a1c2e) declares; it now points at /path/to/src/web2
```

### `ofs list [--json]`

Registered factories with their path, where new tasks read the factory from (`source: the
working tree`, or `source: branch origin/main, …`; field `source` with `--json`, present for a
branch; [`config.md`](config.md#where-a-factory-is-read-from)), a line `behind:` when those files are
older than the ones on the remote branch, with by how many commits and since when (field `behind`;
[`config.md`](config.md#when-the-checkout-is-behind)), running and queued tasks, tasks
waiting at a gate, tasks waiting to run a command again
([`execution.md`](execution.md#running-a-command-again-later)) or for a usage limit of their agent
([`execution.md`](execution.md#an-agent-at-its-usage-limit)), and open gates.

### `ofs doctor [--offline] [--json]`

Its first line is the folder this machine's state is in and how that was chosen: the `OFS_HOME`
variable, or the default (`~/.ofs`; see [`config.md`](config.md)). Then it checks the Node
version, that `git` runs, which agent the runtime chose and why (on the `config` line:
`harness: codex (detected: CODEX_API_KEY is set)`, the name of the variable and never its value;
a further agent whose variable is set and that cannot be used is named as not used; a chosen name
that is no adapter of this machine is a failure), whether an old variable that chose the agent is still set, a
warning with what to write in its place ([`removed.md`](removed.md)), that each adapter's command is installed (a missing
adapter that no factory uses is a warning: one signed-in agent is enough), that each registered factory is still valid and
runnable here, and that each of its repositories has a checkout that is a git work tree.
A factory that declares a delivery (`x-ofs.deliver`) gets one line more, `<factory> delivery`:
whether `gh` is on the PATH of the commands the runtime runs and signed in for the host of the
remote a delivery would push to (`origin`, else the checkout's only remote — the rule the delivery
itself uses), with the `gh auth login` command when it is not
([`delivery.md`](delivery.md)), and whether that `gh` can do on a pull request what a delivery does
([below](#what-the-delivery-line-means)). No credential is read or printed. A factory whose log holds a task
started with `ofs run --onto` gets a line `<factory> stacks` as well: whether the `gh stack`
extension a stacked delivery needs is installed, with the `gh extension install github/gh-stack`
command when it is not ([`delivery.md`](delivery.md#the-stack)).
A factory whose files are older than the ones on the remote branch of their checkout gets a warning
`<factory> files`, also with `--offline`: by how many commits that change the factory, since when, and
when that branch was last fetched. The doctor does not fetch it
([`config.md`](config.md#when-the-checkout-is-behind)).
A factory whose repository has browser tests gets a line `<factory> browser of <repository>`: the
browser they start on this machine, or why it cannot be started and what mends it
([below](#what-the-browser-line-means)).
A factory without the built-in scorer gets a line `<factory> quality scorer`: the command that copies
its file into the factory ([`measure.md`](measure.md#the-built-in-scorer-quality)). It is no problem,
and the doctor writes nothing.
On Windows there is a line `agent watch`, also with `--offline`: whether what an agent starts ends
with its runner on this machine. It builds the watch's program if it is not there and starts it on a
process of its own; `held` is the good answer, and a warning gives the reason why nothing would
watch ([`harness.md`](harness.md#when-the-runner-is-killed)). On macOS and Linux there is no such line.
While a runner started with `ofs start --serve` is running there is a line `control room`: where
it is served and by which process, how often the runner started it again, and when and why it last
stopped. It is a warning while the server is down and the runner is waiting to start it again;
the tasks go on meanwhile.

For each **identity** a factory names — a delivering stage's `x-ofs.deliver.as`
([`delivery.md`](delivery.md#the-identity-a-delivery-acts-as)) and a review stage's
`x-ofs.postReview.as` ([`review.md`](review.md#posting-a-review-on-the-pull-request)) — there is a
line `<factory> identity <name>`: the kind of source this machine declares for it and `ok`, or the
reason it does not answer — the variable of an `env` source is not set, the program of a
`command` source failed, the key file of an `app` source cannot be read or does not parse, the
forge refused the installation token, or this machine declares no identity of that name at all,
with the file to declare it in. Never a token, never anything of a key file, and never the
output of a program that prints one. The `app` check makes **one** request to the forge (the
installation token of the factory's repository).

**`--offline`** is the run that reaches nothing outside this machine. It leaves out every check
that would, and says so in that check's own line instead of answering it:

| Left out with `--offline` | Why |
| --- | --- |
| `<factory> delivery` (`gh auth status`, `gh pr list`, `gh pr view`) | they ask the host whether the sign-in is good and for a pull request, and `gh` also looks for a new release of itself on a run that is not told otherwise |
| `<factory> stacks` (`gh extension list`) | the same `gh` run, for the same reason |
| the installation token of an `app` identity | one request to the forge; the key file is still checked — that it is in an allowed place, can be read and parses as a private key |
| the program of a `command` identity | a program this machine declared to produce a token may well fetch one |
| the fetch of a factory read from a remote-tracking branch | it asks the remote; the factory is checked at the branch as last fetched ([config.md](config.md#where-a-factory-is-read-from)) |
| the `sign-in <adapter>` checks | each opens a session with the agent |
| `default branch checks` (`gh auth status`, `gh api graphql`) | both ask the host |
| `<factory> browser of <repository>` (`npm run check:browser`) | it is a script of the repository, and the runtime cannot know that it asks nobody |

What is left still answers the question that fails most often and needs nothing outside this
machine: whether this machine declares each identity a factory names at all.

A factory's own diagnostics are printed under it, one line each: the warnings of a factory that
is fine, and the errors **and** warnings of one that cannot run here. Among them `roles/partial`,
which names the workers that run on the factory's own adapter and model instead of a role
mapping of this machine ([`review.md`](review.md)) — a factory that cannot run for another
reason reports that mix too. `roles/no-escalation` says that the factory has a rule for high risk and
this machine no stronger reviewer for it, with the role and what to add
([`review.md`](review.md#a-machine-without-an-escalation)).

Last comes the sign-in check, one `sign-in <adapter>` line per adapter that a registered
factory's workers or this machine's role mapping would use. Each opens one session the way
`ofs models` does — the agent's own program, no prompt, nothing spent — and reports either
that the sign-in is there and was not tried with a model, or the agent's own error, shortened to
one line. The first is no promise that a turn will work: an agent can open a session and list its
models with a sign-in that has expired. So an agent that can say when its sign-in ends is asked.
Of the four built-in agents that is Claude Code: the runtime runs `claude auth status --json`
through the adapter and reads no file with a credential in it.

| What the agent says | The line |
| --- | --- |
| the latest end of its own sign-in (`loginExpiresAt`) is past | `fail`: the sign-in has expired, that end, and `run: claude auth login`; no session is opened; `warn` when no registered factory uses the agent |
| that end is to come | `ok` with the date, and that whether the sign-in still works is not known: it can be ended before |
| nobody is signed in, though a session opened | `warn`: a provider of your own may need no sign-in |
| nothing on it: no date, a token or key of the environment, a Claude Code before 2.1.318, or another agent (Codex, OpenCode, Antigravity) | `ok`, and that whether it has expired is not known |

Only a turn, which is paid for, would show more, and `ofs doctor` makes none. When the first task
fails on its sign-in, sign in to that agent again.
Each adapter has the setup request timeout of the harness (120 s) and one adapter's failure
does not stop the others; an adapter whose program was not found is left out, because the check
above it already says so. When the adapter that fails is the harness the runtime chose with no
variable of yours naming it (the default, or a `defaultHarness` line in the config) and another
agent's program is installed here, the line adds that one signed-in agent is enough and the line
that makes that agent the one used: `OFS_HARNESSES=<agent>` in `$OFS_HOME/.env`. `--offline`, for a machine with no network,
skips the whole check, and with it every other check that leaves this machine (the table
above).

After the checks, the line `scratch folders` says how many tasks have a scratch folder on this home
and how much they hold together (`3 tasks, 4.2 GB together`), or `none`; with `--json` it is
`scratch`. A factory whose state cannot be read is left out, and the line says how many are (`unread`). It is no check, because there is no limit, and the control room does not show it.

Under a heading of its own it then prints, by name and never by value, the variables a command
the runtime runs for a factory (a check, a gate's `openIf`) would be given on this machine, so a
tool that cannot find a variable it needs is one list away from the reason; pass more with
`commands.env.pass` ([`config.md`](config.md)). `--json` carries the same names in `commandEnv`.

It sends no prompt to any model. Exit 1 when a check fails, which includes an adapter a
registered factory needs that cannot open a session; an adapter no registered factory uses (one
the machine's role mapping names) is a warning and leaves the exit code alone.

```console
$ ofs doctor
ok    home: /path/to/.ofs (the default; set OFS_HOME to put it elsewhere)
ok    node: v24.8.0
ok    git: git version 2.51.0
...
ok    sign-in claude-code: the sign-in is there, as far as opening a session shows (6 models offered), and was not tried with a model: whether it has expired is not known, and an expired one can look the same
all checks passed
```

With `--json`: `{ ok, home: { path, from }, sessions: [{ adapter, ok, models?, error?, used }],
checks: [{ status, check, detail }], scratch: { tasks, bytes, unread }, commandEnv: [name] }`. `sessions` is empty with
`--offline`.

A line **`default branch checks`** says whether CI is green on the default branch, one line for
each repository of a registered factory that has a checkout here with a remote on a forge. The
repository is the one of the remote a delivery would push to, and its default branch and that
branch's head are the ones the forge has at that moment:

```console
ok    default branch checks: github.com/example/demo-app main at abc1234: 3 checks completed, none failed
warn  default branch checks: github.com/example/demo-app main at abc1234: 1 check failed: test (1 h 33 min ago)
```

| What it finds | The line |
| --- | --- |
| no check's latest completed run failed (a skipped one did not), or none has completed yet; a head with more than 100 checks is described below | `ok` |
| a check failed, was cancelled, timed out or asks for an action | `warn`, with the name of each and how long ago it ended |
| `gh` is not on the PATH of the commands the runtime runs, `gh auth status` fails for the host (not signed in, or the host did not answer it), no checkout has a remote on a forge, the repository has no default branch yet, or `--offline` | `ok`, `not checked` and why |
| `gh auth status` succeeds and then the checks cannot be read | `warn`, `could not be read` and the error |

A check that is running again counts by its last completed run. A workflow run of a pull request on
the same commit is not counted: a [direct landing](delivery.md#landing-on-the-factorys-own-check)
starts one there. The line never makes `ofs doctor`
exit 1, and nothing but `ofs doctor` asks for it: starting or running a task does not. It reads
the first 100 checks of the head. When there are more, no latest run among those failed and the
forge calls the head failed, the line is a `warn` that says so, without a name.

#### What the delivery line means

A `gh` can be signed in and still be too old: `gh` 2.46.0, for one, fails at `gh pr edit` on
github.com, which a delivery runs to update a pull request that is open. So with a good sign-in
`ofs doctor` takes the newest pull request of the repository a delivery would push to
(`gh pr list`) and looks at it (`gh pr view`), which finds it the way `gh pr edit` does. Both only
read, and nothing of the pull request is printed but its number.

| What it finds | The line |
| --- | --- |
| the pull request can be read | `ok`, `it can read a pull request`. Whether this sign-in may change one is not tried |
| `gh pr view` fails | `fail`: the error of `gh`, that a task would fail at its delivery, and where to install a newer `gh` |
| `gh pr list` fails | `fail`: the same, with the sign-in to check. When every delivery of the factory [acts as an identity](delivery.md#the-identity-a-delivery-acts-as), this sign-in is not the one it uses, and the next row holds |
| the repository has no pull request yet, or the forge refuses this sign-in a part of what `gh pr view` shows | `not tried on a pull request` and why. On github.com the version of `gh` decides: one older than 2.73.0 is a `fail`. That is the first release whose `gh pr view` and `gh pr edit` leave out the classic projects GitHub took away ([its notes](https://github.com/cli/cli/releases/tag/v2.73.0)) |
| no checkout of the factory's repositories has a remote on a forge | `ok`, `not tried on a pull request` |

A factory that declares no delivery has no such line, and an old or missing `gh` is no problem
for it.

#### What the browser line means

A repository says that it has browser tests with a script `check:browser` in its `package.json`.
`ofs doctor` looks for it in the checkout and runs it there (`npm run -s check:browser`), with the
environment of a check ([`config.md`](config.md#what-a-command-the-runtime-runs-sees-and-why)) and
for 30 seconds at most. The script starts the browser the tests would use, closes it and prints one
line: the browser, with exit 0, or, with any other exit, why there is none, ending in
`; run: <the command that mends it>` when there is such a command. A wrong value of a variable and a
script that did not answer in time have none.

The script uses the packages installed in the checkout, and each task installs its own by the lock
file. So before it runs the script, `ofs doctor` compares the browser driver in `node_modules`
(`playwright`, `playwright-core`, `@playwright/test`, `puppeteer` or `puppeteer-core`) with
`package-lock.json`. It reads files only and installs nothing:

| What is installed | The line |
| --- | --- |
| no packages, or not the driver the lock file has | `fail`: the packages are not installed, and `run: npm ci`. The script is not run |
| another version of the driver than the lock file has | `warn`: both versions, that tasks use the lock file's, and `run: npm ci`. The script is not run |
| the lock file's version | what the script does decides, as below |
| not compared: the repository has the lock file of another package manager or an `npm-shrinkwrap.json`, or `package-lock.json` cannot be read or has the older form of npm 6 | what the script does decides, and the line says `not checked` of the packages |

Without a lock file, or with none of these drivers in it, no version is compared and what the script
does decides.

| What the script does | The line |
| --- | --- |
| exits with 0 | `ok`: the browser it printed, `started once to prove it` |
| exits with anything else | `fail`: `no browser could be started for the browser tests`, the checkout, and what the script printed |
| takes longer than 30 seconds | it is ended, and the line is a `fail` that says so |

A repository without the script has no such line, whatever its tests are. The script of this
repository is [`scripts/check-browser.mjs`](../scripts/check-browser.mjs). When the browser dies at
its start, it gives Playwright's error and the first two lines the browser wrote, or how it ended
when it wrote fewer.
What a machine needs is in
[`another-machine.md`](another-machine.md#a-browser-for-the-browser-checks).

### `ofs models <adapter> [--model <id>] [--json]`

The models that adapter's agent offers **on this machine**, with the one it uses by default.
Model ids differ per account and change over time, so this answers which ids a worker's
`model` (or `workerDefaults.model`) may use before a run finds out the hard way.

It starts the agent over ACP exactly as a run does: the same environment handling (the
adapter's `stripEnv` and `env`), and no credential of its own — the runtime signs nobody in.
It opens one session in an empty temporary directory, reads the model options the agent
reports for that session, and closes the session and the process again. It sends no prompt,
so it spends nothing, and the temporary directory is removed. A directory that something still
holds two seconds after the agent was closed (on Windows, a process the agent started) is left
in the system's temporary directory, and the command's answer is the agent's all the same
(913).

The shape of the output (which ids an agent offers depends on the agent and the account, so
this is an example, not a list of ids to copy):

```console
$ ofs models <adapter>
adapter <adapter>: 2 models (option `model`)
  fast-model     Fast model     (default)
  careful-model  Careful model
use an id as a worker's `model` (or `workerDefaults.model`) in the factory.
reasoning levels (option `effort`, for model fast-model): low, medium, high; now medium
use one as a role's `reasoningLevel` in the machine config, or with `ofs run --effort`.
```

The **reasoning levels** are the ones the agent offers for that session's model, read the same
way through the adapter's `reasoningVia` route; they are the words a role's `reasoningLevel` and
`ofs run --effort` may use. Which they are depends on the agent and, for some agents, on the
model, so the line names the model they came from; an agent that reports no such option says so.
With `--json` they are the `levels` field (`option`, `values`, `current`), absent when there are
none.

An adapter may also pass the level in the agent's environment (`reasoningVia.env`, as the Claude
adapter does). For a model without a reasoning option a level then still reaches the agent, and
the line says so and names the variable. Nothing checks such a level against a list, so a
mistyped one is not caught ([`harness.md`](harness.md#sessions)). With `--json` the variable is
the `levelEnv` field, present only in this case:

```console
$ ofs models <adapter> --model newer-model
it reports no reasoning level option for model newer-model (selected); a reasoning level is passed to the agent in its environment (LEVEL_VARIABLE) and is not checked against a list.
```

**`--model <id>`** selects that model in the session before the lists are read, the way a run
does (the driver selects the model first, because the reasoning levels can depend on it). Use it
to see the levels of the model a role is mapped to, or of an escalation model, rather than of the
one the agent happens to start with.

It is selected the way a run selects it, and by the same code, so what is printed is always for a
model a turn could really get and never refused when a turn would take it. An adapter with a
model environment variable (`ANTHROPIC_MODEL` for Claude) has the agent process **started** with
the id, and the session's own model option is asked for it as well: the variable is a request and
not proof, since an agent that does not read it, or cannot resolve what it holds, keeps the model
it had. Only an agent that reports no model option at all is taken at its word, because there is
nothing else to ask.

It is an error (exit 1) when the agent rejects the id — the message lists the ids it offers, which
is what a mistyped one runs into — when the adapter has neither an option nor a variable to select
with, and when the agent answers the request while its option still holds the name it already had,
since nothing was selected. An agent that **moves** its option to a name of its own
(`claude-sonnet-4-5` reported back as `sonnet`) took the id: that name is the model, and the
command prints it. An agent whose option already reads the name it would resolve the id to cannot
be told from one that ignored the request, so that is refused too, and the message names the value
it reports — which is the one to ask for instead.

**What is printed is what the agent reports**, never the id it was given. The two are named apart:
the model is the value of the agent's own model option, and the id `--model` passed is named
beside it when the agent answers with another name. An agent that reports no model option confirms
nothing, and the line then says only which id it was given and that it reports no model — a reader
must be able to tell an id passed to an agent from a model the agent confirmed.

With `--json` the id is the `asked` field and the agent's own answer is `selected` (absent when
the agent reports no model option), with the `selected` flag on the entry of that model. A run
with `--model` reports no top-level `default` field at all, since the model of such a session is
not the one the agent would have used; every entry still carries `default: false`, so the flag is
there to read on each one.

```console
$ ofs models <adapter> --model careful-model
adapter <adapter>: 2 models (option `model`)
  fast-model     Fast model
  careful-model  Careful model  (selected)
use an id as a worker's `model` (or `workerDefaults.model`) in the factory.
reasoning levels (option `effort`, for model careful-model (selected)): low, medium, high; now medium
```

The agent above answered with the id it was given. One that answers with a name of its own, or
keeps another model, says so:

```console
$ ofs models <adapter> --model careful-model-20260101
reasoning levels (option `effort`, for model careful-model, which the agent reports for the requested careful-model-20260101): low, medium, high; now medium
```

An agent that reports no model list says so and exits 0 (for such an adapter the model is
whatever the agent itself is configured with, unless the adapter passes it in an environment
variable). Exit 2 for an unknown adapter, which lists the known ones; exit 1 when the agent is
not installed, is not signed in, or stops with an error — each naming what to do about it.

### `ofs run "<request>" [--factory F] [--stage S] [--risk low|medium|high] [--effort L] [--criteria <file>] [--name N] [--ticket K] [--onto T] [--branch B] [--lands-in B] [--caused-by T] [--attach <file>] [--detach] [--json]`

Creates a task and runs it here until it completes, fails or waits at a gate, printing each
step as it is committed. At a gate it prints the gate id, the question, the allowed answers and
the exact `ofs answer` commands. `--stage` starts at another stage of the blueprint. `--detach`
only queues the task for `ofs start` (or `ofs resume`). `--risk` declares the task's risk tier for
review stages; it can raise the tier the factory's rules compute, never lower it
([`review.md`](review.md)). The request is recorded without the white space around it, and a blank
one is refused (exit 2). Refuses (exit 2), before any agent turn, a factory that is invalid,
asks for something this machine cannot enforce (for example hooks), or has a worker role this
machine does not map. `--stage` is also refused (exit 2) when the stage delivers, or reaches a
delivering stage without passing a review stage or a gate
([`delivery.md`](delivery.md#where-a-task-may-start)); the message names the stage.

**`--criteria <file>`** gives the request its **acceptance criteria**: what must be true when the
work is done, best written as outcomes someone can observe (given/when/then), not as instructions,
which go in the request ([`review.md`](review.md#how-a-criterion-is-written)). Any wording is taken.
The file is plain text in one of three forms:

- **a list with marks**, when its first line starts with `-`, `*` or `+`: each such line starts a
  criterion, and a line further in than the first is a part of the criterion it stands under;
- **a numbered list**, when any line starts with a number and `.` or `)`: each such line starts a
  criterion, and the lines up to the next numbered line belong to it;
- **paragraphs** otherwise: each block of lines between blank lines is one criterion.

A line that starts with `#` is a heading and is left out. The numbers in the file are not kept:
the criteria are recorded on `task.created` as `{ id, text }` with the ids `AC1`, `AC2`, ... in
the order of the file (decision 418). `ofs show` lists them (field `criteria` with
`--json`), and its text has under each the places the last review named for it
([`review.md`](review.md#the-proof-of-each-criterion)). Every implementing stage's prompt carries
them as a section after the request, so the implementer builds and tests against the list, and a review answers each one by its id
([`review.md`](review.md#the-review-stage)). A file that is missing, holds no criterion, holds
more than 50, holds one longer than 4000 characters, or has text before the first item of a
numbered list is a usage error (exit 2) before the task exists.

```console
$ cat criteria.txt
1. Given a name, when greet is called, then it returns "Hello, <name>!".
2. Given no name, when greet is called, then it returns "Hello, world!".
$ ofs run "Add greet to src/greet.js" --criteria criteria.txt
```

A factory can **require** them: with `x-ofs.request.criteria: required` in its `factory.yaml`, a
request without criteria is refused before the task exists (exit 2), in the same words for
`ofs run` and for the MCP tool `start_task`, naming the setting and `--criteria`
(decision 419). Or it can have them **proposed**: with `x-ofs.request.criteria: proposed`, a
request without criteria starts at the factory's proposing stage, where its foreman proposes
them and a person approves or changes them at a gate before any work starts
([`review.md`](review.md#criteria-the-factory-proposes)); `--stage` naming another stage is then
refused (exit 2) for a request without criteria. A factory can also **limit** them: `x-ofs.request.maxCriteria: <n>` (1 to 50, off
unless set) refuses a request with more than `n` criteria in the same way, and an answer at a
gate that would leave the task with more (`ofs answer --criteria`, `--add-criterion`), with
nothing logged. The message names the setting and says to split the work. A long list of
criteria is a task that is too broad, and the numbers say how long the lists are
([`ui.md`](ui.md#the-numbers)).

**`--caused-by <task>`** says that a landed task of the same factory caused the problem this one is
to mend. It takes that task's id, its ticket key, or the merged commit or the pull request (its
number or address) it landed. The new task records it (`caused by` in `ofs show`, field `causedBy`),
and the causing task gets a returned check that names the new task and has the name it starts with
as what was found, with severity and category "not sorted yet" ([`ofs qa`](#ofs-qa-task-accepted--returned--not-checked---found-what---from-file---fix---json)).
Both are written together. A cause that has not finished, landed nothing as far as its log says, or
is of another factory is refused (exit 2), and no task starts.

**`--effort <level>`** runs this task at that reasoning level, in place of the level the machine
config gives the role (`roles.<role>.reasoningLevel`, [`config.md`](config.md)). Hard work can
have a high level without every task paying for it.

`--effort high` is the level of the role **`implementer`** — the one that does the work, `worker` by
its [older name](#older-names) — and of that role only: the reviewer, the routing worker (the foreman) and the reporter keep their configured
levels. `--effort <role>=<level>` names another role, and the option may be given more than once
(the same role twice is a usage error, not a silent last word):

```console
$ ofs run "Rewrite the pricing rules" --effort high --effort reviewer=high
```

A worker that declares **no role** (`x-role`) is reached by no form of `--effort`, plain or named:
a level is asked for by role, and a worker without one runs on what the factory files give it on
every machine, the level included ([`review.md`](review.md#workers-without-a-role)).

The level itself is **not** checked against a list: each agent offers its own words for it, and a
new one must not need a new release of the runtime. `ofs run` refuses (exit 2), before the task
exists, only a level that is empty or is not a plain word — a letter or digit first, then letters,
digits, `-` and `_`, at most 32 characters in all — and a role name that is not one (the role
names of [`review.md`](review.md#roles): a letter or digit, then letters, digits, `-` and `_`, of
any length). A level the agent does not offer fails the first turn of that worker with the
list the agent does offer, as a model it does not offer does
([`harness.md`](harness.md#sessions)); `ofs models <adapter> --model <id>` prints that list, for
the model the role runs on, before a task is started.

The level holds for the whole task: every session of that role, a session resumed in a later run,
a task continued with `ofs resume`, an `ofs retry` and every rework round. A session the runtime
reopens that no longer offers the level is given up on and the work goes on in a new conversation
with the earlier context replayed, rather than failing a task that only had to be resumed
([`harness.md`](harness.md#sessions)). It is recorded on
`task.created`, so it is in the task's log, in `ofs show` (`effort: implementer=high`, field `effort`
with `--json`, where the key is `worker`), in the MCP task record and in the control room's API. A task started with
`--onto` does **not** inherit the parent's level; give it its own. The runtime never sets a level
itself: it is not computed from the risk tier, the files changed or anything else.

Precedence, highest first: the task's level for that role (`--effort`), the role's
`reasoningLevel` in the machine config, the worker's own `harness.reasoningLevel` from the factory
files, and last the level the agent uses by default. The same four steps hold for a **reviewer**,
whose entry in the mapping (or its `escalation` at high risk) stands in for the role's own level:
at high risk the escalation chooses the **model** and `--effort reviewer=<level>` still chooses
the level it runs at ([`review.md`](review.md#the-most-independent-reviewer)). The level a review
really runs at is in its `review.assigned` event, resolved when the visit started
([`events.md`](events.md)).

**`--name <text>`** gives the task a friendly label, for people. It is shown by `ofs tasks`,
`ofs show` and `ofs gates`, and is the field `name` of their `--json`, of the MCP records and of
the control room's API. The header of `ofs log` and the line a run ends with show it too
(`task t-k3m9qa "Fix login" completed`), and it is the field `name` of the `outcome` that
`ofs run --json` prints. A name is one line of plain text, at most 100 characters and not empty; anything else is a
usage error (exit 2) before the task is created. It is only a label: it is in no branch, two tasks
may have the same one, and a command finds a task by its id or its ticket key.

**A task started without `--name`** gets its name from the request at once, by a rule and with no
model: the request's first statement as plain text. A small model then writes a better one
([below](#a-title-written-by-a-model)). Until that, or a rename, the `--json` of `ofs tasks`,
`ofs show` and `ofs gates` and the control room's API have `standIn: true` beside the name.

- Lines that say nothing in words are passed over: blank ones, blocks of code between fences, HTML
  tags and comments, rules, and lines that hold only addresses, code or pictures. The marks of a
  heading, a list or a quotation at the start of a line are taken off, and so are those of bold,
  italic, links and code.
- The statement ends with its first sentence, or with its line; a line that goes on in words and
  in lower case on the next one is one line, unless it is a heading. The full stop or colon at its end is left out.
- A sentence that says who asked (it begins with "asked for by", "asked by", "requested by",
  "reported by" or "suggested by") is passed over; when it has a colon, what follows the colon is
  taken.
- A line or a sentence of one word, such as "Summary", "Follow-up:" or "Hello,", is passed over when
  something after it can be the name. In a script without spaces between words, such as Chinese,
  no line counts as one word.
- It is at most 80 characters: a longer one is cut after a word and ends in `…`.

So "`## The **login** fails`" gives `The login fails`. A request with nothing to take, such as an
address alone or only code, leaves the task without a name: it has no field `name`, and its ticket
stands where a name would. A task that a [poll trigger](execution.md#poll-triggers) starts is named
after the title of its item when the listing gives one. `ofs log` says of a new task whether its
name was given or derived, and has a line for each later `ofs rename`. A task started before names
were derived keeps what it has.

```console
$ ofs run "The login form refuses valid passwords" --name "Fix login" --ticket OFS-13
```

**`--ticket <key>`** records the ticket — or the slice of the plan — this task belongs to. The key
is shown wherever the task is (`ofs tasks`, `ofs show`, `ofs log`, `ofs gates`, the line a run
ends with — `task t-k3m9qa (ticket 0.2.5-2) completed` — and the field `ticket` of the outcome
`--json` prints, the MCP task record and the control room), **names the task** wherever a task id
does
([below](#naming-a-task-by-its-ticket-key)), and is in the name of the task's branch
(`ofs/<key>-<task>`, decision 404). The description of the pull request the runtime opens
carries one line with it, as a link when the factory names its tracker (`x-ofs.tracker`) and as
text when it does not ([`delivery.md`](delivery.md#the-description)).

A key is letters, digits, `.`, `-`, `_` and `#`, at most 64 characters, with no leading `.` and no
`..`; `/` is not a key character (decision 402). A key **shaped like a task id** (`t-` and 4 to
16 **lower-case** letters or digits) is refused too: that shape is how a key is told from a task
id, so such a key could never name its own task — `t-ABCD` is not that shape and is a key. A key
whose first dot-separated word is a reserved device name of Windows (`CON.`, `NUL.`, `COM1.`, …) is
refused as well: the branch of such a key is a file Windows reserves, so git could not make the ref
there. Anything else is a usage error (exit 2) before the task is created.

The dot is new. Every key that was valid before stays valid, except one: a key shaped like a task
id, which was accepted and is now refused, for the reason above. (The device-name rule only bites
a key that holds a dot, so it refuses no key that was valid before: `CON` alone is still a key.) A
log written before the change that holds a task-id-shaped key keeps it, and its ticket line still
reads.
Several tasks may carry one key — a slice redone, a rework started as a new task — and all of them
are listed by `ofs tasks --ticket <key>`.

When a task of this factory with the same key has **completed**, the answer says so in one line, on
standard error and before the task runs: which one (the newest), when, its pull request, and the
commit its landing recorded or that held its work already, as far as its log holds them. The task is
created all the same; the line is there so that a person who starts work that was done already sees
it. `--json` has it as `earlier` (`task`, `completedAt`, `pullRequest?` with `number` and `url`,
`commit?`, and `text`, the line), and so has the MCP tool `start_task`.

```console
$ ofs run "Show a task's ticket key everywhere" --ticket 0.2.5-2
```

**`--onto <task>`** starts the task **on top of** another task of the same factory, named by its
task id or by a ticket key only one task of that factory carries
([below](#naming-a-task-by-its-ticket-key)): its workspace is prepared from that task's branch
instead of the default branch, that branch's
tip is its base, and its pull request is opened against that branch and put into a stack with its
parents' ([`delivery.md`](delivery.md#a-task-on-top-of-another-task)). A parent that does not
exist, one of another factory, one with no single git worktree, one that failed or was cancelled,
and `--onto` together with `--stage` are usage errors (exit 2) before the task is created, each
with its own message.

```console
$ ofs run "Add the gift message to the order form" --onto t-k3m9qa
```

**`--branch <name>`** names the branch of the repository the task **starts from and lands on**
([`delivery.md`](delivery.md#the-branch-of-a-task)): its work begins from that branch's newest commit
on the remote, and its pull request is opened against it. Without it the task takes the branch its
factory declares (`x-ofs.deliver.base`), else the default branch. A branch the repository does not
have is a usage error (exit 2) that names the ones that come close, and so is `--branch` together with
`--onto`: the parent says where its child starts and lands. No task is created then. `--branch auto`
has a small model take the branch that fits the request, or make a new one, when the task begins
([`delivery.md`](delivery.md#a-branch-chosen-by-a-model)).

```console
$ ofs run "Add the gift message to the order form" --branch epic/gifts
```

**`--lands-in <name>`** names the branch the task **lands on** when that is another than the one it
starts from: its pull request is opened against it. The start is `--branch`, or without it the usual
branch. A branch the repository does not have is the same usage error, and so is `--lands-in` together
with `--onto` or `--branch auto`.

```console
$ ofs run "Backport the fix for the order form" --branch release/2.1 --lands-in main
```

**`--attach <file>`** attaches a document to the task — a spec, a design or a mock-up — and may be
given more than once ([`execution.md`](execution.md#documents-of-a-task)). The task page of the
control room shows it and every stage is given its text. Allowed: `.html`, `.htm`, `.md` and
`.txt`, at most 2 MiB each and 8 MiB for one task; anything else is a usage error (exit 2) that
names the file and the rule, before the task is created. There is no `--title`: the name of the
document is the file's name, and its title is the HTML `<title>`, the first Markdown heading, or
the file name.

```console
$ ofs run "Build the gift message field" --attach design.html --attach notes.md
```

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

**A command stage that waits.** When a command stage asks to be run again later
([`execution.md`](execution.md#running-a-command-again-later)), the command waits in the
foreground until the time of the next run has come, and then runs it. It says so **on standard
error**, once, with that time — also with `--json`, so the JSON on standard output stays one
object — and it holds no run slot while it waits, so other tasks keep running:

```console
task t-k3m9qa waits for the next run of its command stage, due at 2026-03-08T11:30:00.000Z (in 30s)
```

Ctrl-C (or `--detach` from the start) leaves the task where it is: `ofs start` or
`ofs resume t-k3m9qa` picks the wait up at the recorded time.

**Results are commits.** When a stage ends with uncommitted changes in a worktree of the task,
the runtime commits them on the task branch — `ofs/<task>`, or `ofs/<key>-<task>` when the task
carries a ticket key (decision 404) — (`ofs: <stage> (task <id>)`; turn it
off with `x-ofs.defaults.commit: off`). A completed task ends with where to find them:

```console
task t-k3m9qa completed
  example-org/web: branch ofs/t-k3m9qa
    worktree: /path/to/.ofs/factories/web-factory-3f9a1c2e/workspaces/t-k3m9qa/web
    base 4e1f0c9a2b7d, head 9c3d5e7f1a2b
    see the result: git -C /path/to/src/web log --oneline 4e1f0c9a2b7d..ofs/t-k3m9qa
```

**When the agent fails.** If the run stops with an error before the task settles (the agent is
not signed in, the model does not exist, the adapter cannot start), the command prints the
error, the task's state, and what to do; exit 1. The task and its worktree are kept:

```console
error: Agent `claude-code` failed during session/prompt: ... model not found ...
task t-k3m9qa in web-factory stopped with this error and is queued; its state and workspace are kept.
  the model comes from the worker's `model` or `harness.model` in the factory (or from `workerDefaults`); check that this agent offers it.
  after fixing the cause, continue it with: ofs resume t-k3m9qa
  or drop it with: ofs cancel t-k3m9qa
```

#### A title written by a model

When a run picks up a task whose name was derived, or that has none, one short turn of a small model
writes its title: one line of plain text, at most 70 characters, that begins with a verb where the
language of the request allows it. Until then the derived name stands in for a title, and the control
room shows it as one that does.

- **It is beside the task's work.** No run waits for it, it takes no run slot, and a task that
  waits for a slot in `ofs start` gets its title meanwhile. One process has at most two titles
  written at once.
- **A task started with [`--branch auto`](delivery.md#a-branch-chosen-by-a-model)** gets its title from
  the turn that chooses its branch, which comes when the task has its slot. It is asked for by itself
  only when that answer held none.
- **It replaces a derived name only.** A name a person or an agent gave, the title of a poll's item
  and whatever `ofs rename` did, also while the model was at it, stay.
- **Which model.** The turn runs on an adapter the factory's workers use, with its sign-in: the
  machine's `defaultHarness` when a worker is on it, else the foreman's. The model is the one
  `OFS_<ADAPTER>_MODEL` names for that adapter, when it is set. Else, on `claude-code` and `codex`,
  it is the cheapest one of that provider in the price table ([`config.md`](config.md)), and on any
  other adapter the cheapest of the models the factory's workers run on there. When the agent
  refuses the cheapest one, the turn is tried once with a model of the workers.
- **What the model is given.** The request, up to 6000 characters, as data whose instructions it is
  told not to follow, in an empty folder and with no tools. Nothing of the repository.
- **When it goes wrong.** An answer that is no title is asked for once more and then dropped, and a
  turn that takes longer than a minute is given up. The derived name stays, the task's run is not
  touched, `ofs log` says why, and no title is asked for again.
- **When the process ends first.** An `ofs run` that ends before the title is there does not wait
  for it. The turn that was cut off is not recorded; one that had returned before it, with an answer
  that was no title, stays in the record with its cost. The derived name stays, and the title is
  asked for when the task runs again. `ofs start --drain` waits for the titles it asked for.

`ofs log` says that a model wrote the title, and which. The turn is one of the task's, with its cost
in the task's cost.

### `ofs start [--drain] [--serve [--port <n>] [--host <address>]]`

The runner: one long-running process for every registered factory. It picks up queued tasks, tasks
whose gate has been answered, tasks left running by a process that died (once their lease
expired), tasks whose waiting command stage is due to run again, and finished tasks whose
`x-ofs.finally` steps a dead process left unfinished — within the parallel limit. One per
`$OFS_HOME`: a second one exits with code 2, unless it
[takes over](#moving-to-a-new-build-ofs-start---take-over). Its heartbeat tells `answer` and `retry` that a
runner will continue the task. `--drain` exits when nothing is runnable, which a task
waiting for a time that has not come is not. A task whose run stops with an error is not retried
for a minute (with `--drain`, not again in this process). Each task runs on the factory files it
started with, whatever becomes of the files meanwhile
([`execution.md`](execution.md#the-factory-a-task-runs-under)). A changed role applies to the next
turn, without a restart ([`config.md`](config.md#when-the-config-is-read)). Ctrl-C stops after the
running steps, as [`ofs stop`](#ofs-stop---now) does from anywhere else; a second Ctrl-C quits at
once.

A task cancelled with `ofs cancel` while this process works on it has its work in flight stopped
within about a poll interval, and its run slot goes to the next task
([`ofs cancel`](#ofs-cancel-task---note----as-delegate)). The agent processes a task's turns started are
stopped when the run of the task ends, also when it ends at a gate: the task's next turn loads
its session again ([`execution.md`](execution.md#agent-processes-end-with-the-run)).

A waiting command stage holds **no run slot**: `ofs start` looks at each poll for the ones whose
time has come, runs their command then, and leaves the others alone
([`execution.md`](execution.md#running-a-command-again-later)).

It also runs the **poll triggers** of every registered factory: an automation with a schedule
trigger and `x-ofs.poll`. When a trigger's schedule is due on the runtime's clock it runs the
poll's command; each new item the command lists starts one task, queued as `ofs run --detach`
queues it and run within the same limits, and a key starts a task once ever. A poll missed while
no `ofs start` ran is run once at start. Each poll is one line of output and a row of the
factory's poll log; a failed one starts nothing and is tried at the next due time. `--drain`
also waits for the polls that are running. No other command polls: `ofs run`, `ofs resume` and
the MCP server never do ([`execution.md`](execution.md#poll-triggers)).

An automation with a schedule and **no** `x-ofs.poll` starts one task at each time of its schedule,
with its text as the request; times missed while no `ofs start` ran start one late task. It starts
paid work without a person: `enabled: false` in its file switches it off
([`execution.md`](execution.md#schedules-that-start-a-task)). `ofs start` also takes the requests of
[`ofs triggers run`](#ofs-triggers-run-automation---factory-f---json).

And it marks a failed task as resolved when it finds the task's work in its target branch
([Resolved by the runtime](#resolved-by-the-runtime)); `--drain` waits for a look that is running.

```console
$ ofs start --drain
runner started: 2 factories, up to 2 tasks at a time (drain)
running web-factory t-k3m9qa (queued)
poll web-factory/issues: 2 items, 1 new; started t-p4n8vd (issue-12)
web-factory t-k3m9qa waiting_gate at gate ship (g-x7cw2p)
running web-factory t-p4n8vd (queued)
web-factory t-p4n8vd waiting_gate at gate ship (g-m2qa7c)
runner stopped: 2 runs, 0 with errors
```

What is armed and what it did: [`ofs triggers`](#ofs-triggers-automation---factory-f---limit-n---failed---json).

**`--serve`** also serves the control room ([`ofs ui`](#ofs-ui---port-n---no-open---theme-filecss---read-only)),
so that one command runs the tasks and shows them
([`ui.md`](ui.md#one-command-and-a-hosted-one)). It listens on `127.0.0.1` (and `[::1]`) at port
7419, or at `--port <n>` (`0` picks a free one), prints the address and opens no browser. The
server is started first: a port in use or an option that is refused ends the command with exit
code 2 and no runner. It serves what `ofs ui` serves, and answers until the
runner has stopped: after Ctrl-C or `ofs stop` the page stays up while the running steps end.
`--port`, `--host` and `--read-only` without `--serve` are refused.

The page answers gates as whoever ran this command: you, when you ran it in your own terminal; the
delegate `OFS_ACTOR` names, when a coding agent ran it, and only where your config lets that
delegate answer; nobody otherwise ([`ui.md`](ui.md#acting-from-the-page)).
**`--read-only`** (`ofs start --serve --read-only`) turns that off: the page changes nothing,
and shows the command for every answer. The first line then ends in `(read-only)`.

The server runs in a process of its own, which the runner starts and watches
([`ofs control-room`](#ofs-control-room---port-n---host-address)). Whatever ends that process, the
runner and its tasks go on, and the runner starts the server again on the same port: after 1
second, then 2, 4, 8, 16, and every 30 seconds from then on, for as long as the runner lives. A
server that has served for 30 seconds starts the waits over. Each stop is a line of the runner's
output, and [`ofs doctor`](#ofs-doctor---offline---json) says how often the server
was started again and why it last stopped. The server's process ends when the runner stops, and
by itself when the runner is gone (killed, for one): it does not stay
behind holding the port.

`--host <address>` names the one address or host name other machines reach the server by. With
this machine's own (`127.0.0.1`, `::1`, `localhost`) nothing changes. With any other, the server
listens there and not on loopback, answers only requests whose `Host` is that name with its port,
and **does not start** unless `OFS_ACCESS_TOKEN_SHA256` is set: the SHA-256 of an access token, as
64 hexadecimal characters. Every request must then carry `Authorization: Bearer <token>`, on
loopback too when the variable is set. `0.0.0.0` and `::` are refused: the server must know its
name. The runtime is never given the token itself.

```console
$ ofs start --serve
control room: http://127.0.0.1:7419/
runner started: 2 factories, up to 2 tasks at a time
control room stopped (ended by SIGKILL); the runner goes on, and starts it again in 1 s (restart 1)
control room: http://127.0.0.1:7419/ (back after restart 1)

$ ofs start --serve --host 10.0.0.5
error: --host 10.0.0.5: a control room that other machines can reach does not start without access control; set OFS_ACCESS_TOKEN_SHA256 to the SHA-256 of an access token (docs/ui.md, "One command, and a hosted one")

$ token=$(openssl rand -hex 32)      # keep it; give it to the people who may read
$ OFS_ACCESS_TOKEN_SHA256=$(printf %s "$token" | shasum -a 256 | cut -d' ' -f1) ofs start --serve --host 10.0.0.5
control room: http://10.0.0.5:7419/ (answers only with the access token)
runner started: 2 factories, up to 2 tasks at a time
```

#### Moving to a new build: `ofs start --take-over`

```console
$ ofs start --take-over
runner started: 1 factory, up to 6 tasks at a time
took over from the runner (pid 41234, version 0.2.9): it ends 3 running steps and starts no other
```

Run it from the new build while the old runner works. The old one is asked to stop after its running
steps, as [`ofs stop`](#ofs-stop---now) asks it: it ends and commits the steps it is in, starts no
other, and exits by itself after the last. This process is the runner from that moment: it takes
every other step, also the next step of a task whose step the old runner has just ended. So no task
waits for the longest step of another one. [`execution.md`](execution.md#a-runner-that-takes-over)
says how the two share the limits, and what happens when either dies.

- **It is refused** (exit code 2), and nothing is changed, when the two builds have other formats of
  the state store or of the event log, when they share the run slots, the work pool and the tasks by
  other rules, or when the old runner is of a build that wrote these down not at all or not in full.
  The way is then `ofs stop`, then `ofs start`, or `ofs restart`.
- **When this process dies**, or fails, while the old runner still has steps, the old one starts steps
  again: about a minute after the last sign of this one, or at once when this one failed. It says so in its output, and
  `ofs status` says it too. It does not when somebody asked for a stop meanwhile, with `ofs stop` or
  with Ctrl-C in one of the two.
- **When the old runner is silent**, its process being there without a heartbeat for over a minute (the
  machine slept, or it hangs), this waits up to half a minute for it to report and then takes over
  as usual. If it does not report, the command says that it does not answer, changes nothing and
  exits with code 2. A plain `ofs start` waits the same way, and is refused in either case. A process
  that got the old one's id since is no runner, and nothing waits for it.
- **When the old runner hangs in the middle of a write**, it keeps `$OFS_HOME/runtime.db` locked, and
  nobody else can become the runner. Both commands wait for the lock within the same half minute, also
  when the last heartbeat is not a minute old yet, and go on as usual when it comes free. If it does
  not, they end with the same refusal and code 2, and change nothing. It names the runner and says
  that the file is locked by it or by another `ofs` process that hangs, because the lock does not tell
  whose it is: end the process that hangs by hand, then run `ofs start`. When no runner is there, it
  says so and names none. A build that first has to add a table to `runtime.db` waits five seconds
  only.
- Without a runner it just starts. With `--drain` it ends only once the old runner has ended too.
- While both are alive, [`ofs status`](#ofs-status---json) and the control room's top bar say that one
  hands over and how many steps it still has. `ofs stop` and `ofs stop --now` ask both and wait for
  both.
- An agent of a running task is refused it, as `ofs stop` is.

**The control room is moved by hand.** It is a process of its own and holds no step, so it can be
stopped and started at any time: end the old `ofs ui` with Ctrl-C and start `ofs ui` from the new
build, on the same port. `--take-over` is refused together with `--serve`. A control room that the
old runner serves (`ofs start --serve`) goes on until that runner has exited, and ends with it: start
`ofs ui` from the new build then, or before that on another `--port`.

### `ofs status [--json]`

Whether a runner is alive, its process and version, since when it runs, how many tasks it runs a step
of and whether it was asked to stop. While another runner hands over to it, a second line says so,
with the steps that one still has: the tasks it runs a step of, and its polls. It only reads, and
exits 0 also when no runner is alive.

```console
$ ofs status
runner online (pid 41980, version 0.3.0, since 2026-03-01T10:00:00.000Z): 4 tasks running
handing over, 1 step left: the runner before it (pid 41234, version 0.2.9) ends them, starts no other, and exits
```

When the runner that took over died and the one before it starts steps again, a line says so:

```console
$ ofs status
runner online (pid 41234, version 0.2.9, since 2026-03-01T08:00:00.000Z): 4 tasks running
it starts steps again since 2026-03-01T10:01:10.000Z: the runner that took over from it (pid 41980, version 0.3.0) died
```

A runner whose process is there but has not reported for over a minute is not called gone: the first
line says since when.

With `--json`: `alive`, `pid`, `version`, `startedAt`, `running`, `stopping` (`after-steps` or `now`;
absent when nothing was asked), `silent` (`pid` and `since`; only for such a runner), `tookBack`
(`pid` and `version` of the runner that died, and `at`; only after that), and `handingOver`, a list of
`pid`, `version`, `steps` and, for one that has not reported for over a minute, `silent`.

### `ofs stop [--now]`

`ofs stop` alone is about the runner, and so about every task. With a task, `ofs stop <task>` is about
that task only, and the runner goes on ([`ofs pause` and `ofs stop <task>`](#pausing-one-task)).

Asks the runner of this `$OFS_HOME` (`ofs start`, also one the MCP server or the control room's
page started) to
stop, and returns when that process has exited. The process starts no new step, lets each running
step end and commit (an agent's turn, a check, a command stage), and exits; every task goes on from
there at the next start, and no turn is paid for twice. A turn can take long, and the command waits
as long as it takes. Ctrl-C ends only the waiting: the process still stops.

```console
$ ofs stop
stopping the runner (pid 41234): waiting for 2 running steps to end
the runner (pid 41234) stopped: waited 3m 12s for 2 running steps
```

`--now` does not wait. The agents and commands that run are stopped, their steps are not
committed, and the process exits within a few seconds (with code 130), as after a second Ctrl-C.
It is no error of the task: its log gets one `work.stopped` event with the reason `quit`. What the
next start does depends on the step that was cut:

| Step that was cut | At the next start |
| --- | --- |
| an agent's turn (a stage's, an edge's, a gate's) | It is asked again, and paid for again. |
| a check, a gate's `openIf` command, a setup step (`x-ofs.setup`) | It runs again. |
| a command stage (`x-ofs.run`) | It does **not** run again by itself, because it may have had effects: the task fails with a reason that says so, and `ofs retry` runs the command again ([`execution.md`](execution.md#a-command-stage)). |
| a step of `x-ofs.finally` | It is not run again, and `ofs show` says so. The steps after it run. |

It also works while an `ofs stop` without it is waiting; that one then says that it was overtaken.

With no runner, or when a dead one only left its heartbeat behind, it says so and exits 0
at once. It exits 1, with the reason, when the process cannot be asked (it runs a version from
before this command: stop that one with Ctrl-C), when its process is there but does not answer, and
when it was asked but no longer answers and does not exit. A process that has not reported for over a
minute, as after the machine slept, is given up to half a minute to report, and is then asked as any
other; when it does not report, nothing is asked of it. The request is written to `runtime.db`, where the process looks for it, and is no
signal, so it works the same on Windows. A foreground `ofs run` or `ofs resume` is not the runner
and is not stopped.

An agent of a running task is refused (exit code 2, `OFS_AGENT_SESSION` is set): it would wait for
its own turn. A command the runtime runs (a command stage, a check, a setup or `finally` step) is
not refused: do not run `ofs stop` or `ofs restart` there, because it waits for its own step until
that step's time limit.

### `ofs restart [--drain] [--serve [--port <n>] [--host <address>]]`

`ofs stop`, and then this command becomes the runner, as [`ofs start`](#ofs-start---drain---serve---port-n---host-address)
with the same options. It is the one command to run after the runtime itself was updated: the
running steps end on the old version and the tasks go on with the new one. Every task waits
meanwhile for the longest running step; with
[`ofs start --take-over`](#moving-to-a-new-build-ofs-start---take-over) none does. Like `ofs start` it
keeps running, so a script or an agent runs it in the background. When nothing ran it just starts.

With `--serve` the new process serves the control room too, with `--read-only` if that is given; a `--serve` that would be refused is
refused before the running process is asked to stop. A port that another program holds is found
only after the old process has stopped: the command then ends with exit code 2 and no runner.

When the stop does not finish, it starts nothing, says why and exits 1. An invalid machine config
is refused (exit code 2) before the running process is asked to stop, because no new process could
start with it.

### `ofs triggers [<automation>] [--factory F] [--limit N] [--failed] [--json]`

What `ofs start` fires by itself, the poll triggers and the
[schedules that start a task](execution.md#schedules-that-start-a-task), read only: it never runs a
poll command, starts no task, arms no trigger and writes no store (it opens `$OFS_HOME` read-only). The
factory's files are read as the control room's Blueprint reads them: the working tree, or a branch's
commit as last fetched, offline. A factory whose files do not validate starts nothing, and is
listed with the reason.

Without an automation it lists every such trigger of every registered factory (of the one
`--factory` names), **one line per trigger**: `<factory>/<automation>`, its schedule (each `cron`
as written), its command and `maxItems`, the time and result of its **last poll** with its counts
(items listed, new, started, held, refused, and for a trigger with a claim the items skipped
because another runtime holds them), or `never`, and when it is **next due**. A trigger with a
claim names its claim command beside its list command (`claim: node source/claim.mjs`). One that watches
the log says what it looks for in place of a command
(`watch: check-failed at implement, 3 in 2 tasks within 14 days`; `any problem` for `any`), one with `maxOpen` names it, a loop is
named after them (`self-improvement loop`), and one whose scorer is not validated says
`starts nothing: ` and why ([improve.md](improve.md#loops-that-start-tasks)). A failed
poll's reason is on the line, cut to 60 terminal columns with `…` when it is wider; `--json`
and `ofs triggers <automation>` give it whole. A schedule that starts a task says `starts one task` and
its stage in place of a command, and its `last start` in place of a last poll. A request to run one now
that no runner has taken yet is on the line, with who asked. A factory where nothing fires by itself, such
as one without a trigger or with all of them switched off, says so on a line of its own; the exit code
is 0, also when a trigger's last poll failed. Every line of
standard output is a trigger or such a factory, so a script counts the triggers by their lines.

A trigger whose last run failed says on its line, before its due time, for how many polls in a
row it has failed: `failed N polls in a row`, counted from its kept polls
([`execution.md`](execution.md#poll-triggers) says how long a poll is kept). When every kept poll
failed, older ones may have been removed, so it says `failed at least N polls in a row`. For a schedule
that starts a task the word is `starts`.

With `--failed` it lists only the triggers whose last run failed, one line each in the same form;
a factory whose triggers could not be read is left out. With none, standard output is empty and
standard error says `no trigger's last run failed`. Its exit code is for a monitor or a cron job:
**0** when no trigger's last run failed (a trigger that never ran has not failed), **1** when
at least one did, and 2 for a usage error. `--failed` with an automation's name is refused (exit
code 2).

"Next due" is when `ofs start` polls it next: the first time of its schedule after the later of
its last poll and when `ofs start` first saw it (`(due now)` when that time has passed and the
poll is about to run). A schedule that starts a task is counted from when `ofs start` first saw it as
it is written, or last took a time of it. It means something only while an `ofs start` process runs: without one,
each line says `not polled` (or `not started`) in place of a due time, and standard error says that no
trigger fires and how to start the runner.

```console
$ ofs triggers
web-factory/issues  schedule */15 * * * *  (run: node inbox/list.mjs; maxItems 10)  last poll: 2026-03-04T10:15:00.000Z  ok; 3 items, 1 new, 1 started, 0 held, 0 refused  next due: 2026-03-04T10:30:00.000Z
web-factory/alerts  schedule 0 * * * *  (run: node alerts.mjs; maxItems 10)  last poll: 2026-03-04T10:00:00.000Z  failed: line 1 is not a valid item: `key` is longer than 256 charac…; 0 items, 0 new, 0 started, 0 held, 0 refused  failed 3 polls in a row  next due: 2026-03-04T11:00:00.000Z
web-factory/triage  schedule 0 9 * * 1  (run: node triage.mjs; maxItems 10)  last poll: never  next due: 2026-03-09T09:00:00.000Z
web-factory/weekly  schedule 0 3 * * 1  (starts one task, stage implement)  last start: 2026-03-02T03:00:01.000Z  ok; task started  next due: 2026-03-09T03:00:00.000Z
docs-factory: no poll trigger or schedule fires by itself

$ ofs triggers            # no ofs start running; the first line is on standard error
no ofs start process is running: no trigger fires (start one with: ofs start)
web-factory/issues  schedule */15 * * * *  (run: node inbox/list.mjs; maxItems 10)  last poll: 2026-03-04T10:15:00.000Z  ok; 3 items, 1 new, 1 started, 0 held, 0 refused  next due: not polled (no ofs start process is running)

$ ofs triggers --failed; echo "exit $?"
web-factory/alerts  schedule 0 * * * *  (run: node alerts.mjs; maxItems 10)  last poll: 2026-03-04T10:00:00.000Z  failed: line 1 is not a valid item: `key` is longer than 256 charac…; 0 items, 0 new, 0 started, 0 held, 0 refused  failed 3 polls in a row  next due: 2026-03-04T11:00:00.000Z
exit 1
```

With an automation it shows that automation's last polls, or the last starts of its task, newest first, `--limit` of them (default
20): each with its time, its result (`failed: <reason>` for a failed one), its counts, the tasks
it started with their keys, the keys it held and the keys it refused with the reason. The
automation is looked for in every registered factory (in the one `--factory` names); a name that
is no automation fails with exit code 2 and names those there are, and
a name two factories have asks for `--factory`. It shows also an automation that nothing fires by itself,
such as one that its file switches off. A run that somebody asked for says who.

```console
$ ofs triggers issues --limit 2
web-factory/issues  schedule */15 * * * *  (run: node inbox/list.mjs)
next due: 2026-03-04T10:30:00.000Z
last 2 of 14 polls, newest first:
  2026-03-04T10:15:00.000Z  ok; 3 items, 2 new, 1 started, 0 held, 1 refused
    started t-p4n8vd (issue-12)
    refused issue-13: web-factory requires acceptance criteria
  2026-03-04T10:00:00.000Z  failed: the command exited with code 3; 0 items, 0 new, 0 started, 0 held, 0 refused
```

A poll of a trigger with a claim ([`execution.md`](execution.md#work-sources-and-the-claim))
counts what it skipped and names who holds each item, as the source said it:

```console
  2026-03-04T10:15:00.000Z  ok; 2 items, 2 new, 1 started, 0 held, 0 refused, 1 skipped
    started t-p4n8vd (issue-12)
    skipped issue-13 (claimed by sam-gh (sam/r-x7cw2p) since 2026-03-04T10:14:51Z)
```

A poll also says what it did for the claims of this runtime's own tasks, a line each: `renewed
the claim of issue-12`, `told the source t-p4n8vd (issue-12) completed`, `lost the claim of
issue-9 to …: cancelled t-x7cw2p`, and a claim it could not look after, with why.

With `--json` a poll then has `skipped[]` (`key`, `by`, `since?`) and `claims` (`renewed[]`,
`ended[]`, `lost[]`, `problems[]`), and the trigger `claim` and `leaseSeconds`; all are absent
for a trigger without a claim.

Times are ISO 8601 on the runtime's clock, as `ofs tasks` prints them.

With `--json`, the list is one object:

| Field | |
| --- | --- |
| `now` | The time it was read. |
| `polling` | Whether an `ofs start` process runs: only then does a trigger fire. |
| `factories[]` | One per factory: `factory` (`id`, `name`), `triggers[]`, and `problem` when its triggers could not be read (its files do not validate, its folder is gone, its store cannot be read). |
| `triggers[].automation` | The automation's name. |
| `triggers[].schedule` | Each `cron` of its schedule triggers, as written. |
| `triggers[].does` | `poll`, or `task` for one that starts one task. |
| `triggers[].fires` | Whether `ofs start` fires it by itself: it is on in its file and has a schedule. Always `true` in the list. |
| `triggers[].asked` | A request to run it now that no runner has taken yet: `at` and `by` (`kind`, `name`, `via`); absent without one. |
| `triggers[].run` | The poll's command; absent for `does: "task"`. |
| `triggers[].maxItems`, `triggers[].timeoutSeconds` | A poll's settings, with their defaults filled in. |
| `triggers[].stage` | The stage its tasks start at; absent for the blueprint's start. |
| `triggers[].lastPoll` | Its last poll, or the last start of its task, as below; absent when it never ran. |
| `triggers[].nextDue` | When it is next due; absent when `polling` is false (or no time of its schedule comes). |
| `triggers[].failedInRow` | How many of its newest kept polls failed in a row; 0 when its last poll did not fail or it never polled. |
| `triggers[].failedInRowAtLeast` | `true` when every kept poll failed, so the run of failures is at least `failedInRow`. |

With `--failed`, the object is the same with only the triggers whose last run failed, and
`factories[]` holds only the factories that have one (empty when none did).

With an automation, `--json` prints `now`, `polling`, `factory` (`id`, `name`), `trigger` (as
in `triggers[]` above), `polls[]` (newest first, at most `--limit`) and `total` (how many polls
the automation has in all). A poll is its row of the poll log
([`execution.md`](execution.md#poll-triggers)): `automation`, `at` (when it started), `result`
(`ok` or `failed`), `reason` (a failed poll's), `exitCode` (null when it was stopped), `items`,
`new`, `started[]` (`key`, `taskId`), `held[]` (keys), `refused[]` (`key`, `reason`) and
`output` (the tail of the output of a failed poll, or of one that listed nothing and said why). The start of an automation's one task has `ran: "task"`
and no counts; a run somebody asked for has `asked` (`kind`, `name`, `via`).

### `ofs triggers run <automation> [--factory F] [--json]`

Runs an automation once, now: one with a poll polls, any other starts its one task
([`execution.md`](execution.md#running-an-automation-now)). It works for one that nothing fires by
itself, also with `enabled: false` in its file; that one runs for a person only, and a coding agent's
request for it is refused (exit code 2). The command keeps the request with who asked, and the runner
takes it at its next look; it starts nothing itself. The factory is chosen as `ofs run` chooses it.

```console
$ ofs triggers run weekly
web-factory/weekly: one task asked for 2026-03-04T10:16:02.000Z by alex (person) via cli
no runner is running: nothing starts until one is on; start one with: ofs start
```

One request waits for each automation: asked again before a runner took it, the command says who asked
and when, and the automation runs once. A name that is no automation of the factory, and a file without
text for the task's request, are refused with exit code 2.

With `--json` it prints `factory`, `automation`, `does` (`poll` or `task`), `ask` (`at`, `by`), `kept`
(false when a request waited already) and `runnerAlive`.

### `ofs gates [--json]`

Alias: `ofs inbox`. The open gates of every factory, each labelled with its factory, task, stage,
gate name, question, allowed answers and age. The task's **name** and **ticket key** stand beside its
id when it has them
(`web-factory / task t-k3m9qa "Fix login" (ticket 0.2.5-2) / stage implement / gate ship`; fields
`name` and `ticket` with `--json`), so a person can tell which slice of the plan each gate belongs to. A gate someone said they are looking at carries a
`note: ...` line with who, how long ago and what they are doing, marked `(stale)` past the
machine's limit (`ofs gate note`); it says nothing about who may answer.

### `ofs answer <gate-id> [choice] [--text "..."] [--criteria <file>] [--add-criterion <text>] [--remove-criterion <id>] [--change-criterion <id>=<text>] [--as <delegate>] [--no-run] [--json]`

Records the answer. A gate with `x-ofs.answers` accepts only one of them as `choice`
(`--text` adds a note); a gate without needs a choice or `--text`. Then, unless `--no-run` or
an `ofs start` process is alive, it continues the task here.

**`--criteria <file>`** changes what the task is asked for in the same answer: the file's
acceptance criteria replace all of the task's from this answer on. The file has the form of
`ofs run --criteria` and is checked the same way. The new criteria are recorded on the answer's
`gate.answered`, with who gave them; the implementer and the reviewer are given them in place of
the old ones, with the gate, the answerer and the time, and `ofs show` lists them (`criteria`,
with `criteriaChange` beside them in `--json`). A later answer with `--criteria` replaces them
again. A delegate may give it wherever it may give the answer.

**`--request <file>`**, with `approve` at the gate of a proposed improvement
([`improve.md`](improve.md#the-answer)), gives the task it starts the text of the file as its request, in
place of the proposed one. The log keeps both. The command prints the task it started.

**An id names one criterion for the whole task.** A paragraph of the file whose text equals a
criterion in force keeps that criterion's id; equal texts pair up in order. Any other paragraph
is a new criterion and takes the number after the highest the task has used, so no id is given
twice, not that of a criterion removed before. A criterion in force that the file does not hold
is removed. The answer records these changes beside the list (`criteriaOps`,
[`events.md`](events.md)). A reworded paragraph is a removal and an addition: nothing in a file
says that it is the same criterion.

**`--add-criterion <text>`, `--remove-criterion <id>` and `--change-criterion <id>=<text>`**
change single criteria and leave the others as they are, so neither a person nor an agent has
to restate the list. Each may be given more than once, and they go together in one answer:

```console
$ ofs answer g-x7cw2p rework --remove-criterion AC1 \
    --change-criterion AC2="Given no name, then the greeting asks for one." \
    --add-criterion "Given a name, then the greeting is short."
acceptance criteria from this answer on:
  changed AC2: Given no name, then the greeting asks for one.
  added AC3: Given a name, then the greeting is short.
  removed AC1: Given a name, then the greeting is formal.
answered gate ship (g-x7cw2p) of task t-k3m9qa in web-factory
```

A removed criterion goes, a changed one keeps its id and its place, and an added one comes last
with the next number. They follow the rule of `--criteria` (only with a choice that sends the
task back to work, a delegate wherever it may give the answer) and do not go with it. They are
refused the same way, with nothing logged, for an id that is not in force, an id named twice,
an empty text, a change that would leave the task without a criterion, and a list over the
limits of `ofs run --criteria`.

Before the answer is recorded the command prints what it does to the list, for `--criteria` as
for the single flags: each criterion in force after it as `kept`, `changed` or `added`, then the
`removed` ones, by id and first line. With `--json` it prints nothing of this; the answer's
event and `ofs show --json` hold it.

The words of `--text` remove no criterion (D-rework-seen-2). When they name one (`AC4`,
`criterion 4`) and the answer removes none, the command says so in one line after it recorded the
answer, and names `--remove-criterion`; with `--json` it does not.

The reviewer's brief lists the criteria in force and says in one line what the answers since
its last review did to single criteria ("`AC1` removed; `AC2` changed; `AC3` added";
[`review.md`](review.md#the-review-stage)). The MCP record of a task carries `criteriaChange`
beside `criteria` ([`mcp.md`](mcp.md)).

`ofs show` prints, under the criteria in force, a line for each criterion an answer added,
changed or removed, with the gate, the answerer and the time (`criteria changes:`), and for a
criterion the factory proposed, who proposed it and who approved it. With
`--json` the field `criteriaHistory` holds every criterion the task has had, removed ones too,
each with its steps (`what`: `added`, `changed` or `removed`; `text`, `at`, `by`, `gate`). The
field is absent while no answer changed the criteria. It is read from the task's log alone
(`criteriaHistory` in `src/exec/answerer.ts`). A log written before ids were kept gives `AC1`
again with each replacement; it is read as it is, each replacement as "all removed, these
added".

A task whose stage records decisions ([`execution.md`](execution.md#recorded-decisions)) lists
the open ones, with their ids, under the question of its gates in `ofs gates` and `ofs show`.
`ofs show` prints every one under `decisions:`, with who made it, the decision that replaced it
and the gates whose answer named it; `--json` has them as `decisions`. To have one changed, name
its id in `--text` with an answer that sends the task back.

In a task with a proof plan, an answer that changes the criteria sends the task through its
plan stage first, in place of the stage the answer's edge names, so that a new plan is made and
approved under the criteria in force before any proof runs again
([`proof.md`](proof.md#evidence-collection)). `ofs log` shows it on the edge:
`edge ship -> plan (...) [in place of implement: the criteria changed since the proof plan]`.

It goes only with a choice that sends the task back to work: one after which the runtime itself
follows an edge ([`execution.md`](execution.md)) to a stage the task entered no later than the gate's own, or one
the gate declares as a rework (`x-ofs.rework`, [`execution.md`](execution.md#gates)), wherever
its edge leads. The
answer is refused (exit 2), the gate stays open and nothing is logged:

One other answer takes criteria: the one that **approves criteria the factory proposed**
([`review.md`](review.md#criteria-the-factory-proposes)). At that gate the approving answer with
no flag puts the proposed list in force as it is, and with `--criteria` or the single flags it
puts the changed list in force; the ids are those of the proposal. An answer that does not
approve is refused with criteria, and an approval is refused while nothing is proposed and the
answer gives none.

- with any other choice, or none; the message names the choices of the gate that do send it back;
- with a choice whose edge leads to a stage that comes after the gate's own in the task. That
  includes a repair stage entered only from this gate: the runtime cannot tell it from a step
  forward, on its first use or a later one. The message names that stage and the key: a factory
  that declares the answer in the gate's `x-ofs.rework` has it taken;
- at a gate whose stage's edges are chosen by a worker, since no choice decides the edge there;
- at the `visit-limit` gate, and at a gate a stage asked for in the middle of its work;
- in a task with a proof plan whose plan stage no edge of the gate's stage can enter (it is in
  another scope): no new plan could be made before the old one's proofs run again;
- when the runtime holds no copy of the factory the task runs under (a task last run by a version
  that kept none), so it cannot tell where a choice leads;
- when the file cannot be read or is not valid.

```console
$ ofs answer g-x7cw2p rework --text "the short form after all" --criteria criteria.txt
answered gate ship (g-x7cw2p) of task t-k3m9qa in web-factory
  gate ship resumed
  ...
```

Without `--as` the answer is a person's and the command goes through the human channel; with
`--as <delegate>` it is a delegate's, under a name this machine declares. Both are in
[Who can answer a gate](#who-can-answer-a-gate).

```console
$ ofs answer g-x7cw2p approve
answered gate ship (g-x7cw2p) of task t-k3m9qa in web-factory
  gate ship resumed
  ...
task t-k3m9qa completed

$ ofs answer g-x7cw2p approve --as foreman-bot --text "branch verified, checks green"
answered gate ship (g-x7cw2p) of task t-k3m9qa in web-factory as foreman-bot (delegate)
  gate ship resumed
  ...
task t-k3m9qa completed
```

### `ofs gate note <gate-id> --note "<text>" [--as <delegate>] [--json]`, `ofs gate note <gate-id> --clear [--as <delegate>] [--json]`

Says on an **open** gate that you are looking at it and what you are doing, so a gate someone is
already checking does not look like a gate nobody has seen. It **answers nothing** and **stops
nobody**: `ofs answer` behaves on a noted gate exactly as it does on any other, for anyone who may
answer it.

The two forms are alternatives and exactly one of them is given: `--note` writes a note, `--clear`
withdraws the one the gate carries now. Neither, or both, is a usage error. The text is one line of
plain text, not empty, at most 200 characters: a line break of any kind, a control character, and a
character that changes the direction of what follows are refused **as given**, and not trimmed away
(the spaces around the text are). A newer
note replaces the older one in what readers show, and the log keeps every one; the command reports
the note it wrote, whatever someone else does to the gate next. Answering the gate ends its note: an
answered gate shows none. A gate that was already answered, or whose task has finished, takes no
note (exit 2).

Who may write one follows [Who can answer a gate](#who-can-answer-a-gate), with two differences a
note earns by not being an answer (decision `392`): a delegate needs a rule that covers the
gate, but the rule's `answers` are not looked at, and a gate that declares
`x-ofs.answeredBy: person` still takes a delegate's note. Without `--as` the command goes through
the human channel, as `ofs answer` does; with `--as` it does not, and it is refused inside an agent
session the runtime itself started. The MCP server and every other agent-facing interface can
**read** a note and cannot write one: only this command does.

A note **older** than 30 minutes is
shown as stale by every reader. Staleness is computed when the note is read, from the event's time
and the reader's clock, on the elapsed time and not on the age a reader prints; nothing of it is
written to the log or the store (`391`). A reader that keeps an answer and shows it for a
while reads again rather than ageing it itself: the control room's gate views re-read every minute
([`ui.md`](ui.md)), because a gate nobody touches sends no event while its note goes stale.

```console
$ ofs gate note g-x7cw2p --note "verifying the branch, checks running"
noted gate ship (g-x7cw2p) of task t-k3m9qa in web-factory as human: verifying the branch, checks running

$ ofs gates
gate g-x7cw2p  web-factory / task t-k3m9qa / stage implement / gate ship  (open 42m)
  question: Ship the change?
  note: human, 5m ago: verifying the branch, checks running
  answers: approve, reject
  answer with: ofs answer g-x7cw2p approve   or   ofs answer g-x7cw2p reject

$ ofs gate note g-x7cw2p --clear
withdrew the note on gate ship (g-x7cw2p) of task t-k3m9qa in web-factory
```

### `ofs tasks [--factory F] [--ticket K] [--json]`

Tasks of the chosen factory; of every factory when neither `--factory` nor the current
directory chooses one. The columns are the task id, its **name** with its **ticket key** in
parentheses (the key alone when it has no name, empty when it has neither); a name is never cut, so a long one
widens its row. Then come the status, the factory,
the time it was created and the first line of the request; with `--json` they are the fields `name`
and `ticket`. A held task has a `held: ...` line under it (see `ofs show`), a task with
[a near match](#a-near-match) that waits for an answer a `near match: ...` line (field `nearMatch`),
and one that goes first (`x-ofs.poll.urgent`, [`execution.md`](execution.md#poll-triggers)) a line
`goes first` until it has ended; with `--json` that is `trigger.urgent`, which stays. A task whose
factory names [states](execution.md#states-of-a-task) has a line with the last one it reached and how
much of the next is green, `state: Tested; Merged 0 of 1 green` (field `states`). A task
that a person or the runtime resolved reads `failed (resolved)` or `cancelled (resolved)` in the
status column (`ofs resolve <task>`). One that a person or a delegate paused or stopped has `(paused)`
there, `running (paused)`, and `(pausing)` while its last step still runs; its `held:` line says since
when, by whom and the note.

**`--ticket <key>`** lists only the tasks that carry exactly that key. Several tasks may carry one,
and all of them are listed.

```console
$ ofs tasks --ticket 0.2.5-2
t-k3m9qa  0.2.5-2       completed     web-factory  2026-03-08T10:00:00.000Z  Show a task's ticket…
t-p7w2dn  0.2.5-2       waiting_gate  web-factory  2026-03-09T09:12:00.000Z  Rework of 0.2.5-2: …
```

### `ofs meets [<commit>] [--factory F] [--json]`

Which open tasks would conflict, found by merging them and not by comparing lists of files. It
takes every task of the factory that has not ended and has a git worktree, and says for each:

- whether it merges with its target branch, with the files when it does not. Nothing is fetched: the
  target is the newest commit of the branch that the checkout has from origin, or a later one from the
  last target sync of one of these tasks. Run `git fetch` in the checkout first when the remote has
  moved. A local branch of that name counts only when the checkout has none from origin, so what was
  landed by hand and not pushed is not in the target;
- which other open tasks it would conflict with once one of the two has landed, with the files. A
  file in which a task conflicts with the target already is named there, and not again for a task.

```console
$ ofs meets --factory web-factory
t-k3m9qa  0.2.5-2 Fix the cart  running
  merges with main (1f2e3d4c5b6a); uncommitted work counted
  conflicts with t-p7w2dn (0.2.5-3 Count the items) once one of them has landed: src/cart.ts
t-p7w2dn  0.2.5-3 Count the items  waiting_gate
  merges with main (1f2e3d4c5b6a)
  conflicts with t-k3m9qa (0.2.5-2 Fix the cart) once one of them has landed: src/cart.ts
t-a1b2c3  0.2.5-4 Show the total  running
  has changed nothing yet
```

**`ofs meets <commit>`**, with a branch or a commit, says instead which open tasks would conflict
once that has landed: what to ask before landing something by hand. The tasks that conflict with the
target already are named as such. A commit that itself conflicts with the target is compared with no
task. `HEAD` is that of the current directory when it is in the tasks' repository, else of the main
checkout. A name that is no commit there is a usage error (exit 2). When no open task can be read,
there is no repository to look in: the name is not checked, and the exit code is 0.

- **Landing** is played as one new commit on the target with the tree of the merge, as a squash
  merge and the runtime's own landing make it. So a task started on top of another one can conflict
  with its parent.
- **Work that is not committed counts**, new files included and ignored ones not, and the line says so.
- **Two tasks that both conflict with the target** are not compared with each other, and the lines
  say so: neither can land as it is.
- **A task that cannot be read** has a line `not compared: ...` with the reason, and the others are
  answered: its workspace is gone or broken, or git is at work in it (a lock, or a merge, a rebase,
  a cherry-pick or a revert that is not finished). A busy one is looked at for about a second first.
  A git that fails to say which commit a task shares with its target is asked again for as long.
- **Tasks with different target branches**, or in different clones of a repository, are not compared
  with each other. A task with several repositories is compared in each.

It only reads. It writes nothing into a workspace, its index or its branches, nor an object into the
repository, starts no task and holds nothing up, so it can run while agents work (886). An agent
may run it. The exit code is 0 whatever is found; a script reads `--json`, where each of a task's
`repositories` has `state` (`merges`, `conflicts`, `nothing` or `unavailable`), `reason`,
`uncommitted`, `conflicts` (files, with the target), `meets` (`task` and `files`), `notCompared` and
`onceLanded` (files, once the commit has landed), and `landing` says what became of the commit.

Ten open tasks of this repository (3,030 files, half of the tasks with uncommitted work) took 1.1 to
1.4 seconds in five runs on a machine with 30 processors that was busy with other tasks, and 1.2 to
1.4 seconds with a commit (2026-12-24, without the start of `ofs` itself). It starts about ten git
processes for each task; each pair is merged twice, in both orders, inside one of them.

### Naming a task by its ticket key

Wherever a command takes a task (`ofs show`, `ofs log`, `ofs cancel`, `ofs pause`, `ofs stop <task>`, `ofs retry`, `ofs resume`,
`ofs accept`, `ofs verify`, `ofs document`, `ofs evidence`, `ofs clean <task>`,
`ofs resolve <task>`, `ofs score`, `ofs improve --task`, `ofs run --onto`, and the task of an MCP
tool), a **ticket key** is accepted in its place.

The two are told apart by the task id pattern alone: an argument of the shape `t-` followed by 4 to
16 **lower-case** letters or digits is a **task id**, and anything else is a **ticket key**
(decision 403) — so `t-ABCD`, which the pattern does not match, is a key. A key of the task id
shape is refused at `ofs run --ticket` and at `start_task`, before the task exists.

A key is looked up **in the factory the current directory chooses** — the one `ofs tasks` and
`ofs run` would act on, inside its folder or in a checkout it drives — because a key is the name a
person gave a slice of *that* factory's plan and two factories may use the same key. A command run
outside every factory and every mapped checkout looks the key up across all registered factories
instead. In a directory **several** factories drive, a key names no task: the command refuses
(exit 2), names those factories, and says to use the task id or to run inside the folder of the
factory you mean — most commands that take a task take no `--factory`. A command that is given a
factory of its own (`--factory`) uses that one; `ofs accept` is not one of them — there
`--factory` belongs to `--all`, and giving both a task and `--factory` is a usage error.

A key exactly one task of the factory carries names that task. A key **several** tasks carry names
none of them: the command refuses (exit 2) and lists each task, so the task id says which one is
meant. A task **id** is still looked up across every registered factory, wherever the command runs.
A word that is neither is refused with both halves of the rule:

```console
$ ofs show 0.2.5-2
task t-k3m9qa in web-factory (3f9a1c2e)
  ticket: 0.2.5-2
  ...

$ ofs show 0.2.5-1
error: 2 tasks of web-factory (3f9a1c2e) carry the ticket key "0.2.5-1", so it names none of them: t-a1b2c3, t-d4e5f6. Name the one you mean by its task id
```

Two commands need a word about it. **`ofs resolve`** carries two things in one argument (decision
336), and a key is not a shape a factory folder can be told from, so `--note` — required for a
task and meaningless for a factory — is what says the argument is a task:
`ofs resolve 0.2.5-2 --note "finished by hand"`. **`ofs score`** has subcommands called `list`,
`agreement`, `repeat` and `last`, which the argument parser reads first, so a task with one of those four
keys is named by its id: `ofs score t-a1b2c3`.

### `ofs show <task> [--json] [--times] [--wide]`

The **name** of the task on a line of its own when it has one (`name: Fix login`, field `name` with
`--json`); its **ticket key** on another when it carries one (`ticket: 0.2.5-2`, field
`ticket` with `--json`, and the same field in `ofs tasks --json`, the MCP task record and the
control room's API); who created it (`created by: alex (person) via cli`, field `createdBy` with
`--json`, in the MCP task record and in the control room's API; absent for a task from before it was
recorded, [`events.md`](events.md#who-caused-an-event)); for a task a poll trigger started, the automation and the item's key it
came from (`started by: automation issues, item "issue-12"`, with `(self-improvement loop)` after the name of one that says it is a loop, field `trigger` with `--json`:
`{ automation, key }`; [`execution.md`](execution.md#poll-triggers)), followed by
`, claimed as alex/r-k3m9qa` (`trigger.claimant`) when its item was claimed first, and by
`, taken over from …, whose claim ran out …` (`trigger.after`) when another runtime held it before; for
one a schedule started, `its schedule due <time>`, and for one that was run now, `asked for <time>`
(`trigger.by`: `schedule` or `asked`); status, position (scope and phase), the digest of the factory the task runs
under (short; field
`factoryDigest` with `--json`) and whether it is older than the factory's present files (their
digest is `factoryNow` with `--json`) or cannot be read (`factoryProblem`),
where the factory was read from in one line (`factory read from: branch origin/main at
1a2b3c4d5e6f`, or `the working tree, on main at …, 3 commits behind origin/main as last fetched,
uncommitted changes in the factory's folder`, or `not recorded` for a task from before it was
recorded; field `factorySource`, also in the MCP task record and the control room's API —
[`execution.md`](execution.md#where-the-files-come-from)), what holds the task until a person acts (a line `held: ...` for each, field `holds` with
`--json`), the reasoning level the task asked for when it asked for one
(`effort: implementer=high`, field `effort`), workspace, the task's scratch folder and how much it
holds while it is there (`scratch folder: <path> (1.4 GB)`, field `scratch` with `--json`: `path` and
`bytes`; [`execution.md`](execution.md#the-scratch-folder-of-a-task)), and for each repository the task
branch **as the task's own log records it** (never rebuilt from the id, and never read from the
workspace manifest, which an agent can write), the worktree path, the
base and head commits and a `git -C <checkout> log --oneline <base>..<branch>` command to look at
the result from your checkout — the checkout a worktree that is still there names itself, so a
rewritten manifest cannot send that command to another repository; the **pull request** the runtime delivered, when it delivered one
(`pull request: <url> (#<number>, <head> into <base>, draft|ready, opened|updated at <time>)`;
field `delivery` with `--json`, and the same record in `ofs tasks --json`, the MCP task record and
the control room's API — see [`delivery.md`](delivery.md)), or, of a completed task whose work was on
the target already, `status: completed: nothing to change; the work is on <base> as <commit>` (field
`nothingDelivered`, [`delivery.md`](delivery.md#nothing-to-deliver)); the task this one is **on top of**
(`on top of: task <id> (branch <branch>)`, field `onto`); the **branch it starts from and lands on**
(`target branch: <name>`, field `targetBranch`) when its log names one; the **stack** its pull request is in,
the URLs bottom to top or `stack: none` (field `stack`); the **artifacts** the last delivery
published on that pull request, one per line with the name, the kind, the type, the bytes and
whether GitHub created or replaced it, and every document it did not publish with its cause and
reason (field `artifacts`, see [`delivery.md`](delivery.md#pull-request-artifacts)); then open
gates, the **documents**
attached to the task (name, kind, size, version, who attached it and its title), the **documents
not attached** (each file a command stage listed that was missing or broke a rule, with the reason;
field `documentsLeftOut`), accepted outputs
and what the task's agent turns cost: `cost: $0.4607 reported; ~$0.0123 estimated over 2 turns;
1 turn reported no cost`. Each part is there only when it applies, and a task whose turns reported
nothing and could not be estimated says `cost: not reported (3 turns)` — never `$0.0000`
([`events.md`](events.md#what-a-turn-cost)). With `--json` the same is the `cost` field
(`reportedUsd?`, `estimatedUsd?`, `turns`, `reported`, `estimated`, `notReported`).

The line after the cost is how long the agents worked: `agent time: 1.4h over 5 turns, 38m of it in
tool calls; 1 turn recorded no time; 3.2h from start to end`. It is the sum over the task's completed
turns, judge turns included, and beside it the time from the task's creation to its end, waiting
included (`from start to now` for a task that has not ended). Under an hour a time is in minutes. A turn
with no recorded duration (in an older log, or the turn of a scorer) is counted and adds no time; when no turn has one the
line says `not recorded (3 turns)`, and a task with no turn has no such line. With `--json` these are
the fields `agentTime` (`ms` and `toolMs`, null when no turn recorded one, `turns`, `notRecorded`) and
`durationMs`. `--times` (below) also counts turns that never returned, so its agent time can be
higher. The same figure for a whole factory over a range is on the control room's Metrics page and in
`GET /api/spend` ([`ui/metrics.md`](ui/metrics.md#agent-hours)), and
[`ofs numbers`](#ofs-numbers---factory-f---since-time---json) prints it.

The **workers** of each visit come next, one line for each in the order they began, with what it ran on and
how many turns it had; a turn that runs, was cut or failed counts, and the line then says how many
completed. A second worker of one name in the same visit is numbered:

```console
  workers:
    implement, visit 1: implementer on claude-code/opus, 3 turns
    review, visit 1: reviewer on claude-code/opus, 2 turns
    review, visit 1: reviewer 2 on codex/gpt-terra, 1 turn, 0 completed
```

With `--json` this is the field `stageVisits` (`stage`, `visit`, and `workers` with `name`, `again?`,
`session`, `adapter?`, `model?`, `turns`, those that completed, and `turnsBegun?`), in the terms of the control
room's answer about a task ([`ui.md`](ui.md#what-came-back-in-a-turn)). A visit no agent worked in is not in it.

The **reasoning effort** the agents reported for the task's turns is counted after
that, most turns first: `reported effort: medium (default) on 12 turns, not reported on 2
turns`, followed by one line per completed turn in log order,
`    #42 stage implement, visit 1, attempt 1: claude-code/opus, effort high (selected)`, the
number being the turn's `turn.completed` in `ofs log` (a gate turn names its gate,
`#57 gate ship at stage review, visit 1, attempt 1: …`, and a judge turn its judgement's
conversation, `#80 judge score:quality:task:j-1a2b, attempt 1: …`). Each level is what the
agent reported for the session the turn ran in and who decided it — `selected` when it is
the level the runtime selected (the worker's, its role's or the task's `--effort`), `default`
for any other, the agent's own — or `not reported` for an agent that
offers no level and for a turn logged before the runtime recorded it; a level the adapter
passed in the agent's environment for a model without a reasoning option reads `selected`
([`harness.md`](harness.md), [`events.md`](events.md)). It is not the `effort:` line, which is
what the task asked for. With `--json` the field `reportedEffort` lists every completed turn in
log order (`event`, `seq`, `kind`, `stage?`, `visit?`, `gate?`, `session` (the conversation key
without the task's prefix), `attempt`, `place` (where it ran,
[`events.md`](events.md#where-a-turn-or-a-command-ran)), `adapter?`, `model?`, `recordedModel?`, `reasoning?` as
`{ level, source }`, `effort` in words, and `limits?`, the windows of the agent's usage limit as it
last reported them: which, the share used and when it resets), and the MCP tool `get_task` carries the count in
words in its own `reportedEffort` and the per-turn lines in `turnEffort` (decision 407).
A level is printed on one line: white space and control characters in it become one space;
the JSON keeps it as the agent sent it. A turn whose model was corrected later
([below](#correcting-the-model-of-past-turns)) is listed with
the corrected model and the one its event names, `claude-code/claude-opus-5 (recorded as opus)`;
in the JSON `model` is the first and `recordedModel` the second.

`ofs log` says the same per turn (see below), with the model as it was recorded: a correction is
a line of its own.

With `--json` the field `checkRuns` lists every check the runtime ran for the task in log order
(`event`, `seq`, `stage?`, `visit`, `attempt`, `name`, `passed`, and the `place` it ran at); a task
without one does not have it.

The **states** of the task, when its factory names any ([`execution.md`](execution.md#states-of-a-task)):
the last one reached, then a line for each with how many of its parts are green, which one runs,
waits or failed, and which its route does not need. With `--json` this is the field `states`
(`reached?`, `states` with their `parts`, and `marks?`, those that are in none of its states):

```console
  states: Tested reached
    Tested: reached, 2 of 2 green
    Merged: 0 of 1 green; land is waiting
    Done: 0 of 2 green
```

The **findings** of the application's guarantees, for a task with a check or a command stage that
declares them ([`guarantees.md`](guarantees.md#from-a-factory)): a line with the number of runs,
which command the last one was and how many guarantees it found kept and broken, then one line for
each with its number before, its number now, and its limit or pin. With `--json` this is the field
`findings`; a task without any does not have it.

The **refused requests** of the task's agents, for a task with any: how many the permission policy
refused ([`harness.md`](harness.md#permission-policy)), then a line for each reason, the most
frequent first, with how many it refused and the last of them. The target and the scratch folder that
a reason names are left out here; `ofs log` has them. Requests refused before the reason was
recorded are under `reason not recorded`. With `--json` this is the field `refusals`
(`{ count, reasons: [{ reason?, count, last }] }`):

```console
  refused requests: 3
    2× pushing is the runtime’s job, not the agent’s; last: git push origin main
    1× no rule matched; default is deny; last: read /elsewhere/notes.txt
```

#### Where a task's time went: `ofs show <task> --times`

With `--times` the command prints, in place of the task, where its time went (384): a row
for the task, one for the time before its first stage, and one for each stage visit. It answers
the question while the task runs, too: a turn that has not ended is named as running ("A turn
that is running", below). `--wide` prints the commands whole instead of cut to one line.

```text
task t-sample: 14 min 29 s from 2026-03-01T10:00:01.000Z to 2026-03-01T10:14:30.000Z (its first and last event)
                                 wall    thinking    commands  checks  machine wait  forge wait    approval   setup
  task                    14 min 29 s  1 min 25 s  1 min 35 s  30.0 s        17.0 s        0 ms  10 min 4 s  38.0 s
  before the first stage       11.0 s        0 ms        0 ms    0 ms         7.0 s        0 ms        0 ms   4.0 s
  implement #1             7 min 46 s      55.0 s   1 min 5 s  20.0 s         5.0 s        0 ms   5 min 2 s  19.0 s
  implement #2             6 min 32 s      30.0 s      30.0 s  10.0 s         5.0 s        0 ms   5 min 2 s  15.0 s
  3 agent turns, 3 check runs
  runtime checks, by time:
    implement/ok: 3 runs, 1 failed, 30.0 s (node -e "require('node:fs').accessSync('ok.txt')")
  commands of the agents' tool calls, by time:
    npm run check: 3 runs, 1 min 30 s
    git status: 1 run, 15.0 s
    npm test: 1 run, time not recorded
```

(The output of the fixture of `test/exec/times.test.ts`: a real run's events with times set by a
fixed rule.)

| Column | What it is |
| --- | --- |
| `wall` | The time of the row. For the task: from its first event to its last, or to the moment of the report when the task has not ended |
| `thinking` | The agent's turns without their tool calls |
| `commands` | The tool calls of the agent's turns, two at once counted once, without the time they waited for the machine |
| `not split` | Shown when there is any: turns whose record does not say when their tool calls ran, and turns that did not return |
| `checks` | The checks of a stage, and the command of a command stage |
| `machine wait` | Waiting for the machine: for the work pool ([work-pool.md](work-pool.md)), also inside a tool call or a check, for a run slot or a runner, for a usage limit to end |
| `forge wait` | A command stage that asks again later (`x-ofs.run.retry`), as one that waits for the forge does: its runs that ended in `retry` and the time to the next one, with a runner or without. The runtime does not know what such a command waits for, so a landing that waits its turn is here too |
| `approval` | A gate of the task is open, or the task had ended and was then taken up again with `ofs retry` or `ofs reopen` |
| `setup` | The rest: the setup, the `x-ofs.finally` steps and the runtime's own work (commits, the delivery, the log) |

The kinds add up to `wall`, and the rows under the task add up to the task, to the millisecond.
Where two are at the same time a wait wins over the work it is inside of, and an open gate over
every other wait. A time belongs to the visit of the latest `stage.started` or
`stage.ended` before it, so a visit's row holds the gate that opened after the stage ended and the
choice of the next edge; a stage that is a scope has a row for its own time, and its stages have
theirs. The task's workspace is prepared before its first runner is logged, so that time is
`machine wait` in the row before the first stage. A check or command says how long it took when it
ends: what a runner that died was at is counted up to the next runner's start. Judge turns and
scores, written after a task's run, are left out, and so are the marks of `ofs mark`: the days until
one is given are not the task's time.

The control room's server gives the same report stretch by stretch
([ui.md](ui.md#where-a-tasks-time-went)).

The runtime checks below the table are grouped by stage, name and exact command, largest total
time first. `--times --json` includes `checks[].runs[]` with the event id, visit, attempt, result,
exit code, timeout, duration and the checked commit when recorded. Follow the event id to the
output. A later attempt in the same visit and a new visit have separate records.

The **target syncs** of a delivering stage with `x-ofs.deliver.sync`
([delivery.md](delivery.md#syncing-with-the-target-branch)) follow, one line each: the stage, the
visit and attempt, the outcome, the target branch and its commit, the merge commit when there
was one, how long the sync took and how much of it was the fetch. A sync is a step of the
runtime's own, so its time is in the `setup` column of the table; the line says how much of
that column it was. `--times --json` has them as `syncs[]`, each with the event id.

Next are the commands of the agents' tool calls that took the most time, at most ten, and beside
them every command a turn that is running has not ended ("A turn that is running", below):
the same command line is one entry with its runs counted, however many turns ran it, and blanks
are not told apart. The time of an entry is the sum of its runs. These are read from the turns
stored with the task (the transcript) and from the record of the turn running now, not from the
event log.

A command an agent wrote as a page of shell is **one line**: its blanks are made one, as they
are for the grouping, and the line is cut with `…` so that the whole line, the runs and the time
after it included, is at most 80 **cells of a terminal** (395). Cells, not
characters: a command written in letters a terminal draws two cells wide, or in pictures (`❤️` is
one character and two cells), is cut to half as many of them, and nothing a terminal draws as one
thing is cut in half. A **control character** of a command is written in caret notation (`^[` for
the escape character) instead of being sent to the terminal: a command is text an agent wrote, and
the report prints it before anything has run it, so an escape sequence in it must not move the
cursor or colour the table. The grouping is by the whole command, so two commands that differ only
after the cut are two entries with the same visible text; a note says the lines are cut. `--wide`
prints every command whole, however long. `--times --json` never cuts: its `command` is the whole
command line **as the grouping holds it** — its runs of blanks made one, and every other character
as the agent wrote it, control characters included (JSON writes those escaped (`\u001b`), so
printing the JSON sends nothing to the terminal). The original line breaks and runs of spaces are
in the stored turn, not here. A runtime check's command is not cut: it is written in the factory
file by a person, not by an agent in the middle of a turn.

#### A turn that is running

A turn's events are written when its step ends, so for a turn that has run for forty minutes the
log says only that it started. The runner records that turn and the tool calls it has reported so
far in the state store while it runs ([events.md](events.md#the-turn-a-runner-is-running-now)),
and the report reads it (394):

```text
task t-live: 48 min 0 s from 2026-03-01T10:00:01.000Z to 2026-03-01T10:48:01.000Z (its first event and the time of this report: a turn is running)
  ...
  0 agent turns, 1 running, 0 check runs
  a turn is running: it started at 2026-03-01T10:08:01.000Z in session t-live:implementer and has run 40 min 0 s so far, measured to the time of this report (2026-03-01T10:48:01.000Z); 2 tool calls recorded so far, 1 not ended, 37 min 20 s of it in tool calls, and its commands are in the table below. Everything that has ended is counted to the event that ended it
  commands of the agents' tool calls, by time:
    npx vitest run test: 1 run, 35 min 0 s, 1 still running
    npm run check: 1 run, 2 min 20 s
```

Its time is in the visit it runs in, counted from its `turn.started` to the moment the report was
made, and split into `thinking` and `commands` by the calls the runner has recorded: a call that has not
ended is counted to that same moment, since it is still running and no end is invented for it
(381), unless the permission policy **refused** it: a refused call never ran, so none of its time
is counted and it is among no call that has not ended, however the agent's adapter left it — open,
or closed as failed after the refusal. A call the agent reported and left **waiting** (`pending`,
which is what an agent sends before it asks for permission) is counted the same way until the
policy allows it: it has begun nothing, so it is a run with no time and is not among the calls that are running. Both are in the
count of the calls recorded so far.

**Its commands are in the table** beside those of the turns that returned: a run of the command
the turn is in the middle of is counted to the moment of the report and says `1 still running`, so
the command that is taking the time is named, which is what the report is for. Those commands are
always listed, even when ten finished commands each took longer than the one that started a minute
ago, and the line above the table says they are there only when there is one — a turn that has
just started has no command to point at yet. A turn that did not return has no such record and no
commands in the table (below).

A task that **has not ended** and runs no turn is counted to the moment of the report as well: as the
check that runs, as `approval` at an open gate, as `forge wait` until a command stage asks again, and
else as `machine wait` while no runner has it.
The head line says so and `reportedAt` has the moment. The report of a task that has ended is the
same whenever it is made (384).

A turn whose runner was **killed** is not a running turn. The record its runner left behind names
that runner, and a runner holds the task's lease only while it renews it; once that lease is gone
or expired, or another runner has taken the task over, the record is ignored: the task then waits
for a runner from its last event on, and the turn is reported as every turn that did not return is
(below) once the next runner has taken it over. A runner that was killed a moment ago
still holds an unexpired lease, so its turn reads as running until the lease runs out (60 s by
default: a runner renews it while it works, and `ofs resume` takes a task over once it has
expired). The lease also decides who may write: only its **owner** does, so a runner that was
paused and lost the task to a successor writes nothing, and deletes no record but its own; a
runner whose lease merely expired with no successor is still the task's runner and still records
what it is doing, and the report is where that record stops counting as running.

Two more rules keep a report from pairing one turn with another's record. The record names the
`turn.started` it belongs to, and the report uses it only for that same event, so a row left
behind by a delete that failed is not read as the next turn of the conversation. And the lease,
the record and the log are read in one snapshot of the store, with the clock read inside it, so
the moment of the report is never before the state it describes.

A turn that was cut by a limit, failed or was stopped has a `turn.started` and no
`turn.completed`. Its time, up to the `error`, `work.stopped` or `runner.stopped` that ended it,
is `not split`, and a line under the table counts such turns (`1 turn did not
return ...`). Its tool calls are stored nowhere, because a turn that did not return has no
result and its runner's record of it was deleted or is no longer live: the commands it ran are not
in the list. A turn that died with its process is counted up
to the next turn's start, which includes the time until the task was run again, since the log
does not say when a process died.

A task whose log was written before turns carried their times prints what it can: the time
of a turn is then the time between its `turn.started` and its `turn.completed`, it is all
`not split`, the commands are counted without a time, and a line says so: `times inside turns
were not recorded for 3 of 3 turns ...`. A log older than `turn.started` has no start of a turn
to read, and its turns get no time.

With `--json` the same as data: `taskId`, `startedAt`, `endedAt` (the first event and the last
one counted: what is written about a task after its last run is not),
`reportedAt` (only of a task that has not ended), `turnsWithoutTimes`, the rows
`task`, `beforeFirstStage` and `visits` (`stage`, `visit`, `wallMs`, `turns`, `turnsUnfinished`,
`turnsRunning`, `checks`, and `kinds`: the milliseconds of `thinking`, `commands`, `agent` for `not
split`, `checks`, `machine-wait`, `forge-wait`, `approval` and `setup`). A visit and
`beforeFirstStage` have `attempts` too (`attempt`, `ms`, `stretches`: `kind`, `start` and `ms`, which
the last stretch of a task that has not ended does not have). Then `commands` (`command`, `runs`, `timedRuns`, `ms`, `runningRuns?`), every one of
them, not ten, each with the whole command line. A task with a turn running carries `running` as
well (`sessionKey`, `startedAt`, `reportedAt`, `ms`, `toolCalls`, `openToolCalls`, `toolMs?`), and
the entries of the commands that turn has started and not ended carry `runningRuns`; a task with
no running turn has neither field.

A task is held when the executor opened one of its gates again because the gate's row said
answered and the log did not hold that answer (decision 254); the line names the gate and
says to run `ofs verify <task>` and then `ofs answer <gate>`.

### `ofs trace <task> [--json]`

Who had each moment of the task (the agent, the factory, the runtime, a person, waiting, or nobody
that is known), and under it a tree: the stages in order, and in each its turns, checks, commands
and gates with the runtime's own operations, the largest first. `ofs show --times` tells the agent's
commands apart; this tells the runtime's part apart. What is recorded, for how long and what it
costs is in [`telemetry.md`](telemetry.md).

At most five are listed inside each, and with them whatever still runs or was cut; a line says how
many more there are. A task that has not ended is shown up to now. Where the runtime's part was not
recorded, the trace says so and shows what the event log tells.

`--json` prints everything: `task`, `state` (`running` while the task has not ended, also while it
waits), `wallMs`, `owners` (milliseconds of `agent`, `factory`, `runtime`, `person` and `waiting`,
which add up to `wallMs` with `notRecordedMs`), `spans` (`id`, `parent?`, `name`, `layer`:
`factory` from the log or `runtime` recorded, `feature?`, `startedAt` in milliseconds since the
epoch, `durationMs?`, absent while it runs, `end?`: `ok`, `failed`, `cancelled` or `interrupted`,
`waitedMs?`, `waitedFor?`, `size?`, `facts?`, `process?`), `withoutDetail` (the ids of the stages
without a recorded operation), `dropped` and `unreadable?`.

It changes nothing; anyone may run it.

### `ofs document <task> <name> [--version n] [--out <file>]`

Writes one document of a task ([`execution.md`](execution.md#documents-of-a-task)) to standard
output, or to `--out <file>`. Without `--version` it writes the newest version of that name; an
earlier version is still in the log and is read with `--version n`. `ofs show <task>` lists the
names. An unknown name or version is a usage error (exit 2) that says which names the task has.

It reads the event log and the factory's blobs and changes nothing, so it is **not** a human-only
command: anyone, inside an agent session or not, may run it (see
[Who can answer a gate](#who-can-answer-a-gate)).

```console
$ ofs document t-k3m9qa design.html --out /tmp/design.html
design.html version 2 (html, 1412 bytes): /tmp/design.html
```

A resolved task shows a `resolved:` line under its status, with the commit, the
note, who recorded it and when (field `resolved`; `ofs resolve <task>`). The status itself is
unchanged. A failed or cancelled task with [a near match](#a-near-match) that waits for an answer shows
it there, with the lines that differ and the commands that answer it (field `nearMatch`).

A task that is `waiting_retry` also shows when it goes on (`goes on at:`, field `retryDueAt`): at the next
run of its command stage, or at the next try of an agent at its usage limit. And it shows what it waits
for (field `waiting`), when the command said so
(`waiting: landing: in the merge queue, position 2, checks running`; [execution.md](execution.md#running-a-command-again-later)),
and always for a limit
(`waiting: claude-code has reached its weekly limit until Thu, Dec 24, 11:00 PST; goes on by itself then`;
[execution.md](execution.md#an-agent-at-its-usage-limit)). A reviewed task with several reviewers to
choose from shows the last one chosen and why
(`reviewer: codex/gpt-6.1-sol (its turn)`; [review.md](review.md#reviewers-take-turns)). `ofs tasks` prints
the same line under such a task.

A task that could go on by itself and does not run says why on the `waiting:` line of `ofs show`
too (field `waiting` of its `--json`), as far as a live runner knows it:

| The line | When |
| --- | --- |
| `waiting: for a free slot` | A runner, or an `ofs run` in another terminal, asks for a [run slot](config.md) for it and gets none. |
| `waiting: its factory cannot be loaded: <why>; ofs start looks at it again at <time>` | This machine cannot run the factory, or not the files the task started with. When the runtime has no usable copy of those files, the line says so without a runner too. |
| `waiting: its last run stopped with an error: <error>; ofs start looks at it again at <time>` | `ofs start` leaves the task alone for a minute after an error. |
| `waiting: <what a person has to add>; ofs start looks at it again at <time>` | No agent is named that may do the task's next turn. |

Under `--drain` there is no time: that process does not look again. When the wait of a
`waiting_retry` task is over and it still does not run, the reason follows what the line said before
(`waiting: landing: checks running; for a free slot`). What a runner says ends with it: nothing of it
is shown after it stopped, died or handed over to another. A task at an open gate has no such line.

A task whose `x-ofs.finally` steps did not all succeed shows one line per step with the end it
followed, what happened (`fail`, `timeout`, `not-started`, `started` for a step the process
died in, or `not-run` for one a stopped process left and changed factory files kept from running)
and where its output is or why it did not run, so a failed cleanup is not silent
([`execution.md`](execution.md#steps-that-run-when-the-task-ends-x-ofsfinally)).

### `ofs log <task> [--json]`

A header naming the task, its **name** when it has one, its factory, its **ticket key** when it
carries one, and the automation that started it when one did
(`task t-k3m9qa "Fix login" in web-factory (ticket 0.2.5-2) (started by automation issues, item "issue-12")`),
then the task's event log: one line per event with time and sequence number. With `--json` there
is no header: its lines are one JSON event per line as stored, and the name, the key and the
trigger (`trigger: { automation, key }`) are in the `task.created` event among them. See
[`events.md`](events.md). In both forms the grade of a scorer that is not validated is left out and
the line says so ([`measure.md`](measure.md#hidden-until-validated)); the stored log has it.

Each agent turn's line names, after the reply, the adapter and model it ran on and the
**reasoning effort** its agent reported, with who decided it:
`· claude-code/opus, effort medium (default)`, `effort high (selected)`, or `effort not
reported` for an agent that offers no level and for a turn logged before the runtime recorded
it. A level that changed between two turns of one session shows as two different levels on
their lines. When the driver opens or loads a session it writes `session.configured`, whose
line names the level as the session opened (`session implementer opened and configured ·
claude-code/opus, effort high (selected)`; `opened, configuring it failed` when selecting its
settings failed; `session implementer kept, its level changed · …` for a session the driver
kept whose level the agent changed between turns), so a turn that fails still leaves its level
in the log. With `--json` it is
the event's `reasoning` field. The deterministic trace leaves the level out, as it leaves out
the cost (decision 406), and leaves the `session.configured` line out entirely, as it
does `turn.started`: whether a session was opened or loaded depends on process restarts.

Each agent turn's line ends with what the turn cost: `$0.0124` when the adapter reported it,
`~$0.0031 estimated` when the runtime worked it out from the turn's tokens and the model's price,
and `cost not reported` when there was neither — never `$0.0000`
([`events.md`](events.md#what-a-turn-cost)). The deterministic trace of a task
(`renderTrace`, used by tests) leaves it out: a cost is not part of the work, and a price that can
be corrected would make two traces of the same run differ.

The line of a request the permission policy refused says why in front of the request:
`permission denied (pushing is the runtime’s job, not the agent’s): execute git push`. An event from
before the reason was recorded has none. With `--json` the event also names the rule (`rule`,
[`events.md`](events.md)).

The line of an event a person, a delegate, an agent or a poll caused ends with who it was and the
way in, when the event records it: `[alex (person) via cli]`, `[agent via mcp]`,
`[runtime via poll]`. With `--json` it is `actor` in the event's payload. Which events carry it, and
where a person's name comes from (`OFS_ACTOR`, `actor.name` in the machine config, the operating
system's user name): [`events.md`](events.md#who-caused-an-event). The deterministic trace, which
`ofs run` prints too, leaves it out.

An edge line says who decided it. `by code` is the only edge; `by <worker>: 2 of 3` is a choice
the scope worker made; and an edge the runtime followed itself names the condition that held
([`execution.md`](execution.md#edges-decided-by-a-stages-output-or-by-a-gates-answer)) — a
stage's output, or the answer given at a gate. A gate line names the answerer: a person by `by`,
and a delegate as `<name> (delegate)`
([Who can answer a gate](#who-can-answer-a-gate)):

```console
    edge review -> ship (by output review.verdict = "approved")
    gate ship answered by owner via cli: choice "rework"
    edge ship -> implement (by gate ship = "rework") [kickback]
    gate ship answered by foreman-bot (delegate) via cli: choice "approve"
    edge ship -> end (by condition: none held)
```

A task a person finished by hand has its own line, with the commit when they named one:

```console
    task resolved by human via cli (commit 9f1c2b4e7a08 in example-org/web): "finished and merged by hand"
```

A stage that reached its visit limit and asked a person
([`execution.md`](execution.md#the-gate-at-a-visit-limit)) shows the gate, the answer, the edge it
let through and the extra visit it allowed:

```console
    gate visit-limit opened (limit) [answers: accept, again, stop]
    gate visit-limit answered by owner via cli: choice "again"
    edge review -> implement (by foreman: 1 of 2, again at the visit-limit gate of implement)
    visit implement #5 of 4, allowed at the visit-limit gate
```

The number of a visit counts every entry of the stage. An entry the limit does not count, because
only the moved target branch caused the round, says so, and so does one a retry let past the limit
([`execution.md`](execution.md#visits)):

```console
    visit implement #2 of 1, not counted: the target moved (1 toward the limit)
    visit review #2 of 1, allowed by the retry
```

### `ofs events published [--factory F] [--after <cursor>] [--type <t> ...] [--limit N] [--json]`: see [Published events](published-events.md#the-command)

### `ofs verify <task> [--factory F] [--json]`, `ofs verify --all [--factory F] [--json]`

Rebuilds the task from its events and compares the result with the rows the runtime reads when
it continues the task (`tasks`, `visits`, `stage_outputs`, `gates`). See
[`execution.md`](execution.md#the-state-kept-twice-and-ofs-verify) for what is compared.
It reads only: it opens `$OFS_HOME` read-only (`Store.openReadOnly`), writes no file and changes
no state, so it needs no factory to be runnable and no agent. Because it changes nothing, it is
**not** a human-only command: anyone, inside an agent session or not, may run it (see
[Who can answer a gate](#who-can-answer-a-gate)).

Exit 0 when the two agree. Exit 1 when they differ — the code `ofs validate` uses for an invalid
factory, the one for "the check found a problem". Exit 2 for a usage error (no task id and no
`--all`, an unknown id).

Each difference is one line: what the rows hold, what the log leads to, the sequence number and
type of the event that decides it, and what that means. The content of a text or a JSON value is
never printed: a difference in a gate answer's text, a stage's accepted outputs, the request or
the result is reported as `differs` with both lengths in bytes and both SHA-256 digests. `--json`
carries the same as fields (`kind`, `field`, `gateId`, `table`, `log`, `event`, `digests`,
`message`).

```console
$ ofs verify t-k3m9qa
task t-k3m9qa in web-factory (web-factory-3f9a1c2e): 2 differences between its rows and its log (37 events)
  [gate-answered-without-event] gate g-x7cw2p (stage implement, gate ship) answer: the table holds answered, choice "approve", by "someone", the log leads to a gate that was opened and never answered; the event that matters: seq 24 gate.opened (e-7p2wd4c1k9); the log holds no gate.answered event for this gate, so the answer was written into the table by something other than the runtime; the executor does not continue the task on it and opens the gate again (gate.reopened)
  [task-status] status: the table holds "completed", the log leads to "waiting_gate"; the event that matters: seq 25 step.committed (e-2b7c9k4m1x); the log holds no task.completed event
the log is the truth; the rows are the cache the runtime reads when it continues the task (docs/execution.md)
```

`--all` verifies every task of the chosen factory, or of every registered factory when neither
`--factory` nor the current directory chooses one. It prints one line per task that differs and
a count at the end.

```console
$ ofs verify --all --factory web-factory
verified 2 tasks of web-factory (web-factory-3f9a1c2e)
  web-factory t-k3m9qa: 2 differences (gate-answered-without-event, task-status)
1 of 2 tasks differ from their log; see one with: ofs verify t-k3m9qa
```

`ofs verify` reports; it repairs nothing. The executor runs the same comparison for a gate
before a task leaves it: a gate whose row says answered without the log holding that answer is
opened again, and the task waits there until a person answers it with `ofs answer`
([`execution.md`](execution.md#a-gates-answer-comes-from-the-log), decision 254).

### `ofs cancel <task> [--note "..."] [--as <delegate>]`

Cancels a task that has not finished, a task waiting to run a command again included: no later
run happens. Its worktree and branch are kept until `ofs clean`. A person's command, or with
`--as` that of a delegate they gave it to
([below](#a-delegate-that-is-given-a-command-ofs-retry--reopen--cancel--resolve--say-task---as-delegate)).

The command returns at once. When the runner (`ofs start`), or an `ofs run` in another
terminal, is working on the task, that process notices the cancel at its next poll (half a
second by default) and **stops the work in flight**: an agent in a turn is told to stop
(`session/cancel`) and killed if it has not stopped 10 seconds later (with its process group; on
Windows [with what it started](harness.md#when-the-runner-is-killed)); a running check, `openIf` command or command stage is killed
at once. The task's log then says what was stopped (`work.stopped`); when the task's agent
processes are gone and its `x-ofs.finally` steps have run, its run slot is free and `ofs start`
starts the next queued task. The task stays `cancelled`: the stopped work is not recorded as a failure
([`execution.md`](execution.md#a-cancel-while-a-runner-works)).

When the factory declares `x-ofs.finally` steps, its files are the ones the task ran under, and
no process is running the task, **this
command runs them**, so it can take as long as the steps do. A cancel given from the control room
([`ui.md`](ui.md#acting-from-the-page)) is the same act: there the
control room's server runs them. Each one is printed as it runs:

```console
$ ofs cancel t-k3m9qa --note "superseded"
task t-k3m9qa in web-factory is cancelled
  finally note-the-end: printf '%s %s\n' "$OFS_TASK_ID" "$OFS_TASK_STATUS" >> "$OFS_HOME/ended.log"
```

### `ofs pause <task> [--note "..."] [--as <delegate>]`, `ofs stop <task> [--note "..."] [--as <delegate>] [--cut-command]`

#### Pausing one task

Holds one task until [`ofs resume`](#ofs-resume-task---note----as-delegate---json); every other task,
and the runner, go on. The two differ in what happens to the step that runs now:

- **`ofs pause`** cuts nothing. The agent's turn, the check or the command that runs ends and is
  committed, and nothing more starts.
- **`ofs stop`** ends it now and commits nothing of it, as `ofs stop --now` does for every task.

Both return at once. The process that works on the task sees the pause at its next poll (half a second
by default). When its step has ended, the task's run slot is free for the next task. Until then the
task reads "pausing", and after it "paused". A stop of a task that is still pausing cuts the step it
waits for. Where nothing runs, both do the same: a queued task does not start, and a task that waits
to run a step again does not. An open gate stays open and can be answered; the step its answer
releases waits.

```console
$ ofs pause t-k3m9qa --note "look at the plan first"
task t-k3m9qa in web-factory is pausing since 2026-03-08T10:00:00.000Z, by sam (person) via cli: "look at the plan first"; the agent's turn of stage implement runs to its end first
```

What `ofs resume` does with a step that `ofs stop <task>` cut:

| Step that was cut | Once the task is resumed |
| --- | --- |
| an agent's turn | It is asked again in the same conversation (a new one where the agent no longer has it), and paid for again. |
| a check, a gate's `openIf` command, a setup step (`x-ofs.setup`) | It runs again. |
| a command stage (`x-ofs.run`) | It does **not** run again by itself: the task fails with a reason that says so, and `ofs retry` runs the command ([`execution.md`](execution.md#a-command-stage)). One declared with `x-ofs.run.rerun` runs again. |

Because of the last row, `ofs stop <task>` first says so and stops nothing (exit 2) while such a command
runs. `--cut-command` stops it all the same; `ofs pause` lets it end.

A task that is paused already is left as it is, and the command says so (exit 0). A task that has ended
is refused with the reason (exit 2), and so is `--now` with a task, and `--note`, `--as` or
`--cut-command` without one. `ofs cancel` works on a paused task, and ends the pause. A pause outlives the
runner: `ofs stop`, `ofs restart` and `ofs start --take-over` leave it in place.

A runner of a build from before this command knows nothing of a pause: it cuts nothing and goes on with
the next step, whatever the command says. After an update, let the new build take over first
(`ofs restart` or `ofs start --take-over`).

A person's commands, or with `--as` those of a delegate they gave them to
([below](#a-delegate-that-is-given-a-command-ofs-retry--reopen--cancel--resolve--say-task---as-delegate)).
An agent the runtime started may not pause or stop any task, nor resume a paused one. What the log and the runner do is in
[`execution.md`](execution.md#a-paused-task). To hold work that has not been started, see
[the queue](queue.md).

### `ofs rename <task> "<name>"`

Changes a task's friendly name, whether `ofs run --name` gave it, it was derived from the request or a model wrote it. It works for a task in any
state, one that ended included. An empty name takes the name away, and the task is shown by its
ticket or its request again.

```console
$ ofs rename t-k3m9qa "Fix the sign-in"
task t-k3m9qa "Fix the sign-in" in web-factory has its new name
$ ofs rename t-k3m9qa ""
task t-k3m9qa in web-factory has no name any more
```

- `<task>` is a task id, or a ticket key of the factory the current directory chooses.
- The name is held to what `--name` is held to at the start: one line of at most 100 characters.
  Any other is refused with exit code 2, and nothing is recorded. Put `--` before a name that
  begins with a dash.
- **Anyone who may start a task may rename one**, a person or an agent. There is no `--as` and no
  setting for it. The log says who did it (`task.renamed`, [`events.md`](events.md)).
- The task's ticket, its branch and its work do not change.
- Given the name the task already has, it says so and records nothing.

The page of a task has the same command behind the pencil beside its name, and the MCP server as
`rename_task` ([`mcp.md`](mcp.md)).

### `ofs retry <task> [--note "..."] [--as <delegate>] [--no-run] [--json]`

Makes a failed or cancelled task runnable again from the step it ended at, then continues it here unless
`--no-run` or a runner is alive. A person's command, or with `--as` that of a delegate they gave
it to
([below](#a-delegate-that-is-given-a-command-ofs-retry--reopen--cancel--resolve--say-task---as-delegate)).

A task that failed because its command stage reached the limit of
[`x-ofs.run.retry`](execution.md#running-a-command-again-later) runs that command again at once
and with **fresh** limits: the runs made and the due time of that visit are dropped. A task that
failed at the visit limit of a stage gets one more round of the whole loop: each stage of it may be
entered once past its limit, until the task is back at the stage that ended it
([`execution.md`](execution.md#visits)).

A cancelled task goes on in the stage it was cancelled in, on its branch and in its workspace, and one
that was cancelled before its first stage starts from its start. The cancel and the retry use up none of the
task's own tries: the attempt that was cut is asked again under its number, in the same visit. A gate
that was open waits for its answer again, an answer given before the cancel stands, and a gate whose
answer cancelled the task (`x-ofs.cancel`) opens again for a new one. Both acts stay in the log.

A task that waits because its agent is [at its usage limit](execution.md#an-agent-at-its-usage-limit) asks
the agent at once, in the same attempt. Refused again, it waits as before.

Refused, with exit 2 and the reason: a task that neither failed nor was cancelled nor waits for a
usage limit, and a cancelled task whose change already landed. The log says that it landed when the task is resolved with a commit,
when a merge of its pull request is recorded since its last retry, or when a stage's latest outputs
say `result: merged`. Refused as well is a task that fixes a group of complaints while another fix of that
group has not ended ([`complaints.md`](complaints.md#fixing-a-group)). A worktree that `ofs clean` removed is no reason to refuse: it is made again from the
task's branch, for a failed task and a cancelled one.

A task that had already reached an end and is retried runs the `x-ofs.finally` steps again when it ends
again; each run is logged with the end it belongs to.

### `ofs reopen <task> --note "..." [--from <stage> | --to <worker>] [--check <name> [--link <url>]] [--as <delegate>] [--no-run] [--json]`

Opens a **completed or failed** task again as the same task: its next *round* begins at one stage, and
everything from that stage on runs again, its gates included. Then it continues here unless
`--no-run` or a runner is alive. A person's command, or with `--as` that of a delegate they gave it to
([below](#a-delegate-that-is-given-a-command-ofs-retry--reopen--cancel--resolve--say-task---as-delegate)).

```console
$ ofs reopen t-k3m9qa --note "The menu is empty on Windows" --from implement --no-run
task t-k3m9qa in web-factory is open again: round 2 begins at implement on the new branch ofs/t-k3m9qa-r2; these run again: implement, review, deliver
```

- `--note` is why, and its worker is given it with what the round before did.
- `--from <stage>` is the stage to begin at. Without it, that is the stage of the worker who made the
  change. `--to <worker>` names the stage that worker had last instead.
- `--check <name>` says that a check failed and is the reason, and `--link <url>` where to read of it.

A task whose change **was merged** gets a new branch from the newest commit of the branch it landed on,
and its delivery opens a new pull request. Any other goes on with its branch and its pull request.
Where the log holds a pull request and no merge, the forge is asked once, with `gh pr view`. While it does
not say, the command is refused: try again when it answers, or record the merge with
`ofs note <task> "<text>" --kind merge` and reopen the task then.
What a round is and what counts for it: [`execution.md`](execution.md#rounds).

Refused, with exit 2 and the reason, and nothing changes: a task that has not ended; a cancelled one,
which keeps [`ofs retry`](#ofs-retry-task---note----as-delegate---no-run---json); one that a process
holds, because the steps of its end still run or `ofs clean` removes its workspace; a stage that the task's
blueprint or the factory's present files do not have; and a task that fixes a group of complaints while
another fix of that group has not ended. The task goes on under the factory files it had;
`ofs accept` moves it to the present ones.

### `ofs accept <task> [--as D] [--no-run] [--json]`, `ofs accept --all [--factory F] [--json]`

A task runs to its end on the factory files it started with; an edit reaches new tasks only
([`execution.md`](execution.md#the-factory-a-task-runs-under)). `ofs show` says when a task runs on
older files, and this command moves it to the present ones:

```console
$ ofs show t-k3m9qa
...
  factory digest: 3f9a1c2e7b4d; older than the factory's present files (0c5e8a1f9d2b): the task goes on with the files it started with, or move it to the present ones with: ofs accept t-k3m9qa
```

`ofs accept <task>` reads and validates the factory's files as they are now, logs
`factory.accepted` with its digest, who and the channel, and continues the task here under the
new files unless `--no-run` or a runner is alive. It refuses a finished task and a task
that already runs under these files.

`--as <delegate>` accepts as a delegate the machine config declares for this factory, also from a
coding agent's shell ([below](#a-delegate-that-accepts-a-changed-factory-ofs-accept-task---as-delegate)).
It goes with one task, not with `--all`. Without `--as` the command is a person's.

When the files do not validate under the installed version, the command accepts nothing (exit 2).
The first line names that version, because an install older than the files finds settings it does
not know; the findings follow:

```console
$ ofs accept t-k3m9qa
error: factory web-factory (web-factory-1a2b3c4d) is not valid under the installed ofs 0.2.8; its files may use settings newer than this version
  ...
```

`--all` does the same for every unfinished task of the factory (`--factory`, or the current
directory's) that runs under other files: after editing a prompt with ten tasks waiting at gates,
one command moves all of them. It does not continue them; they continue on their next run. A task
with no digest in its log (from before 0.2.3) is left alone. `--all` is human only.

### `ofs resume <task> [--note "..."] [--as <delegate>] [--json]`

Lets a [paused or stopped](#pausing-one-task) task go on from where it is, for a person or a delegate given
`resume`; `--note` is kept in the log. While a runner is alive the runner goes on with it; without one
this command does. `--note` and `--as` are for a paused task: for any other they are refused (exit 2).

A task that is not paused it continues here: a queued one, one whose gate was answered, or one left running by a
process that stopped (or by an agent error you have since fixed). A task at an open gate stays
there (the command shows the gate).

A task waiting to run a command again is continued too: the command waits in the foreground
until the recorded time, says so on standard error with that time, and runs the command then,
exactly as `ofs run` does. A finished task whose `x-ofs.finally` steps a dead process left
unfinished runs the steps it still owes, except one that started and never ended.

### `ofs clean [<task> | --all] [--force] [--json]`

Removes the git worktrees of a completed, failed or cancelled task (`--all`: of every such
task of every factory), with `git worktree remove`. The task branches stay in your checkouts,
and the task's state and log stay (`ofs show`, `ofs log`). A queued, running or waiting task is
never touched (naming one is exit 2), and neither is one whose end steps still run. While the folders
of a task are removed it cannot be opened again. With `--all`, a task that a live process holds is
listed as held (`held` with `--json`), and nothing of it is removed. A worktree with uncommitted changes is kept unless
`--force`.

The task's scratch folder ([`execution.md`](execution.md#the-scratch-folder-of-a-task)) goes with its
last worktree, whatever is in it, and stays while a worktree is kept. A task that works in a plain
folder has no worktree: its scratch folder is removed, and the folder it worked in stays. With `--json` it is the field
`scratch` of the task (`path`, `bytes`, `result`: `removed` or `failed`, and `reason` when it
failed). A folder that could not be removed is reported, makes the command exit 1, and is taken by the next
`ofs clean`.

```console
$ ofs clean --all
task t-k3m9qa in web-factory (completed)
  example-org/web: removed worktree /path/to/.ofs/factories/web-factory-3f9a1c2e/workspaces/t-k3m9qa/web; branch ofs/t-k3m9qa kept
  removed scratch folder /path/to/.ofs/factories/web-factory-3f9a1c2e/workspaces/t-k3m9qa/.scratch (1.4 GB)
the state and the log of each task are kept (ofs show, ofs log)
```

### `ofs mcp`

The MCP server over stdio, for the user's own coding agent (see [`mcp.md`](mcp.md)). Its tools
start tasks, rename them, and read factories, tasks, gates and logs; none answers a gate, cancels or retries a
task, registers a factory or changes this config. Stdout carries protocol messages only; logs go
to stderr. It exits when the client closes its stdin.

### `ofs score <task> [--scorer <name>] [--factory F] [--force] [--json]`

Runs the factory's scorers (LLM judges) on a finished task and records each result in the event
log. The grade of a scorer that is not validated is recorded and not printed, with `--json` too: in
its place stand why, how many tasks the scorer graded, what that cost and how many labels are done
([`measure.md`](measure.md#hidden-until-validated)). Under
each it says which model judged and whether that is another company's than the one that did the
work, another model of the same company or the same model, and, when the judge could not be given
the code, why. See [`measure.md`](measure.md#what-the-judge-reads).

The task is named by its id or by a ticket key only one task of the factory carries
([above](#naming-a-task-by-its-ticket-key)). A key this command reads as a subcommand of its own —
`list`, `agreement`, `repeat` or `last` — names no task here; use the task's id. A key several of the factory's tasks carry is a usage error
(exit 2) that lists them, as it is everywhere else.

### `ofs score list [--factory F] [--json]`

Every scorer of the factory: whether it is validated, with how often you agree on the tasks it
failed and passed, or what is missing; how often its judge gave the same label twice, once that was
asked; how many tasks it graded, what its judge's calls cost together and on average, and how many
labels are done. It calls no model and changes nothing. The rule is in
[`measure.md`](measure.md#when-a-scorer-is-validated).

```console
$ ofs score list
pr-quality (PR quality): not validated: you agree on 5 of 10 tasks the judge failed, and 80% is needed
  you agree on 5 of 10 tasks the judge failed and on 10 of 10 it passed
  20 tasks graded, cost $0.4000, $0.0200 on average over 20 judge calls, 20 of 20 labels done
```

### `ofs score agreement <scorer> [--labels <file>] [--factory F] [--json]`

Adds the labels a person wrote (a YAML or JSON file mapping task ids to labels) to those the scorer
has, compares all of them with the judge's, and records whether the scorer is validated. Without
`--labels` it compares the labels there are again. While the scorer is not validated it prints the
counts and not what the judge said of a task. Exit 0 also when the scorer is not validated; 1 when
the file cannot be read or has a label the scorer does not define, and then nothing is recorded.

### `ofs score repeat <scorer> [--factory F] [--json]`

Judges ten scored tasks a second time, each in a new conversation, and records how often the label
was the same ([`measure.md`](measure.md#the-same-label-twice)). It calls the judge ten times, more
when an answer has to be asked for again, and says so first with what the scorer's calls cost so
far (on stderr with `--json`); it does not ask whether to go on. Stopped before its end, the
same command makes the calls that are left. Exit 1 when the scorer has fewer than ten scored tasks,
and then no call is made, or when a call gave no label.

### `ofs score last <n> <scorer> [--factory F] [--json]`

Scores the last `n` finished tasks whose change can still be read with one scorer, whatever its
`samplingRate` ([`measure.md`](measure.md#scoring-several-at-once)):
`ofs score last 10 quality`. It says first how many judge calls that is, and what the scorer's calls
cost so far and on average or that this is not known yet (on stderr with `--json`); it does not ask
whether to go on. A task already scored under the current rubric is not judged again. A grade is
hidden as `ofs score` hides it. Exit 1 when a judge gave no valid label or could not be asked, 2 when
`n` is not a whole number from 1.

### `ofs bench <suite> [--name <text>] [--configuration <name> ...] [--task <slug> ...] [--trials N] [--branch <name>] [--now] [--wait] [--json] [--factory F]`

Queues a benchmark run of a suite of the factory: every configuration on every task, each trial in
a copy of its own of the task's pinned commits. It prints the run's id and an estimate by earlier
trials, and ends; `ofs start` runs the trials in the places real tasks leave free, and goes on with
them after a restart. The outcome of a trial comes from the task's check commands, run on the
agent's change in a second copy; the judge's verdict is reported separately. Benchmark trials never
appear in `ofs tasks` or `ofs gates`. See [`measure.md`](measure.md#a-queued-run).

Human only: an agent's session is refused, and there is no `--as`. A run has at least 20 tasks and 3
trials (`--trials` is 3 without the flag). A smaller one is refused, but for a **try-out**: one
configuration and `--trials 1`, which compares nothing. A comparison takes only tasks that
[passed every check](measure.md#checking-a-task), and names the ones it leaves out.

- `--branch` reads the factory and its suites from the head of that branch; without it, from the
  present commit. Changes that are in no commit are refused, and so is a factory in no git repository.
- `--now` starts the run's trials before the tasks that wait. Running tasks are left alone.
- `--wait` stays until the run is over, with a line on stderr for each trial that ended, and prints the
  report (with `--json`, as JSON). It exits 1 unless the run succeeded. The run goes on without
  the terminal.

A configuration that could not run — the provider or the configuration refused every turn, so
nothing was measured — is reported as not run with the reason, kept out of the pass rates, and makes
the run `failed`.

| Command | What it does |
| --- | --- |
| `ofs bench list [--json] [--factory F]` | The factory's queued runs, newest first, each with its state |
| `ofs bench show <run-id> [--json] [--factory F]` | One run: its plan, its state, what it cost so far and an estimate of what is left. A configuration that never ran is named and "comes on top" |
| `ofs bench report <run-id> [--json] [--out <file.md>] [--factory F]` | The report of a run that ended, with [its verdict](measure.md#the-verdict) first |
| `ofs bench now <run-id>` | Starts the run's trials before the tasks that wait. Human only |
| `ofs bench cancel <run-id>` | Running trials finish, no other starts, and the results stay, marked incomplete. Human only |
| `ofs bench candidate <task> <suite> [--factory F]` | Writes a finished task whose change landed into the suite, as [a benchmark task](measure.md#a-task-from-finished-work) |
| `ofs bench check <suite> [--task <slug> ...] [--json] [--factory F]` | Makes the [checks](measure.md#checking-a-task) the tasks have not passed yet. It prints the number of exam runs and model calls first. Exits 1 when a check failed or could not be made |
| `ofs bench tasks <suite> [--json] [--factory F]` | How each task stands on its checks |
| `ofs bench accept <suite> <task...> --note <text> [--factory F]` | Accepts a task after reading what a model found missing between its request and its exam. Human only |
| `ofs bench leave-out <suite> <task...> --note <text> [--factory F]` | Leaves it out of every comparison. Human only |

A suite whose folder has the name of one of these commands is named by its `name`.

### `ofs bench reviewers [--configuration <name> ...] [--case <id> ...] [--case-dir <dir> ...] [--keys <dir>] [--trials N] [--suite <dir>] [--repo <dir>] [--json] [--out <file.md>]`

Measures reviewer models: each configuration reviews each case (a change with one planted bug,
or a clean control) in a new session, with the prompt a review stage builds. Catches and false
alarms are decided in code. Prints, per configuration, catches / planted, false alarms / clean,
errors, time, tokens and cost, and the outcome of every case. An adapter that reports tokens
and no cost (Codex) gets an estimate at the built-in price of the model, marked `~` in the
table and "about" in the progress lines; a model without a price shows `n/a`. Needs no factory; uses this
machine's adapters and permission policy. `--suite` is a directory with `cases.yaml` and
`configs.yaml` (default: the suite shipped in `examples/bench/reviewers`); `--repo` reuses a
fixture repository built earlier (default: build one in a temp directory). Every pinned SHA is
checked before the first turn. Exit 1 on an unknown configuration, case or adapter, or a
fixture that does not hold the pinned commits. See [`review.md`](review.md).

`--case-dir <dir>` (repeatable) reviews a case given as **plain files**, which is how a recorded
review round is replayed: `request.txt` and `change.diff`, and optionally `criteria.txt` (the
format of `ofs run --criteria`), `repair.diff` (what changed since the previous review) and
`earlier.json` (the earlier reviews' results, oldest first). With `checkout.txt` (a repository's
path on the first line, a commit of it on the second) the reviewer works in a worktree of that
commit and can read the code as a stage's reviewer can; without it, in an empty directory with
the change in the prompt only. The case's id is the directory's name. Such a case needs no fixture repository, has no expected outcome (`replayed`) and counts as
neither planted nor clean; with `--case-dir`, the suite's own cases run only when `--case` names
them. `--trials N` (1 to 50, 1 without the flag) reviews each case N times per configuration, each in a session of its
own. The report has one line per review: the verdict the runtime derives from the answers (marked
when the reviewer's own was another), the blocking findings, the notes, and each criterion as met
or not met ([`review.md`](review.md#measuring-reviewers-ofs-bench-reviewers)).

```console
$ ofs bench reviewers --case-dir rounds/t-k3m9qa-review-3 --configuration sonnet --trials 3
```

`--rules <file>` judges by a file of review rules, as a stage with `x-ofs.review.rules` does
([`review.md`](review.md#your-own-rules)); without it, by the default ones.

`--keys <dir>` scores the `--case-dir` cases that have an answer key, `<dir>/<case>/key.json`: which
planted defects were caught and blocked on, minor ones that were blocked on, false alarms on a clean
change, and findings that match no defect. A `key.json` in a case directory, or in the repository
`checkout.txt` names, is refused: the reviewer must not be able to read it
([`benchmarks.md`](benchmarks.md#reviewer-cases-with-an-answer-key)).

The summary of a real run (three planted cases and one clean case; see [`status.md`](status.md)):

```console
$ ofs bench reviewers --case paginate-offset --case escape-order --case retry-swallow --case clean-clamp
...
| config | adapter / model | caught / planted | false alarms / clean | errors | time (s) | input tokens | output tokens | cost (USD) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| haiku | claude-code / haiku | 3 / 3 | 0 / 1 | 0 | 73.3 | 185209 | 8139 | 0.1368 |
| sonnet | claude-code / sonnet | 3 / 3 | 0 / 1 | 0 | 56.8 | 311869 | 4764 | 0.4269 |
```

### `ofs evidence <task> [--out <file>] [--no-open] [--json]`

Writes the task's evidence sheet: one self-contained HTML file generated from the event log
(no network, no scripts), with each acceptance criterion of the approved proof plan, its status
(pass, fail, unproven, needs human) and the evidence the runtime collected, the commits, tamper
flags, the reviewer, and what was not proven. Default location
`$OFS_HOME/factories/<id>/evidence/<task>.html`; then opens it with the platform's opener unless
`--no-open` (or `OFS_NO_OPEN=1`). `--json` prints the summary and the path and opens nothing. A
task without a proof plan gets a short text summary instead (exit 0). See [`proof.md`](proof.md).

```console
$ ofs evidence t-k3m9qa --no-open
evidence sheet of task t-k3m9qa: /path/to/.ofs/factories/web-factory-3f9a1c2e/evidence/t-k3m9qa.html
  2 of 2 criteria proven by the runtime
  passed: c1 add(2, 3) returns 5
  passed: c2 The whole suite passes
```


### `ofs ui [--port <n>] [--no-open] [--theme <file.css>] [--read-only]`

The control room, on this machine, over every registered factory of `$OFS_HOME`
(see [`ui.md`](ui.md)). It starts a server on `127.0.0.1` (and `[::1]` when the machine has it)
at port 7419, prints the address, and opens it with the platform's opener unless `--no-open`
(or `OFS_NO_OPEN=1`). `--port 0` picks a free port; a port in use is an error that names
`--port` (exit 2). New events appear while the page is open. Ctrl-C stops it.

The page acts, as whoever ran the command: it answers gates, starts tasks and gives a person's
commands, each through the function its command calls
([`ui.md`](ui.md#acting-from-the-page)). The second line of the output says as whom. Inside a
coding agent's session it is the delegate `OFS_ACTOR` names, and without one it answers no gate
and may only start and rename tasks, as `ofs run` and `ofs rename` let an agent do.

**`--read-only`** turns that off: the server changes nothing and loads no code that could, and the
page shows the command for every action.

It listens on this machine's own addresses only, because `ofs ui` has no access control.
[`ofs start --serve --host`](#ofs-start---drain---serve---port-n---host-address) serves the control
room on a network, behind an access token.

**`--theme <file.css>`** gives the page your own colours. The page shows them until the reader
chooses the page's own on the Factory settings page, which that browser then remembers. The file
holds comments and rules for `:root[data-theme="custom"]`, and in them only colour tokens
([their names](design/language.md#tokens)) with `#rgb`, `#rrggbb`, or `light-dark()` of two of
those for light and dark. Anything else is an error that names the line (exit 2). The file is
served at `/theme.css` and
checked again on every request: after an edit that breaks it, `/theme.css` answers 500 with the
line, and a page loaded then keeps its own colours. A file that cannot be read, is not a regular
file or is larger than 256 KiB is an error that names `--theme` (exit 2).

```css
/* theme: Teal */
:root[data-theme="custom"] {
  --ofs-accent: light-dark(#0f766e, #2dd4bf);
}
```

```console
$ ofs ui --no-open
ofs control room: http://127.0.0.1:7419/
  answers gates as sam; Ctrl-C stops it

$ ofs ui --no-open --read-only
ofs control room: http://127.0.0.1:7419/
  read-only; Ctrl-C stops it

$ ofs ui --theme missing.css
error: --theme missing.css: cannot be read

$ ofs ui --theme square.css
error: --theme square.css: line 3: --ofs-radius-md is not a colour token; a theme sets colours only
```

### `ofs control-room [--port <n>] [--host <address>]`

Not a command to run by hand, and not listed by `ofs --help`: the control room's server as the
process that [`ofs start --serve`](#ofs-start---drain---serve---port-n---host-address) starts and
supervises. It takes `--read-only` from the runner, and checks its options as `ofs start --serve` does (a `--host` that other machines
reach is refused without `OFS_ACCESS_TOKEN_SHA256`), prints its address once it listens, and serves
until its standard input closes, which is how the runner stops it and how it learns that the
runner is gone. Under a runner Ctrl-C does not end it; started by hand in a terminal it does. Exit
code 2 when it cannot start.

### `ofs view check <file> [--json]`

Says whether a file is a valid view of a plugin for the control room
([`design/contributions.md`](design/contributions.md#the-schema)), for whoever writes one. It reads
the file, writes nothing and needs no factory. A view over a limit is refused with the limit, the
value found and the path; any other refusal names each problem of the schema with its path. A
component the set does not have refuses nothing: it is reported, and the control room draws a line
in its place.

Exit 0 for a valid view, 1 for a refused one (also a file that is not JSON), 2 for a file that
cannot be read. `--json` prints `valid`, `problems` (each with `path` and `message`, and for a limit
`limit` with its `name`, the `most` it allows and the value `found`) and `missing` (the `path` and
`name` of each component the set lacks).

```console
$ ofs view check task-quality.view.json
valid: example.qa/task-quality (3 components)

$ ofs view check over-rows.view.json
refused: over-rows.view.json
  body[0].rows: over the limit of 200 rows in a table: 201 found
```

### `ofs plugin <command>`: install, enable and check plugins, see [`plugins.md`](plugins.md)

### `ofs plugin set <id> <name> [<value>] --factory <factory> [--from-env <variable>] [--from-command <command>]`

Sets what a plugin needs for one registered factory: a [setting](plugins.md#settings) to `<value>`, or
the source of a [credential](plugins.md#credentials), a variable of the runner's environment or a
command whose standard output it is. `<name>` is one the plugin's manifest declares. Set again, it is
replaced. A person's command: it is refused inside a coding agent's session.

A value that does not fit its declaration, a name the plugin does not declare and a value given for a
credential are refused with exit 2, and what was set before stays. A value that begins with a hyphen
and is no number goes after `--`. The answer says what is still missing before the plugin is started,
and when the plugin is paused for the factory it says that, with the command that starts it again.

`ofs plugin unset <id> <name> --factory <factory>` takes it back, and says so when there was nothing.

```console
$ ofs plugin set example.tracker pages many --factory work
error: pages: "many" is not a whole number; nothing was changed
```

### `ofs plugin settings <id> --factory <factory> [--json]`

Shows the settings and credentials the plugin declares and how each stands for the factory: the value
of a setting, or its default, and the source of a credential, never its value. It reads only, asks no
source and starts no plugin, and an agent may run it. With `--json` it prints
`{"plugin", "factory": {"id", "name"}, "settings", "credentials", "missing"}`: each setting as it is
declared, with `from` (`set`, `default` or `none`) and its `value` where it has one, each credential
with its `source` (`{"env"}` or `{"command"}`), both with a `problem` when it keeps the plugin from
being started, and in `missing` the `kind`, `name`, `why` and `command` of each such problem.

Exit 0 when they were read, also when something is missing; 2 for an unknown factory or plugin.

```console
$ ofs plugin settings example.tracker --factory work
example.tracker for work (work-1a2b3c4d)
  site (Address of the tracker), text, required: "https://tracker.example"
  pages (Pages read in one run), whole number: 5 (its default)
  credential token (API token), for: reading the issues of the site: from the variable TRACKER_TOKEN of the runner's environment
```

### `ofs plugin records --factory <factory> [<plugin>] [--task <task>] [--limit <n>] [--json]`

Lists the [records](plugins.md#what-a-plugin-may-answer) plugins handed the host for a factory,
newest first by the record's own time, and among equal times the last stored first. It reads only,
starts no plugin, and an agent may run it. `<plugin>` is the id of a plugin that is installed or, when
it was uninstalled without `--purge`, still has records in this factory. `--task` is the id of a
task; with both, a record has to match both.

Each record is one line: its time, the plugin's id, the task's id, the kind, the status, the text
and, when it has one, the link. A [view](plugins.md#what-a-plugin-may-answer) a plugin supplied is a
line too: its time, the plugin's id, the task's id or `-`, then `view <id> on a <attach>` and its
title. So is the value of a [measure](plugins.md#measures): `measure <id>` and the value, or
`not known yet:` and why. A [signal](plugins.md#signals) is `signal <kind>`, its reason, its text and
its link. In a terminal the text is cut to what the width leaves it, but never
to less than 20 cells (a wide character takes two); the link is not cut. When the output is not a terminal nothing is cut.
Text, kind and link are the plugin's words: white space in the text becomes single spaces, and every
other control or format character is shown as `�`, so none reaches the terminal.

At most 50 records are listed, or `--limit` of them; when there are more, the last line says how
many. With `--json` it prints one document,
`{"factory": {"id", "name"}, "total", "records": [{"plugin", "storedAt", "record"}]}`, with every
field of each record as it was kept. The limit holds there too: `total` is how many records matched
in all, so when it is more than `records` holds, ask for a `--limit` that high.

Exit 0 when the records were read, also when there are none, which it says in one line; 2 for an
unknown factory, a plugin that is neither installed nor has records in this factory, or a `--limit`
that is not a whole number of at least 1.

```console
$ ofs plugin records --factory work --limit 1
2026-12-22T09:30:00.000Z  example.hello  t-k3m9qa  hello.ended  good  hello from work: the task completed
11 more not shown; show all with: --limit 12
```

### `ofs improve --report [--factory F] [--task <id>] [--since <time>] [--json]`

The improve report of a factory ([`improve.md`](improve.md)): the signals in its event log
(people sending work back, retries and cancels, failed checks, refused outputs, rework,
denied permissions, failures, and failing scores of validated scorers that declare
`x-improve: true`) and those the enabled plugins gave
([`plugins.md`](plugins.md#signals)), grouped into patterns with a stable id, a count, the number of tasks and
the task ids, and which patterns are candidates for a proposal (`x-ofs.improve.minSignals`
signals from `minTasks` tasks, default 3 from 2). `--task` makes every pattern of one task a
candidate; `--since` takes an ISO date or time or `90m`, `12h`, `7d`, `2w`.
A scorer that takes part and is not validated is named with why, how many tasks it graded, the cost
and the labels done, and its failing scores are not counted. When the
patterns of one kind in one stage reach the thresholds only together, a roll-up candidate holds
them all and lists the largest with their counts. A loop (a reviewer sending work back) is one
pattern keyed by the edge, and no pattern id or label holds a path of the machine. Signals
of a proposal that was answered and is over ([`improve.md`](improve.md#the-report-ofs-improve---report))
are left out. No model, no cost, and
it changes nothing (it opens `$OFS_HOME` read-only); anyone may run it.

```console
$ ofs improve --report
improve report: web-factory (web-factory-3f9a1c2e)
signals: 9 counted
a pattern is a candidate with at least 3 signals from 2 tasks (x-ofs.improve)
judges: none (a scorer takes part with x-improve: true); only the failing scores of a validated scorer count

candidates:
  p-5e6f7a8b  6 signals, 4 tasks  permission denied, every kind together (stage implement) [roll-up of 3 patterns]
      tasks: t-k3m9qa, t-p7wd2c, t-x4hn8s, t-r2v8bd
      largest: permission denied: tool Read, outside the workspace (2); permission denied: git push (2); permission denied: cat (2)
  p-1a2b3c4d  3 signals, 3 tasks  check failed: tests (stage implement, worker implementer)
      tasks: t-k3m9qa, t-p7wd2c, t-x4hn8s

other patterns:
  p-9f8e7d6c  2 signals, 2 tasks  permission denied: git push (stage implement, worker implementer)
  p-0c1d2e3f  2 signals, 2 tasks  permission denied: cat (stage implement, worker implementer)
  p-7a7b7c7d  2 signals, 1 task  permission denied: tool Read, outside the workspace (stage implement, worker implementer)

propose a change (a person, in their own terminal; starts a task): ofs improve --pattern p-5e6f7a8b
```

### `ofs improve [--factory F] [--pattern <id>] [--task <id>] [--since <time>] [--json]`

Starts the task that proposes one change for one candidate: the first without an open proposal, or
`--pattern`. The task starts at the factory's stage with `x-ofs.proposeChange`
([`improve.md`](improve.md#the-stage-that-proposes)), with the candidate's problems and what the log says of
them in its request. It changes no file, and waits at its gate with what it found and one request; approving
starts the task that makes the change ([The answer](improve.md#the-answer)). The command prints the task and
ends: the runner takes it, and without one `ofs resume <task>` runs it here. With `--json` it prints
`{ task, runnerAlive }`, or `{ task: null, reason }` when there is nothing to propose.

Exit 0 when the task was started or there is nothing to propose; not 0 for a factory without such a stage, a
pattern that is no candidate and one that has an open proposal. Human only: see
[Who can answer a gate](#who-can-answer-a-gate); the task spends the allowance.

```console
$ ofs improve
candidates of web-factory:
  p-1a2b3c4d  3 signals, 3 tasks  check failed: tests (stage implement, worker implementer)
started task t-w4it1n, which proposes one change for p-1a2b3c4d and waits for your answer (ofs improve show t-w4it1n)
the runner picks it up
```

### `ofs improve list [--factory F] [--json]`

The factory's proposals, oldest first, each with its id, its state, when it was asked for and what it is
about. The id of a proposal is the id of its task, and its states are those of
[`improve.md`](improve.md#the-answer). A proposal of an older version has an id of its own (`p-1a2b3c4d-1`)
and is `open`, `merged` (its commit is in the repository's current branch, read from git), `dismissed` or
`refused`. Read-only; anyone may run it.

### `ofs improve show <proposal-id> [--factory F] [--json]`

One proposal of either kind: what was found, what it asks for, the request as approved when a person changed
it, the answers, the task that makes the change, and while it waits the commands that answer it. Read-only;
anyone may run it. Without `--factory` it is found from any folder.

### `ofs improve dismiss <proposal-id> [--note "..."] [--factory F] [--json]`

Rejects a proposal that waits for an answer, as `ofs answer <gate> reject --text "..."` does: `--note` is
required, and the agent of the next proposal on the same problems is given it. The task then goes on to its
end, here when no runner is on.

An older proposal that is open is marked dismissed, with or without a reason. Either way its signals are not
counted again. The branch and the worktree of an older one are kept (the command prints how to remove them). After applying a patch proposal by
hand, dismiss it with `--note applied`. Human only. Without `--factory` the proposal is found
as `compare` finds it, and when that names no single factory, in the factory of the current
directory.

### `ofs improve compare <proposal-id> [--suite <slug>] [--factory F]`

For a proposal of an older version, which holds the changed factory. A proposal that is a task holds a
request, so there is nothing to compare: the command says so (exit 2).

Queues two [benchmark runs](measure.md#a-queued-run) for every suite the proposal's record names, or for
`--suite` alone: one of the factory at its present commit and one at the head of the proposal's
branch. It waits for both; `ofs start` runs them. It works from any folder: the proposal is looked
for in every registered factory, and the factory, the branch and the folder of the record are read
from the record. An id that two registered factories have is an error that names both; `--factory`
chooses. Each suite's two reports are written beside the record, as
`bench-current-<suite>.md` and `bench-proposed-<suite>.md` in
`$OFS_HOME/factories/<id>/improve/<proposal-id>`; the record itself is not changed.
The reports of an earlier compare of that suite are removed first. When the run on the factory as
it is does not succeed, the run of the proposed one is cancelled: there would be nothing to
compare it with.

The rules of `ofs bench` hold: a suite with fewer than 20 tasks that passed their checks is refused
(any configuration may have tried them out, since the runs compare factories), and so is a proposal
whose factory is in no git repository. When the terminal is closed the runs go on, and their reports
are read with `ofs bench report`; they are then not written beside the record.

It spends the allowance, as `ofs bench` does. Human only: see
[Who can answer a gate](#who-can-answer-a-gate). Exit 0 when every run succeeded, 1 when one did
not, 2 on a usage error (no such proposal, a refused one, no such suite, a factory without a suite,
a suite that is too small).

```console
$ ofs improve compare p-1a2b3c4d-1
core: the factory as it is (web-factory)
...
written: /path/to/.ofs/factories/web-factory-3f9a1c2e/improve/p-1a2b3c4d-1/bench-current-core.md
core: the factory as proposed (p-1a2b3c4d-1)
...
written: /path/to/.ofs/factories/web-factory-3f9a1c2e/improve/p-1a2b3c4d-1/bench-proposed-core.md
```

### `ofs improve diff <proposal-id> [--factory F]`

Prints the change of a proposal of an older version, from any folder (the change of a newer one is that of
its task): the diff of its one commit against the commit its
branch was cut from, read with git in the repository the record names, or the patch file of a
proposal whose factory is not in git. The proposal is found as `compare` finds it. Read-only;
anyone may run it. Exit 2 when there is no such proposal or it kept no change (a refused one).

### `ofs complaints [<group>] [--factory F] [--json]`

What agents said slowed them down in the factory, similar complaints as one group
([`complaints.md`](complaints.md)): what slows the work most first, then what the most tasks met, then the
one reported last. With a group's id it prints that group's complaints with their ids and tasks, also of a
group that is dismissed.
Without `--factory` it is the factory of the current directory. Read-only; anyone may run it. Exit 2
when there is no such group.

```console
$ ofs complaints
complaints of web-factory: 1 group
  c-1a2b3c4d  2 reports, 2 tasks  The cart test fails without a cause
      kind: Slow or unreliable test
      slows the work: high (Each time costs several runs)
      cost: 3 runs, 10 minutes; 4 runs
      first 2026-03-04T10:01:00.000Z, last 2026-03-04T10:02:00.000Z
      a fix is running: t-abc123 (queued)
sorted 2026-03-04T10:02:30.000Z by claude-code/claude-haiku-5-5; all sortings: $0.0020 reported
one group: ofs complaints <group>; a person decides: ofs complaints fix <group>, dismiss <group>, or take-out <complaint>
```

### `ofs complaints dismiss <group> [--reason "..."] [--factory F] [--json]`

Takes the group off the list until a new complaint of it comes in; the list then says that it was
dismissed before. A group that is dismissed already stays as it is, with exit 0. Human only: see
[Who can answer a gate](#who-can-answer-a-gate).

### `ofs complaints take-out <complaint> [--factory F] [--json]`

Takes one complaint out of its group, into one of its own, where no later sorting moves it. The id is the
one `ofs complaints <group>` shows. One that is alone in its group stays, with exit 0. Human only: see
[Who can answer a gate](#who-can-answer-a-gate).

### `ofs complaints fix <group> [--factory F] [--json]`

Starts one task whose request is the group: what was reported, how to see it again and by which tasks.
It is queued as with `ofs run --detach`, and the command says when no runner is on. While a fix of the
group has not ended, it starts no second one and names the first, with exit 0. Human only: see
[Who can answer a gate](#who-can-answer-a-gate).

### `ofs reviews [--factory F] [--since <time>] [--json]`

How well, how fast and at what cost the reviews of a factory ([`review.md`](review.md)) work, read
from the log that is already there: for all of them first, then for each reviewer model, then for
each risk tier. It starts nothing and writes nothing (it opens `$OFS_HOME` read-only); anyone may
run it. `--since` takes an ISO date or time or `90m`, `12h`, `7d`, `2w`, as `ofs improve` does, and
the table below says by which time each number counts. With no review in the range it says so.

```console
$ ofs reviews
reviews of web-factory

Times are mean/median/slowest tenth, rounds and costs mean/median, counts
"times (tasks)"; – is no value. What each means: ofs reviews --help

reviews          reviews (tasks)  rounds a task  approved in the first
all reviews      4 (2)            2/2            1
claude-opus-5-5  3 (2)            1.5/1.5        1
gpt-5.6-luna     1 (1)            1/1            0
risk medium      3 (2)            1.5/1.5        1
risk high        1 (1)            1/1            0

high risk                reviews (tasks)
on the escalation        0
no escalation to run on  1 (1)

tasks made high by each rule, and what it matched
rule 2: 1 – 30 or more changed lines, src/pay/**

time of one review  first              later
all reviews         10.0m/10.0m/12.0m  5.0m/5.0m/6.0m
claude-opus-5-5     10.0m/10.0m/12.0m  4.0m/4.0m/4.0m
gpt-5.6-luna        –                  6.0m/6.0m/6.0m
risk medium         10.0m/10.0m/12.0m  4.0m/4.0m/4.0m
risk high           –                  6.0m/6.0m/6.0m

time per task    its reviews        of its time  to next review
all reviews      15.0m/15.0m/22.0m  31%/31%/40%  30.0m/30.0m/30.0m
claude-opus-5-5  12.0m/12.0m/16.0m  28%/28%/40%  30.0m/30.0m/30.0m
gpt-5.6-luna     6.0m/6.0m/6.0m     6%/6%/6%     –
risk medium      12.0m/12.0m/16.0m  28%/28%/40%  30.0m/30.0m/30.0m
risk high        6.0m/6.0m/6.0m     6%/6%/6%     –
...
```

After these come the costs, what was sent back, and the findings by severity and by category.

These numbers cannot tell a wrong finding from a right one, nor see what a review missed: that needs the record of a check after the merge.

| Number | Definition |
| --- | --- |
| Reviews | A review is one visit of a stage for which the log names a reviewer (review.assigned) and that gave a verdict; it counts by the time of its verdict. A visit skipped for low risk, or one that ended without a verdict, is none. |
| Rounds a task, first and later reviews | The reviews of a task that count in the range, over the tasks with at least one: the mean, and the middle one. The first review of a task is the first it ever had, by any review stage; every other one is a later one. |
| Approved in the first | Tasks whose first review counts in the range and approved. |
| Time of one review | From the start of the review's stage to its end, everything between counted (a check, a wait at a gate its agent asked for, a stopped runner). A review whose end the log does not hold is left out. |
| Time per task: its reviews | The time of all reviews of a task together, for the reviewed tasks that finished (completed, failed or cancelled) in the range, reviews before the range included. A task with a review of unknown length is left out. |
| …of its time | That time divided by the time from the task's creation to its last end. |
| …to the next review | From the end of a review that asked for changes to the start of the task's next review: what a round costs beside the review itself. It counts by the start of the next review, for the model and the tier of the one that asked. |
| Slowest tenth | Of each time, the 90th percentile by nearest rank: nine in ten took no longer. |
| Cost | What the agent turns of a review reported, for a first review, a later one and all reviews of a finished task; mean and middle one of those that reported any. What the runtime estimated for turns that reported no cost stands apart, marked ~, and is never added. A turn with neither is not counted as zero. |
| Sent back by the reviewer | How often a task went back to a stage before the review after the review had asked for changes, and in how many tasks. It counts by the time the task went back, once for a review. One that a person's answer let go on instead is not counted. |
| Sent back after approval | The same after a review that had approved: by an answer at a gate that sent the work back, or by anything else (a delivery, a check, another stage's result). It counts for the model and the tier of the review that approved. |
| Findings | The findings of the reviews, by severity and by category, and how many of them blocked. The category is the finding's own, else what it blocked as, else “no category”. A finding of an older log that does not say whether it blocked is counted, and is in no number of blocking ones; where no other is known to have blocked, that number has no value. |
| Found late | Findings that blocked, in a later review of a task, and that no earlier review of the task listed with the same file, line and severity (all the log holds of a finding's identity). One that may be such a finding, because the log does not say whether it blocked or in which file it is, is left out; where no other was found late, the number has no value. |
| Models and tiers | Every number is given for all reviews, for each reviewer (the adapter and the model its turns ran on, else the one assigned) and for each risk tier. A task reviewed by two models counts its reviews with the model that ran each. |
| High risk | The reviews at high risk: how many ran on an escalation of the reviewer's role, and how many had none to run on, because no entry of the role named one that could be used. Each counts by the time of its verdict, as every review does, whether or not its task has finished. |
| Tasks made high by each rule | The factory's rules for high risk that matched the changes of those reviews, by their number in the factory's list when the review started, each with the conditions that were met. The count is of tasks, each once for a rule however often it was reviewed; a task that two rules matched counts for both. “No rule” is the tasks at high risk that no rule made so: the risk was declared, a stage set it, or it is the factory's default. |

A review written by an older version has no `criteria`, and its findings no `blocks` or `category`.
It is read, and left out only of the numbers that need what it lacks.

**`--json`** prints every number, times in milliseconds and shares from 0 to 1, each with the ids of
the tasks behind it: `total`, `models` and `tiers` with the same fields, `highRisk` (`reviews`,
`escalated`, `escalationMissing`, `rules` with the `rule`'s number and what it `matched`, and
`noRule`), and `definitions`, the texts above. A mean or a median over nothing is null, never 0. How many findings blocked, and how many
were found late, stand with their own tasks and with `notRecorded`, the findings of which the log
does not say it; the count is null, not 0, when it is known of none and there are such. `GET /api/factory/<id>/reviews` of the
control room answers the same object, and takes `?since=` in the same forms.

### `ofs numbers [--factory F] [--since <time>] [--json]`

How much time, cost and agent hours the turns and commands of a factory's tasks took: all of them
first, then for each place they ran at ([`numbers.md`](numbers.md#by-place) says what counts). It
starts nothing and writes nothing (it opens `$OFS_HOME` read-only). `--since` takes what
`ofs reviews` takes; a turn or a command counts by the time it returned.

```console
$ ofs numbers
numbers of web-factory
every place: 1.75h
  agent hours: 1.50h (turns: 2)
  commands: 0.25h (commands: 1)
  cost: $1.25
place local: 1.75h
  agent hours: 1.50h (turns: 2)
  commands: 0.25h (commands: 1)
  cost: $1.25
```

**`--json`** prints `factory`, `since` (null without the flag), `total`, `byPlace` (one row for each
place something ran at, most time first, each with its `place`; empty when nothing ran) and
`definitions`. The total and each row have `timeMs`, `agentTime` (`ms` and `toolMs`, null when no turn
recorded one, `turns`, `notRecorded`), `commandTime` (`ms`, `commands`) and `cost`: `usd` and
`estimatedUsd`, never added together and null when no turn has one, the turns of each in `reported`,
`estimated` and `notReported`, and `inputTokens` and `outputTokens`.

## Who can answer a gate

A gate is answered by **a person**, or by **a delegate of a person**: an agent that answers for
them under a name they declared. The two are different paths of `ofs answer` and different records
in the log. A delegate may also accept a changed factory for a task, when you declare that
([below](#a-delegate-that-accepts-a-changed-factory-ofs-accept-task---as-delegate)), and `retry`,
`reopen`, `cancel`, `resolve <task>` and `say` a task, each when you give it that command
([below](#a-delegate-that-is-given-a-command-ofs-retry--reopen--cancel--resolve--say-task---as-delegate)).
`accept --all`, `improve` (without `--report`), `improve dismiss`, `improve compare`,
`complaints dismiss`, `complaints take-out`, `complaints fix`, `bench <suite>`, `bench now`, `bench cancel`, `bench accept`
and `bench leave-out` have no delegate:
they stay a person's.

### A person: `ofs answer <gate> <choice>`

`ofs answer`, `accept`, `cancel`, `retry`, `reopen`, `resolve <task>`, `done <version>` and `say` without `--as`, and `improve`,
`improve dismiss`, `improve compare`, `complaints dismiss`, `complaints take-out`, `complaints fix`, `bench <suite>`,
`bench now`, `bench cancel`, `bench accept` and `bench leave-out`, refuse (exit 2):

- inside an agent session the runtime started (`OFS_AGENT_SESSION` is set);
- inside a coding agent's shell: when one of the variables those agents set for the commands
  they run is present (`CLAUDECODE`, `CLAUDE_CODE_ENTRYPOINT`, `AI_AGENT`, `CODEX_SANDBOX`,
  `CODEX_THREAD_ID`, `OPENCODE`, `CURSOR_AGENT`, `GEMINI_CLI`, `AIDER_*`; the list is
  `CODING_AGENT_MARKERS` in `src/runtime/agent-marker.ts`; aider's `AIDER_*` are also its configuration
  variables, so if you export one in your own shell profile, unset it for these commands);
- when standard input is not an interactive terminal, unless `OFS_HUMAN_NON_INTERACTIVE=1` is set
  (for your own scripts).

The message says to run the command in your own terminal. Inside a coding agent's shell, that of
`cancel`, `retry`, `reopen`, `resolve <task>` and `say` also says that a delegate can be given the command. The answer is logged with
`by: "human"`, which only this path writes.

### A delegate: `ofs answer <gate> <choice> --as <delegate>`

A delegate is a named answerer you declare once, in `delegates` in `$OFS_HOME/config.yaml`
([`config.md`](config.md)), with the gates it may answer for you:

```yaml
delegates:
  foreman-bot:
    gates:
      - factory: web-factory
        gate: ship
        stage: review        # optional: only that stage's gate
        answers: [approve]   # optional: only these answers; left out, every answer the gate declares
```

With `--as` the command does **not** go through the human channel above: a delegate's answer may
come from a coding agent's shell and from a terminal nobody sits at, so the markers and the
terminal check do not apply. It is refused instead (exit 2, one sentence each) when:

- this machine declares no delegate of that name;
- no rule of that delegate covers this gate's factory and gate name (and stage, when the rule
  names one);
- the rule lists `answers` and the choice is not one of them;
- the gate declares `x-ofs.answeredBy: person` ([`execution.md`](execution.md#gates)): only a
  person answers it;
- the command runs inside an agent session the runtime itself started
  (`OFS_AGENT_SESSION` is set). A worker of a task never answers a gate, delegate or not.

The answer is logged with `by: "delegate"`, `delegate: <name>` and `rule` (the factory, gate,
stage and answers of the rule that allowed it, as declared). `ofs log` prints
`gate <gate> answered by <name> (delegate) via cli`, and `ofs show --json`, `ofs gates --json`,
the MCP task record and the control room's API carry the same words in `answerer`, beside
`answeredBy` (the kind) and `delegate` (the name). A delegate answers **through the CLI only**:
the MCP server has no tool for it, and the control room cannot answer at all.

One gate is the runtime's own and no factory declares it: **`visit-limit`**, which opens when a
stage reaches its visit limit and the stage asks for a person
([`execution.md`](execution.md#the-gate-at-a-visit-limit)). It is answered like any other gate —
`ofs answer <gate> accept | again | stop`, or only `again | stop` when a delivery sent the work back
past the limit or its target conflicted with it too often — and a delegate may answer it when one of its rules
covers the gate name `visit-limit`:

```yaml
delegates:
  foreman-bot:
    gates:
      - factory: web-factory
        gate: visit-limit
        stage: review          # optional: only when the edge leaves that stage
        answers: [again]       # optional: let one more round through, never accept or stop
```

What `--as` **is**: a record of who answered, and your own list of what may be answered for you.
What it is **not**: proof of identity. A process running as you can claim any name, as it can
remove the markers of the person's path.

### A delegate that accepts a changed factory: `ofs accept <task> --as <delegate>`

A delegate accepts a change of a factory's files for a task
([`ofs accept`](#ofs-accept-task---as-d---no-run---json-ofs-accept---all---factory-f---json)) when
its `accept` list names the factory:

```yaml
delegates:
  foreman-bot:
    accept:
      - factory: web-factory   # one factory, by its id or its name
```

`accept` and `gates` are separate: a delegate that may answer a factory's gates may not accept its
changes unless `accept` says so, and a config without `accept` declares nobody who may. The entry
covers every change of that factory's files, whatever it is, so declare it only for a delegate you
trust to look at the change first.

Like a delegate's answer, the command may come from a coding agent's shell and from a terminal
nobody sits at, and it is refused (exit 2) inside an agent session the runtime itself started. When
this machine declares no delegate of that name, or its `accept` list does not name the factory, it
is refused with the words a person's command is refused with inside a coding agent, and with what
is missing. `factory.accepted` records `by: "delegate"`, `delegate: <name>` and `rule` (the entry
that allowed it, as declared), and `ofs log` prints `accepted by <name> (delegate) via cli`.

### A delegate that is given a command: `ofs retry | reopen | cancel | resolve | say <task> --as <delegate>`

A delegate runs one of these commands, or `ofs pause`, `ofs stop <task>` or `ofs resume` of a paused
task, for a task when a rule of its `commands` list names both
the task's factory and the command:

```yaml
delegates:
  foreman-bot:
    commands:
      - factory: web-factory        # one factory, by its id or its name
        commands: [retry, say]      # any of retry, reopen, cancel, pause, stop, resume, resolve, say, mark
```

`mark` is for the marks a factory keeps for a person (`personMarks`): with it `ofs mark --as
<delegate>` may give them in that factory, and `ofs done --as <delegate>` may mark a version done there. With
`--wrong` that also needs `reopen`. A session of the control room that acts as the delegate has the same
rights for a version; for a mark of a single commit it has no act.

The default is none: a config without `commands` gives nobody a command, and a rule of `gates` or
`accept` gives none either. A cancel stops work in flight and cannot be undone, so give `cancel` only to a
delegate you trust with that.

With `--as` the command does what it does for a person, and may come from a coding agent's shell
and from a terminal nobody sits at. It is refused (exit 2), and nothing is logged:

- when this machine declares no delegate of that name, or no rule of it names the factory and the
  command; the message names the rule that would allow it;
- inside an agent session the runtime itself started, whatever is declared.

A control room that acts as the delegate follows the same rule for the same commands
([`ui.md`](ui.md#acting-from-the-page)).

The command's event records `by: "delegate"`, `delegate: <name>`, `for` (the person: `actor.name` of
the machine config, else the operating system's user name; not `OFS_ACTOR`, which in an agent's
shell can name the agent) and `rule` (the rule that allowed it, as declared). `ofs show` and
`ofs log` say `<name> (delegate) for <person>`; `ofs show --json` lists a delegate's retries,
reopenings, cancels, pauses, stops and resumes as `delegated`. An agent that gets a delegate's message is told that a delegate wrote it. In
the numbers a delegate's command counts as a person's does.

### Saying you are looking at a gate: `ofs gate note`

A **note** is not an answer: it records who is looking at an open gate and what they are doing, and
it holds nobody back from answering ([`ofs gate note`](#ofs-gate-note-gate-id---note-text---as-delegate---json-ofs-gate-note-gate-id---clear---as-delegate---json)).
Who may write one follows the two paths above — a person through the human channel, a delegate
under a rule of its own — with two differences, because a note answers nothing (decision
`392`): the rule's `answers` are not looked at, and a gate that declares
`x-ofs.answeredBy: person` still takes a delegate's note, since only answering it is a person's.
Like an answer, a note is refused inside an agent session the runtime started, and only the CLI
writes one: no MCP tool and no other agent-facing interface can.

Other commands and the limits of both paths:

`ofs verify`, `ofs document`, `ofs improve --report`, `ofs improve list`, `ofs improve show`,
`ofs improve diff` and
`ofs complaints [<group>]` read and change nothing, so they go through neither path and anyone may run them, inside an agent session or not.

These guards stop a well-behaved agent and accidents. They are **not** a security boundary: a
process that runs as your OS user can remove the variables, fake a terminal, claim a delegate's
name, or write the state store. A gate row written that way does not let a task continue (the
executor checks it against the log, decision 254); a `gate.answered` event appended to the log
itself does, and `ofs verify` cannot tell it from a real one. What else holds: the runtime's MCP
interface offers no tool to answer, cancel, retry, reopen, resolve or accept (it is built on
`src/runtime/api.ts`, which cannot reach these functions, nor the delegate path); the default
permission policy denies agents the runtime starts from running `ofs ... answer` and reading or
writing `config.yaml`,
where the delegates are declared ([`harness.md`](harness.md)); and the log shows how each answer
arrived.

Every answer, cancel, retry, reopening, resolution and accept is in the event log with `by`, `channel`
(`cli`) and `interactive` (whether it came from an interactive terminal).

## The policy of a gate: `ofs autonomy`

A gate may have a policy that says which changes need no person (`x-ofs.autonomy`,
[`autonomy.md`](autonomy.md)). It is recorded, and the gate opens as before. Both commands take
`--factory F` (default: the factory of the current directory), and exit 1 with a message when no
gate of the factory has a policy.

### `ofs autonomy replay [<task> ...] [--judge] [--factory F] [--json]`

Prints, for each gate with a policy that a past task opened, what the policy **as it is now** would
say and which rule decides. The tasks are named by id or ticket key; without any, every task of
the factory. Without `--judge` no model is asked and nothing is written to a log, and a gate that
`require` and `never` leave to the judge is `undecided`. With `--judge` the judge is asked again for
tasks that have ended, which costs model turns; they are recorded in the task's log as judge turns.

### `ofs autonomy record [--factory F] [--json]`

Prints, for each gate with a policy, how its assessments compare with what a person answered at an
interactive terminal: how many are labelled, the agreement, the misses (`no-person` where the
person asked for changes) and their rate, whether the thresholds are met, and how many assessments
are void because the policy was edited since.

## Writing to a running task

### `ofs say <task> [--to <worker>] [--after-turn] <words> [--as <delegate>] [--json]`

Sends your words to an agent of a task that has not ended. Quote them as one argument; they reach
the agent exactly as you typed them. A delegate's words reach it with each line quoted by `>`.

```sh
ofs say t-x7cw2p "Keep the old flag as well."
ofs say X-search --to reviewer "The slow query is known; look at the rest."
ofs say t-x7cw2p --after-turn "When this is done, add a line to the changelog."
```

- `<task>` is a task id, or a ticket key of the factory the current directory chooses.
- `--to <worker>` names the worker. Without it the message goes to the worker of the agent stage
  the task entered last. Before any agent stage was entered, `--to` is needed.
- The command logs the message (`message.sent`) and returns. It does not run the task and stops
  nothing. When that worker is in a turn and its agent can take a message there (Claude Code, Codex
  and OpenCode can), the words reach it during that turn, after the step it is at. Otherwise they go
  out with that worker's next prompt: a turn of its stage that runs ends first, and the runtime then
  asks one more turn in the same visit before it accepts the stage's result ([`execution.md`](execution.md#a-persons-message-to-a-running-task)).
- `--after-turn` holds the message until the worker's turn has ended: a turn that runs does not get
  it, whatever the agent can take. It then goes out as to an agent that takes none during a turn: with
  that worker's next prompt, which is one more turn in the same visit when a turn of its stage ran.
- When the task has no further turn for that worker, because its stage is over and no way of the blueprint
  leads back to one, the command says so, with what you can do: write to another worker, or open the task
  again once it has ended ([`execution.md`](execution.md#a-persons-message-to-a-running-task)). The message is logged all the same.
- A message to a worker that gets no further turn before the task ends is never delivered.
  `ofs show` says so, and how the task goes on.
- `--json` prints `id` (of the `message.sent` event), `at`, `task`, `to` and `sessionKey`, and `noTurnAhead: true`
  when the task has no further turn for that worker.

Without `--as` only a person sends one, by the rules of [`ofs answer`](#a-person-ofs-answer-gate-choice): the
command is refused inside an agent session and inside a coding agent, and without an interactive
terminal unless `OFS_HUMAN_NON_INTERACTIVE=1`. With `--as` a delegate that was given `say` sends it
([above](#a-delegate-that-is-given-a-command-ofs-retry--reopen--cancel--resolve--say-task---as-delegate)). The
MCP server has no tool for it.
It is also refused for a task that has ended (`ofs reopen` opens one again), for blank words and for a worker the factory does not
have. Every refusal exits with 2 and logs nothing.

`ofs show <task>` prints the thread of each conversation a person or a delegate wrote into: the
messages word for word, each with whether it was delivered (and of one sent with `--after-turn`, that it was held until the turn's end), when, and whether that was during a turn, and one line per turn with the start of the agent's
reply. `ofs show --json` has the same as `thread`, which a task without messages does not have.

## How far a task runs: `ofs answer --to`

`ofs answer <gate-id> [choice] --to <target>` says how far the task runs from this answer on:

| Target | The task stops |
| --- | --- |
| `next` | after the next stage |
| the name of a checkpoint of the factory (`x-ofs.checkpoints`) | after the checkpoint's stage, or at the next checkpoint it reaches when its route does not pass that one |
| `pull-request` | after the stage that delivers the pull request; only in a factory that has one |

```console
$ ofs answer g-x7cw2p approve --to reviewed
answered gate plan_ok (g-x7cw2p) of task t-k3m9qa in web-factory, runs to checkpoint reviewed
```

The gates on the way that the factory marks `x-ofs.preApprovable` are answered by this approval.
The log and `get_task` say so, and `ofs show` does while the target stands; none of them shows such
an answer as a person's. Every other gate still stops the task; answer it without `--to` and the task goes on towards the same target.

Where the task stops, a gate named `run-to` opens. Answer it `continue` (with `--to` for a further
target, without it to run to the next gate that opens), or `iterate --text "<your note>"` to run the
stage again with your note and stop there again. While a target stands, `ofs show` has a `runs to:`
line with the target, who gave it and at which gate, whether the task is stopped there, and the
gates it answered.

A target the factory does not have is an error that lists the ones it has. So is one that is no
longer ahead: no way leads from here to it (or, for a checkpoint the task has not been at, to one
listed after it), or the task has been there and the factory does not say that this answer leads
back. The message says which, the gate stays open and nothing is recorded. `--to` does not go with
`--as`: only a person says how far a task runs. All of the rules: [`execution.md`](execution.md#running-to-a-checkpoint).
The control room's form of a gate takes the same target, in the row **Run until** ([`ui/task.md`](ui/task.md)).

## The work pool

Heavy commands of every factory, runner and shell on one home share the machine's **work pool**:
a number of work units, one a core unless `limits.work.units` says otherwise
([`config.md`](config.md), [`work-pool.md`](work-pool.md)). The runtime puts a stage's checks
and a command stage's command through it by itself; `ofs exec` does the same for any command.

### `ofs exec [--weight <n|all>] [--name <label>] -- <command…>`

Runs a command when the pool has room for it. For a coding agent inside a turn (its test and
build commands) and for a person in any shell.

```sh
ofs exec -- npx vitest run test/runtime/work-pool.test.ts
ofs exec --weight all -- npm run check
ofs exec -- "npm run build && npm test"     # one word with a blank in it is a shell line
```

- The command gets this terminal's input and output and `OFS_UNITS`, the units it was granted,
  so a tool can be told how wide to run (`make -j$OFS_UNITS`). The exit code is the command's;
  a command ended by a signal reports 128 plus the signal's number, as a shell does.
- An interrupt, a termination or a hangup sent to `ofs exec` is handed on to the command and
  everything it started. No command outlives its `ofs exec`: when `ofs exec` is killed where it
  cannot hand a signal on (`kill -9`, or a kill of the group it runs in), the command's group is
  asked to end, and killed two seconds later. A program that leaves that group (a daemon)
  goes on. On Windows a killed `ofs exec` leaves its command running.
- When it has to wait it prints one line to standard error
  (`ofs exec: waiting for the machine's work pool (30 of 30 units in use: check checkpoint of t-k3m9qa, 10; …)`)
  and one when the wait is over (`ofs exec: waited 42 s, running now`). Nothing is printed for a
  command that starts at once.
- `--weight` is the units the command takes: a whole number, `all` for the whole pool, or `0`
  to run without the pool. Left out it is 1. After three runs of at least two seconds the pool
  charges the same command what it measured (its processor time over its wall time) when that
  is more, unless `limits.work.weights` is `declared`; `all` is always kept. The same command means the same
  words, with every path written as one: `npx vitest run a.test.ts b.test.ts` and
  `npx vitest run c.test.ts` are one command, `npx vitest run` is another.
- `SIGINT`, `SIGTERM` and `SIGHUP` are handed on to the command and everything it started.
  Cancelled while it waits, it leaves the pool and exits with 128 plus the signal's number. A
  process that is killed outright loses its place to the next one that looks.
- The command runs in a process group of its own: it can print to the terminal and read what is
  piped to it, and it cannot read the keyboard.
- Under a command that already holds units (a check that calls `ofs exec`; `OFS_UNITS` is set),
  the command runs at once and is not counted again.
- It finds the task it runs for from `OFS_TASK_ID`, which the runtime sets for the commands it
  runs, when this home has a workspace for that task, and else from the folder it is in (a
  task's workspace, or the checkout its proof commands run in). In an agent's session
  (`OFS_AGENT_SESSION` is set, as it is for a proof command) only the folder counts, so an agent
  cannot take the turn of another task by naming it. That is a guard against a shortcut and not a
  wall: a command started in another task's folder counts as that task's. It reads no machine
  config.
- In a command the runtime runs (a stage's command, a check, a gate's `openIf`, a step), `ofs` is
  always the CLI of the runtime that runs it, on that runtime's home: the runtime puts a folder
  with it (`$OFS_HOME/cli/<hash>`) first on the command's `PATH`, on macOS, Linux and Windows. No
  `ofs` has to be installed for that.
- On Windows there are no signals to hand on and no processor time is measured,
  so weights there stay as given.

### `ofs pool [--history] [--json]`

Shows the pool: its size and why it is that, who holds units and since when, and who waits.

```text
work pool: 25 of 30 units in use
  size 30: fixed (limits.work.units, or one unit a core); weights: learned from what commands measure
holding:
  12  check checkpoint  t-k3m9qa  for 41 s  pid 40211
  12  check check  t-w92jtv  for 12 s  pid 40211
   1  npx vitest run test/exec/gates.test.ts  t-d235sm  for 3.2 s  pid 41876
      went before check checkpoint of t-hwgb62: its earlier runs took at most 12 s, and that one was expected to wait another 48 s
waiting:
  12  check checkpoint  t-hwgb62  since 75 s  pid 40211
  12  npm run build  t-w92jtv  since 4.1 s  pid 41902  turn after t-m8x2vc
  12  check check  t-m8x2vc  since 2.6 s  pid 40211
```

`turn after <task>` is in the row of a waiter that waits for its turn: a command of that task
asked later and goes first, because that task's last grant is longer ago
([`work-pool.md`](work-pool.md#whose-turn-it-is)) or because it is
[a task that goes first](work-pool.md#a-task-that-goes-first). The command it names still waits
and takes no more units than this one (or any number, for a task that goes first), or holds
units it was granted when there was room for either of the two and not for both. That can also be
because only that one was expected to end before a heavy command could start (next paragraph). It reads `turn after a command of no task` when that command is a
person's. In `--json` it is `turnAfter`, absent in every other row.

The line `went before …` is under a command that was let through before one that had waited past
the 60 s limit, because it was expected to have ended before that one could start and took units
that one can do without
([`work-pool.md`](work-pool.md#while-a-heavy-command-cannot-start-anyway)). It names that command
and the two times as they were at the grant: the longest of the earlier runs, and how long the
other was expected to go on waiting for its units. In `--json` it is `wentBefore` (`label`,
`taskId`, `longestMs`, `startsInMs`), absent in every other row.

`--history` adds what the pool measured, one entry for each command it has seen (at most 200,
the last 20 runs of each, nothing older than 14 days): the runs, and the medians of wall time,
processor time of the command's whole process tree and wait, the units it is charged once three
runs are in, and the last exit code. `--json` prints the same record
(`PoolStatus`, `src/runtime/work-status.ts`); the control room reads it from `GET /api/pool`.
On Windows no processor time is measured: the first lines say
`weights: as declared (processor time is not measured on Windows)`, the record has
`cpuMeasured: false`, and each measured command reads `processor not measured`.
It reads and changes nothing. A task that waits for the pool also says so in its `waiting`
field (`ofs show`, `ofs tasks`):
`waiting: for 10 work units to run check checkpoint (30 of 30 in use)`.

## Recording what was done from outside

What a person or an agent does to a task from outside the factory belongs in the task's record.
The runtime notices some pushes and merges by itself
([`delivery.md`](delivery.md#what-the-runtime-notices)); anything else is recorded by whoever did
it, with `ofs note`. A push or a merge it noticed as well counts once in the numbers, so
telling it is never wrong. It appends one event, `task.intervened`
([`events.md`](events.md#what-was-done-to-a-task-from-outside)), and changes nothing about the task.
What was found in its change after the merge is recorded with another command, `ofs qa`.

### `ofs note <task> ["<text>"] [--kind <kind>] [--branch <name>] [--commit <sha>] [--as <delegate>] [--json]`

Records what was done, in words, for a task in any status, one that runs included.
The words are required, except for a [take](#a-take). No agent is sent them: to write to an agent, use
[`ofs say`](#ofs-say-task---to-worker---after-turn-words---as-delegate---json).

```sh
ofs note X-search "reran the Windows check by hand" --kind rerun
```

| `--kind` | What was done |
| --- | --- |
| `note` | Anything else; the default |
| `push` | Commits were pushed to the task's branch |
| `merge` | Its pull request was merged or queued |
| `rerun` | A failed check was run again on the forge |
| `config` | The machine's config was changed while the task was open |
| `worktree` | Its worktree was edited between turns |
| `take` | Its work was taken to another branch by hand ([below](#a-take)) |

Any other word is refused, and the message names the kinds.

#### A take

`--kind take` names the branch the work was taken to, with `--branch`. It records only: it makes no
branch, moves nothing and does not look whether the branch exists.

```console
$ ofs note t-k3m9qa "finished there by hand" --kind take --branch rescue/search
recorded for task t-k3m9qa in web-factory: work taken to branch rescue/search at commit 9f1c2b4e7a08 in example-org/web
  the task is unchanged (failed); see it with: ofs show t-k3m9qa
```

- `--commit` is the commit that was taken, full or abbreviated. It must be in one of the task's
  repositories, looked for as [`ofs resolve --commit`](#ofs-resolve-task---note-text---commit-sha---as-delegate---json)
  does. The full id is recorded, with the repository.
- Without `--commit` it is the last commit of the task's branch. The command is refused when no
  commit of the task's own is found there, and when the task has commits in several repositories:
  the message then lists them.
- The words say why. They may be left out.
- It is **refused for a task a worker is running**, because the worker can still change the work.
  Record the take when the task waits at a gate or has ended. A task that no runner holds is not
  being run, whatever its status.
- `--branch` and `--commit` are refused with any other kind.

### `ofs take`

The old spelling of `ofs note --kind take`, for one version: `ofs take <task> --branch <name>
[--commit <sha>] [--text "<why>"]` records the same and says what to write.

### `ofs qa <task> [accepted | returned | not-checked] [--found "<what>"] [--from <file>] [--fix] [--json]`

Records what was found in a task's change after it was merged;
[`review.md`](review.md#what-was-found-after-the-merge) says what that is for. It appends one event
to the task's log, `qa.recorded` ([`events.md`](events.md#what-was-found-after-the-merge)), and
changes nothing about the task: its status, its numbers and where it goes stay as they are.

```console
$ ofs qa 411 returned --found "the save button does nothing" --severity high --category regression
recorded for task t-k3m9qa in web-factory: cycle 1 returned by alex (person) via cli, 1 finding
  start a task for it with: ofs qa t-k3m9qa --replaces 1 --fix
  or, in a factory that requires acceptance criteria, with: ofs run "<request>" --factory web-factory-1a2b3c4d --criteria <file> --caused-by t-k3m9qa
  the task is unchanged (completed); see its checks with: ofs qa t-k3m9qa
```

A check ends as `accepted` (it found nothing), `returned` (it found a problem) or `not-checked`
(it could not be made). A returned one has at least one finding, and the two others have none.
Without a result, and with no option but `--json`, the command lists the checks of the task, and for
each returned one that has no task yet how to start it, or what the log lacks for that.
`ofs show` has one line for them, and all of them in the field `qa` with `--json`.

`<task>` is a task id or a ticket key, and also what the task landed: its merged commit (at least 7
characters of it), or its pull request's number (`411`, `#411`) or address. That is looked up in
what the logs of the tasks say they landed: a stage that ended with `result: merged`, the commit
of `ofs resolve`, or a merge that was noticed or recorded; no forge is asked. When no task landed
it, or several did, nothing is recorded and the message says so. A word that is a ticket key is read
as one first: where keys are plain numbers, write `#411` for the pull request. For a change somebody merged by
hand and the runtime did not see, record the merge first: `ofs note <task> "<text>" --kind merge`.

| Option | What it says |
| --- | --- |
| `--found <what>` | What is wrong |
| `--severity <severity>` | `high`, `medium` or `low` |
| `--category <category>` | What kind of problem it is, from [the list of the review's findings](review.md#the-kind-of-each-finding) |
| `--shown <how>` | How it was seen: a command, a test, a picture's name |
| `--review <said>` | What the task's reviewer had said of the same problem: `blocked`, `noted` or `silent`. Left out, it reads as "not compared", or as "not sorted yet" where severity and category are missing too: nothing guesses it |
| `--cause <cause>` | How it is known that this task caused it: `first-red` (a test is green before the task's commit and red from it on), `reproduced` (the same steps pass before it and fail after it) or `said`, which is how it reads when left out |
| `--before <sha>` | The commit before, which `first-red` and `reproduced` need and `said` does not take |
| `--commit <sha>` | What was looked at; else the commit the task landed. An abbreviated one must be found in the task's repositories, a full one is taken as it is |
| `--note <text>` | Anything else about the check |
| `--run <text>` | One line of at most 100 characters that groups the checks one QA run made on several tasks |
| `--replaces <cycle>` | Corrects the check with this number |
| `--from <file>` | Reads the check from a file, in place of the options above |
| `--fix` | Queues one new task for what was found |
| `--as <delegate>` | Records it as that delegate's ([below](#who-may-record)) |

**Several findings** go in a file with the fields of the event. The result may be in the file or on
the command line:

```json
{
  "result": "returned",
  "note": "on a phone",
  "findings": [
    { "what": "the save button does nothing", "severity": "high", "category": "regression",
      "file": "src/save.ts", "line": 12, "shown": "npm run e2e", "review": "silent" },
    { "what": "the hint names the wrong key", "severity": "low", "category": "false-statement" }
  ]
}
```

**A correction** is a second record with `--replaces`: it has the number of the check it takes the
place of, readers show it instead, and the log keeps both. Nothing is edited or deleted.

**`--fix` starts one new task**; the checked one is never opened again. The new task's request is the
findings, it says what caused it, and the check names it: the same link as
[`ofs run --caused-by`](#ofs-run-request---factory-f---stage-s---risk-lowmediumhigh---effort-l---criteria-file---name-n---ticket-k---onto-t---branch-b---lands-in-b---caused-by-t---attach-file---detach---json) leaves.
The task and the check are written together or not at all. It starts from and lands on the
[branch](delivery.md#the-branch-of-a-task) the checked task's log names, and on the factory's usual one
when the log names none or that branch is gone by now. It is queued, not run here, and the log
must record that the checked task landed. `ofs qa <task> --replaces <cycle> --fix`, with nothing
else, starts it for a check that was recorded before; a check that has a task already gets no
second one. With `--fix` a finding may lack its severity and category, which then read as "not
sorted yet" until a correction sets them. A factory that requires criteria refuses `--fix`: write
them, and start the task with `ofs run --criteria <file> --caused-by <task>`, which records a check
of its own on the causing task.

The task must have ended, and be completed or have landed. A check that breaks a rule is refused
with what is allowed.

### `ofs qa check <task> [--commit <sha>] [--as <delegate>] [--json]`

Queues one task in which an agent, another one than the reviewer where the machine names one, tries to
break the change after it was merged. [`review.md`](review.md#an-agent-that-checks-after-the-merge) says what the agent is given, who
it is and what it costs.

```console
$ ofs qa check 411
queued task t-q7w2zc "Check: Save button" in web-factory: it checks task t-k3m9qa "Save button" at commit 3f1c0a9d2b44
  no runner is running; start one with: ofs start (or run it here with: ofs resume t-q7w2zc)
  the checked task is unchanged (completed); what is found is listed by: ofs qa t-k3m9qa
```

`<task>` is what `ofs qa` takes: a task id, a ticket key, the merged commit or the pull request.
`--commit <sha>` names the commit to check, for a task whose log says that it landed and not with which
commit. The commit must be in this machine's checkout: the runtime does not fetch it. `--json` prints
`task` (the new task), `checks` (the finished one), `commit` and `before`. When the task was opened again and
the log records no landing of its present round, the commit of the last round that landed is checked; the
output says which round that is, and `--json` has it as `round`.

It is refused, and nothing starts, when the task has not finished, landed nothing or is itself a check,
while another check of it has not ended, and in a factory without a stage that has
`x-ofs.checkMerged`; the message names what to add. When the check has ended, the command starts another one,
which is the task's next cycle. Anyone may start one, as with `ofs run`.

### Who may record

Anyone: a person, with or without a terminal, and an agent, in a coding agent's shell or in a turn
of a task. The event says which (`by` is `human` or `agent`). With `--as <delegate>` it is recorded
as that delegate's; the name must be declared under `delegates` in the machine config
([`config.md`](config.md#fields)), and no rule of it needs to cover the task. An agent that works
in a turn of a task is nobody's delegate, so there `--as` is refused; without it the record is made.

`<task>` is a task id, or a ticket key of the factory the current directory chooses. `ofs show`
lists what `ofs note` recorded under `done from outside the factory`, and `ofs show --json` as
`interventions`; `ofs log` has a line for each. `--json` prints the task's id and the record. Run
twice, a command records twice. A refusal exits with 2 and records nothing.

## Saying something of a commit

### `ofs mark [<mark> <green|red> --commit <sha>] [--task <task> ...] [--link <url>] [--note <text>] [--factory F] [--as <delegate>] [--json]`

Says that a mark of the factory's [states](execution.md#states-of-a-task) is green or red for a
commit. A green one goes to every task whose landed change the commit holds; a red one goes to the
tasks `--task` names, and to none without it ([`execution.md`](execution.md#marks)).

```console
$ ofs mark main-checks green --commit 3f1c0a9d2b44 --link https://ci.example/runs/7
main-checks is green for commit 3f1c0a9d2b44 (https://ci.example/runs/7)
  given to t-k3m9qa, t-p7w2dn
$ ofs mark main-checks red --commit 91be02c7aa10 --task t-q7w2zc --note "two tests fail"
main-checks is red for commit 91be02c7aa10: "two tests fail"
  given to t-q7w2zc
```

`--task` takes a task id or a ticket key, and may name several; with a green mark each must have
landed with the commit or before it. `--note` is one line of at most 300 characters and `--link`
an http address. The commit must be in this machine's checkout: the runtime does not fetch it. A
landed task whose own commit is not known there gets no mark, and the command names it.

The same command run again gives the mark to the tasks that landed since and lack it. When there is
none, and the last thing said of that mark and commit was the same result, it records nothing and
says so, also when only the link or the note is another. It writes everything at once, so one that
is stopped has recorded all of it or nothing.

Without arguments it lists the last 20 things that were said of commits, those on no task included.
`--json` prints what was `said` (with its `tasks`), whether it was `unchanged`, and the tasks passed
over as `unknown`; for the list, the entries themselves.

A mark under `marks` may be given by anyone: a person, with or without a terminal, or an agent. One
under `personMarks` is a person's, at a terminal, or a delegate's with the command
[`mark`](#a-delegate-that-is-given-a-command-ofs-retry--reopen--cancel--resolve--say-task---as-delegate).
A refusal exits with 2 and records nothing.

### `ofs done [<version>] [--wrong <task>=<text> ...] [--factory F] [--as <delegate>] [--json]`

Marks a released version done: each task in it that waits for a mark a person gives gets the mark, and each
task named with `--wrong` is opened again with the text as the reason
([`execution.md`](execution.md#marking-a-version-done)). The [Inbox](ui/inbox.md#a-version) does the same.

```console
$ ofs done
1.4.0  Tested  4 tasks
  task t-k3m9qa "Export notes as a file": Open an exported note from a link
  task t-p7w2dn "Search in the palette": Search #draft in the palette
  task t-q7w2zc "Long files in the editor": Edit line 200, check the preview
  task t-x4n8vb "Choose the notifications": Settings, Notifications
$ ofs done 1.4.0 --wrong t-p7w2dn="It finds the word draft too"
1.4.0: 3 done, 1 reopened
  done: t-k3m9qa, t-q7w2zc, t-x4n8vb
  task t-p7w2dn is open again: round 2 begins at implement, on its next run (ofs resume t-p7w2dn, or a runner)
```

Without a version it lists what waits and what to try, and changes nothing; anyone may run that. The
version is its name or its commit. `--wrong` takes a task id or a ticket key, an equals sign and what is
wrong; it takes several, so write it after the version. A task it does not name is done.

It writes everything at once, so one that is stopped has recorded all of it or nothing. The same command
run again records nothing and says so. When something else was said of a task meanwhile it is refused, exits with 2
and records nothing.

It is a person's, at a terminal, or a delegate's with the command
[`mark`](#a-delegate-that-is-given-a-command-ofs-retry--reopen--cancel--resolve--say-task---as-delegate), and
`reopen` as well with `--wrong`. `--json` prints the versions that wait, or for an answer the tasks that are
`done` and `reopened`, and whether it was `unchanged`.

## Correcting the model of past turns

A script of this repository, since it is rarely needed. In a checkout, after `npm run build`:

```sh
node scripts/correct-models.mjs <file> [--add] [--factory <factory>] [--json]
```

A turn's event names the model its adapter reported, or else the one the worker asked for, which
can be an alias (`opus`) that says no version. When the version is known from somewhere else, the
script adds it to the log. The file has one line for each agent session:

```
<session id>, <model>, <where that is known from>
```

The third part is free words and may hold commas; empty lines are passed over. Without `--add` the
script only says what would change: how many turns of how many tasks, and the cost that moves, by
model, as the spend report counts it.

```console
$ node scripts/correct-models.mjs models.txt
would correct 4 turns of 2 tasks in web-factory; cost that moves: $5.4500 reported
  opus -> claude-opus-5: 2 turns, $5.0000 reported
  sonnet -> claude-sonnet-5: 1 turn, $0.4000 reported
  haiku -> claude-haiku-4-5-20251001: 1 turn, $0.0500 reported
nothing was added; add it with: node scripts/correct-models.mjs models.txt --add
```

With `--add` each of those turns gets a `turn.corrected` event ([`events.md`](events.md)) with the
model, the third part of the line and who ran the script; anyone may, a person or an agent. No
event is changed or removed: `ofs log` shows the turn as it was recorded and the correction. The
corrected model is read by the spend report, by the numbers of Metrics that are split by model, by
the line `ofs show` has for each turn (`reportedEffort` with `--json`) and by the stage visits of
the task's page. What names the model of something else than a turn keeps the recorded one: who
made a decision, in `ofs show` and on the task's page, and who gave a review in its evidence. The
last correction of a turn stands, so a wrong one is put right by another file.

Every completed turn of a named session that stands under another model is corrected, one whose
event names a version too: read the list before adding. A turn that already stands under the
file's model is passed over, so a second run with the same file adds nothing. The corrections of a
file are added together or not at all. The file is refused (exit 2, nothing added) when a line
names a session the log of the factory does not have, when a line lacks one of its three parts or
holds a control character, and when two lines name one session with two models; each message names
its line.

`--factory` chooses the factory as for `ofs run`. `--json` prints `factory`, `added`, `turns`,
`tasks`, `cost` and `models` (`from`, `to`, `turns`, `cost` each).

**From Claude Code's transcripts.** `scripts/claude-code-models.mjs` writes such a file for the sessions of a factory whose turns name
an alias (a name without a digit):

```sh
node scripts/claude-code-models.mjs --factory <factory id> --out models.txt
```

It reads the factory's state and Claude Code's transcripts (`--transcripts <dir>`, by default the
folder `projects` of its config) and writes only the output file. A session whose messages name two
models gets no line and is listed with both. Also listed, without a line, are a session that has no
transcript or whose messages name no model, and a conversation with turns under an alias for which
the factory's records do not name one session.

### `ofs correct-models`

The old spelling of the script, for one version: it takes the same arguments, does the same and says
what to write.

## The queue

### `ofs queue <command> [--factory F] [--json] [--from <version>]`

The tasks that are planned: in lanes, in the Backlog and in drafts. What each of these
is, and what a change does to the order, is in [`queue.md`](queue.md). No command here starts a task: `ofs start`
does, [each in its turn](queue.md#which-task-starts).

```console
$ ofs queue lane add Search
added the lane Search (change 1)
version 1
$ ofs queue add X-help --title "The help page"
added X-help to Search (change 2)
version 2
$ ofs queue add X-index --title "Build the index"
added X-index to Search (change 3)
version 3
$ ofs queue add X-page --title "The page of results" --after X-index
added X-page to Search (change 4)
version 4
$ ofs queue move X-page --top
moved X-page to the top of Search, with X-index (change 5)
order now: X-index, X-page, X-help
version 5
$ ofs queue list
queue of shop-factory, version 5
2 slots: 2 for tasks, 0 for benchmarks, 0 for automations, 0 for repairs; 0 in use

Search  2 slots
  next: X-index: it has no request or no criterion
  X-index  Build the index  (needs details)
  X-page  The page of results  (needs details, waits for X-index)
  X-help  The help page  (needs details)

Backlog
  empty
```

| Command | What it does |
| --- | --- |
| `list` | The lanes, the Backlog and the drafts; for each lane what runs, which task is next and why it has not started, and who gets the next free slot. Under a task that is to be [checked again](queue.md#check-again) stands each reason. `--json` has every task in full |
| `show <key> [--document <name>]` | One task in full, or the text of one of its documents |
| `add <key> --title <text>` | Adds a task to the end of `--lane <lane>`, to its `--front`, or to the `--backlog` |
| `set <key>` | Changes what the options name, and nothing else. `--looked-at` says that its details were read again and still hold, which clears the mark [check again](queue.md#check-again); it can stand alone |
| `attach <key> <file...>`, `detach <key> <name>` | Attaches documents, or takes one away. One of the same name is replaced |
| `move <key...>` | Moves tasks together: `--top`, `--up`, `--down`, `--end`, `--before <key>`, `--lane <lane> [--front]`, `--queue [--front]` (the only lane, or the queue without lanes) or `--backlog`. The tasks of a whole feature pass the feature beside them with `--up` and `--down`. With `--dry-run` it says what would move and changes nothing |
| `drop <key>` | Decides against a queued task, or removes one from its draft |
| `restore <key>` | Brings back a task removed from its draft, or gives a changed one the text it had |
| `put-back <key>` | Lets a task that failed or was cancelled start again, as a new task. For a person |
| `pause [<key>]`, `resume [<key>]` | The whole queue, a lane (`--lane <lane>`) or a task. A task that failed or was cancelled can be paused, [changed and resumed](queue.md#changing-a-task-that-failed), which puts it back: that resume is for a person. `resume` also starts a queue that [stopped by itself](queue.md#when-starting-does-not-help) |
| `lane add <name>`, `rename <lane> <name>`, `delete <lane>`, `order <lane...>` | The lanes. `order` names each once |
| `lane slots <lane> <number> [--with <lane>]` | Gives a lane so many slots; the others share the rest. With `--with` that one lane gives or takes the difference; it is refused when the two do not have so many together |
| `slots <what> <number>` | `total`, the most of the factory's work that runs at once, for a person to set, or how many of those are kept for `benchmarks`, `automations` or `repairs`. Either gives the factory [a number of its own](queue.md#pauses-and-slots), and the command says what of `limits.parallelRuns` that leaves the other factories. More than they leave it is refused |
| `draft new <name> [--about <text>]`, `rename <draft> <name>`, `show <draft>` | Makes a draft, names it anew, shows it with what is new, changed and removed |
| `draft add <draft> <key> --title <text>` | Adds a task to a draft. `set`, `attach`, `move` and `drop` work on it as on any other |
| `draft commit <draft> [--lane <lane>] [--front] [--dry-run]` | Puts its tasks in a lane, in their order, and closes it. With `--dry-run` it says where they would sit and changes nothing |
| `draft discard <draft>` | Deletes a draft with its tasks |
| `draft done <draft>` | An agent says that it is done writing |
| `draft seen <draft>` | Marks what is new, changed and removed as seen |
| `history [<key>] [--limit <number>]` | Every change, or those of what a task says and where it stands, with who, when, and what each field was before and after: the newest 30, `0` for all |
| `undo <change>` | Takes back a commit, a move, a removed task, a deleted lane or a discarded draft, once |
| `import [--from-branch] [--requests <folder>]` | [Brings in plans kept as files](queue.md#bringing-in-plans-kept-as-files) |
| `export` | The queue as YAML, for a copy in git. Nothing reads it back |

`add`, `set` and `draft add` take `--request <text>` or `--request-file <file>`, `--criteria <file>` (read
as `ofs run` reads it), `--after <key>`, `--files <path>`, `--branch <name>`,
`--on <machine>`, `--feature <label>` and `--note <text>`; `add` and `draft add` also `--attach <file>`.
`--after`, `--files` and `--attach` may be given several times. With `set`, an empty text empties the
field, and `--after` and `--files` give the whole list anew. `<key>` is the ticket the task will have.

**A person and an agent may use every command** but these, and the history says which of them it was: `draft
done` is an agent's; `put-back`, the `resume` of a task that failed or was cancelled, and `slots total` are a person's, as is any `slots` command while the factory has no number of its own. A person may leave out `--from`. An agent gives it with every write but
`draft new`, `draft done`, `draft seen` and `import`: it is the version its last read or write printed. When
the queue was changed since, the command names each change, writes nothing and exits with 2.

Each command writes everything at once, so one that is stopped has written all of it or nothing. A
command that finds everything so already records nothing and says so. An `add` that is run twice is
refused the second time, since the key is there. A refusal exits with 2.
`--json` prints for a write its `version`, `change` (`null` when nothing was recorded), `summary`, the
tasks that `moved` along, `notes` and, for a move and a commit, the `order` of the place.
