# Delivery

What a task leaves behind for a person to merge: the task's branch on the remote and a pull
request. The runtime does it, not an agent.

A leaf stage worked by an agent can carry `x-ofs.deliver`. When that stage's checks have passed
and the runtime has made the stage's commit, the runtime pushes the task's branch and opens the
pull request, or updates the one that is already open. It is the last thing the step does, after
the commit, the evidence and the documents: a push is the one step of a stage that reaches
outside this machine, so everything that can still reject the attempt happens before it. Nothing
else of the delivery is an agent's: the agents' permission policy denies `git push` and every
`gh pr` (and `glab mr`) subcommand that opens or changes a pull request, `gh api` with a writing
method included, while reading one stays allowed ([`harness.md`](harness.md)); a test says so.

This is the first part of patch 0.2.4 ([`roadmap.md`](roadmap.md)). It delivers **one repository
per task** and writes a plain description. The description of decision 251 (the ticket, the
approach, the key functions and the test plan built from the log) and stacked pull requests are
the two parts after it.

## What a factory declares

```yaml
    deliver:
      worker: implementer
      prompt: Write the title and the summary of the pull request.
      outputs: The title and the summary of the pull request.
      x-ofs:
        deliver:
          base: main      # optional; default: the default branch the remote reports
          draft: false    # optional; default false
      to: end
```

`x-ofs.deliver: true` is the same as `deliver: {}`. An unknown key under it is refused at
`ofs validate`, and so is `x-ofs.deliver`

- on a stage that holds nested stages (`x-ofs/deliver-on-scope-stage`),
- beside `x-ofs.run` (`x-ofs/deliver-with-run`): a command stage runs no turn, and the title and
  the summary are a turn's outputs,
- beside `x-ofs.review` (`x-ofs/deliver-with-review`): both set the stage's outputs, and a review
  stage may not change the files it would deliver,
- beside `x-ofs.outputSchema` (`x-ofs/deliver-with-output-schema`): the runtime sets the outputs
  of a delivering stage,
- in a factory whose task workspace holds several repositories
  (`x-ofs/deliver-several-repositories`): this part delivers one repository per task, and the
  part of 0.2.4 that builds stacks delivers a change that spans several.

**The stage's outputs** are the runtime's, as a review stage's are: `title` (at most 120
characters) and `summary` (at most 4000). A reply that does not match is rejected and the stage is
asked again, within `x-ofs.maxAttempts`.

[`examples/deliver-factory`](../examples/deliver-factory) implements, reviews and delivers.

## What a person sets up

- **`gh`**, the GitHub command line tool, on the `PATH` of the commands the runtime runs, signed
  in for the host of the remote: `gh auth login --hostname github.com`. `ofs doctor` checks both
  for every registered factory that declares a delivery, and prints no credential. It reads the
  host from the remote a delivery would choose — the same rule as below, `origin` or the
  checkout's only remote — so the host it checks is the host the push would use.
- **The environment.** `gh` and `git` run with the cleaned environment of a command the runtime
  runs ([`config.md`](config.md)): the fixed list and the names of `commands.env.pass`. `HOME`
  (`USERPROFILE` and `APPDATA` on Windows) is in the fixed list, so a `gh auth login` on this
  machine is found. A sign-in that lives in an environment variable instead
  (`GH_TOKEN`, `GITHUB_TOKEN`) reaches `gh` only when the machine config passes it:

  ```yaml
  commands:
    env:
      pass: [GH_TOKEN]
  ```

  The runtime never reads, prints or logs a token, and never writes a remote URL anywhere: a URL
  can carry a credential, so the log names a remote by its repository (`owner/name`), the remote's
  name in the checkout and its host.
- **A checkout of the repository** (`ofs checkout <owner>/<name> <dir>`), as every task needs.

## The push

- **What is pushed:** exactly `refs/heads/<the task's branch>`, as one refspec with the same ref
  on both sides, so neither git's push default nor a configured upstream can widen it. The
  target branch is never pushed, and no other ref is (decision 234).
- **The branch name** comes from the task's log (`workspace.prepared`), never from a file an agent
  can write (decision 235).
- **Where to:** the remote the task's checkout was cloned from. The runtime takes the one worktree
  the task's log names, and in it the remote `origin`; a checkout with no `origin` and exactly one
  remote uses that one, and a checkout with several remotes and no `origin` is refused. When the
  remote's URL is a forge URL it must be the repository the log names — its owner, its name, and
  its **forge** when the repository declares one, matched by the registry's own rule
  (`remoteMatches`, the one a checkout mapping uses), so a task recorded as `github:owner/name` is
  never pushed to another forge that happens to have the same path. A URL that is not a forge URL
  (a local path, which the tests use) has no host and is not checked. Both addresses of the
  remote are held to this, the one git fetches from and the one it pushes to
  (`remote.<name>.pushurl`, `url.<base>.pushInsteadOf`), and a remote that fetches from a forge
  and pushes to a path, or the reverse, is refused: an agent can write the checkout's git
  configuration. `gh` is given the repository outright (`--repo host/owner/name`) for the same
  reason (decision 299).
- **Never forced.** A push the remote refuses as not fast-forward fails the stage's attempt with a
  message that says the remote moved and names the branch. Take the remote's commits into the
  branch (`git fetch` and merge) and let the stage run again. The force push with lease at a gate
  of decision 234 is left for the part of 0.2.4 that needs it; this part never forces a push and
  has no option to.
- Hooks of the checkout do not run (`core.hooksPath` points at nothing, `--no-verify`), and git
  never asks for a password (`GIT_TERMINAL_PROMPT=0`).

## The pull request

With `gh`, in the task's worktree and with no `--repo`: `gh` resolves the repository from the same
remote the push used.

1. `gh pr list --head <branch> --state open --limit 1 --json number,url,isDraft` — is one open?
2. If none: `gh pr create --head <branch> --base <base> --title <title> --body-file <file>`, and
   `--draft` when the stage asks for one.
3. If one: `gh pr edit <number> --title <title> --body-file <file>`.

So a stage visited again, a retried task and a process restarted after a crash never open a second
pull request. An update does not change the draft state of a pull request that exists:
`x-ofs.deliver.draft` says only how one is opened.

The description is written to a file under `$OFS_HOME/factories/<id>/deliver/<task>/`, which only
the runtime and `gh` read, so no text an agent wrote is ever part of a command line.

### The description

In this part it is plain: the summary the stage returned, and one footer line that says the
runtime wrote it, with the task id. The summary is escaped, so text an agent wrote holds

- no HTML tag: every `<` and `>` is written as an entity, and Markdown renders the character;
- no mention of a person: the at-sign of a mention (`@name` at the start of a word) is dropped, so
  a summary notifies nobody. An address (`team@example.com`) is not a mention;
- no control character (a line break and a tab stay).

The title is made one line the same way. One function of one module builds the whole body
(`src/deliver/body.ts`); part 2 of patch 0.2.4 replaces it.

## When it cannot be done

The attempt fails and the stage is asked again (within `x-ofs.maxAttempts`), with a message that
names the cause and what to do. `deliver.failed` carries the cause as one word:

| Cause | What happened |
| --- | --- |
| `gh-missing`, `git-missing` | The tool is not on the `PATH` of the commands the runtime runs |
| `not-signed-in` | `gh` is there and not signed in for the host; the message gives the `gh auth login` command |
| `repository-unreachable` | `gh` cannot reach the repository (unknown, no access, or the checkout has no forge remote) |
| `remote-moved` | The remote refused the push as not fast-forward |
| `no-worktree`, `no-remote`, `no-base` | The task has no single worktree, no remote to push to, or no target branch |
| `push-failed`, `gh-failed` | Anything else `git` or `gh` reported |
| `bad-outputs` | The stage's outputs hold no title and summary |

The push happens before `gh`, so a delivery that fails at the pull request has already put the
work on the remote: nothing is lost.

## The crash rule

`deliver.started` is written on its own, in its own transaction, right before anything is pushed.
A log that holds it with no `deliver.pushed`, `deliver.pull_request` or `deliver.failed` after it
says the runtime died mid-delivery. **The next process does the delivery again**, and says so
(`deliver.started.again: true`): pushing the same branch again changes nothing, and "find, then
create or edit" finds the pull request the dead process opened and updates it. The log shows
both deliveries.

## Where a task may start

`ofs run --stage` and `start_task`'s entry stage cannot enter

- at a stage that declares `x-ofs.deliver`, or
- at a stage from which a stage that declares it is reached along the blueprint's edges without
  passing a stage that declares `x-ofs.review` or a stage that carries at least one gate.

The entry stage itself counts as such a guard, so entering at the review stage before a delivery
is allowed: its review still runs. A gate of the delivering stage is no guard — a completion gate
opens after the stage's work, and the delivery is part of that work. Either refusal is a usage
error (exit 2, an error result for `start_task`) and names the stage (decision 296).

"Reached along the blueprint's edges" means the transitions the executor makes and no others:

- a stage's own edges, to a stage of its scope;
- `end`, which leaves the scope and continues at the **holder's own edges** — not at the holder's
  `start` edges, because a scope that has ended is not entered again, so another entry of that
  scope is not within reach;
- a scope stage's `start` edges, on the way **in**.

So a review or a gate guards what follows its stage, never what is inside it: a gate on a scope
stage opens when the scope has ended, so a delivering stage **inside** that scope is still
reached unguarded, and an entry into the scope is refused. Leaving the scope, on the other hand,
passes that gate, and what follows it is guarded.

## What a reader sees

- `ofs show <task>` prints the pull request: its URL, number, head, base and whether it is a
  draft. `ofs tasks --json`, the MCP task record and the control room's API for a task carry the
  same record, read from the log; the task page shows it as a link.
- `ofs log <task>` has one line per delivery event.
- The events and their fields are in [`events.md`](events.md): `deliver.started`,
  `deliver.pushed`, `deliver.pull_request` and `deliver.failed`.
- There is no cache column for a delivery (decision 295), so `rebuildTaskState` and
  `ofs verify` have nothing new to compare: the log is the only place it is written.
