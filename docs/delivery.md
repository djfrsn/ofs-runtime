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
method and every `gh stack` subcommand included, while reading one stays allowed ([`harness.md`](harness.md)); a test says so.

This is patch 0.2.4 ([`roadmap.md`](roadmap.md)). It delivers **one repository per task**, writes
the description of decision 251 (the ticket, the approach, the key functions and the test plan
built from the log), and puts the pull request of a task that was started on top of another task
into a stack with its parents' ([below](#a-task-on-top-of-another-task)).

## What a factory declares

```yaml
x-ofs:
  tracker:                                              # optional; the factory's issue tracker
    name: Jira
    url: https://example.atlassian.net/browse/{key}

blueprint:
  # ...
    deliver:
      worker: implementer
      prompt: Write the pull request's description of this change.
      outputs: The title, the summary, the approach and the key functions.
      x-ofs:
        deliver:
          base: main      # optional; default: the default branch the remote reports
          draft: false    # optional; default false
          review: false   # optional; default false: close with the factory's own review
          as: team-bot    # optional; default: this machine's own gh sign-in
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

**The stage's outputs** are the runtime's, as a review stage's are (decision 301):

| Output | Limit | What it is |
| --- | --- | --- |
| `title` | 120 characters | The pull request's title, one line |
| `summary` | 1000 characters | What changed and why |
| `approach` | 1500 characters | A few short points a developer reads in a minute |
| `keyFunctions` | 8 entries of `{ path, name, why }` (200 / 120 / 200 characters) | The functions, types or files that carry the change |

Two more are the runtime's own, added to the stage's outputs when the delivery has finished, so a
later stage of the task reads the pull request's address from an output instead of guessing it from
a branch name (decision D-loop-2, `src/deliver/outputs.ts`):

| Output | What it is |
| --- | --- |
| `pullRequestUrl` | The address of the pull request that was opened or updated |
| `pullRequestNumber` | Its number |

They are written whenever `deliver.pull_request` is (a stack that could not be linked still fails
the attempt, and the pull request is open). An agent writes neither: the turn's outputs are
validated before the delivery runs, and these two are put on top of them when it is done. A later
stage reads one with `{{outputs.<the delivering stage>.pullRequestUrl}}` in `x-ofs.run.env`
([execution.md](execution.md#a-command-stage)), which is how the wait of
[`examples/review-loop-factory`](../examples/review-loop-factory) is told what to ask GitHub about
([review-loop.md](review-loop.md)).

A reply that does not match — an approach over the limit, a ninth key function, a missing field —
is rejected and the stage is asked again, within `x-ofs.maxAttempts`, like any invalid output.
The runtime adds a section to the stage's prompt that says what each one is for, so a factory does
not have to write it (`src/deliver/prompt.ts`).

**The stage's turn may not change files.** What is delivered has to be what was reviewed, so a
delivering stage's turn only writes those outputs: it is refused `edit`, `delete` and `move` as a
review stage's turn is (decision 284), and it is under the guard by result (decisions 285 to 287,
[`execution.md`](execution.md#turns-that-may-not-change-files)) — a change it makes anyway is
logged with its patch, undone, and the attempt is rejected with the files named. The commit that
is pushed is therefore the commit the review saw (decision 305).

**The factory's tracker** (`x-ofs.tracker`) is a name and the address of a key, with the key's
place marked exactly once as `{key}`. The address must be `https` and hold `{key}` once;
`ofs validate` refuses anything else (`x-ofs/invalid-tracker`). No tracker is built in, and a
factory that declares none still takes a task's ticket — it is then shown as text.

[`examples/deliver-factory`](../examples/deliver-factory) implements, reviews and delivers.

## What a person sets up

- **`gh`**, the GitHub command line tool, on the `PATH` of the commands the runtime runs, signed
  in for the host of the remote: `gh auth login --hostname github.com`. `ofs doctor` checks both
  for every registered factory that declares a delivery, and prints no credential. It reads the
  host from the remote a delivery would choose — the same rule as below, `origin` or the
  checkout's only remote — so the host it checks is the host the push would use.
- **The `gh stack` extension** (`gh extension install github/gh-stack`), only for a factory that
  has stacks: `ofs doctor` checks for it for each registered factory whose log holds a task
  started with `--onto` ([below](#the-stack)). A factory without stacks needs nothing of it.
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
  name in the checkout and its host. A stage that names an **identity** is the one exception to
  "the same environment": its `git` runs without the variables that identity could speak through
  ([below](#the-identity-a-delivery-acts-as)).
- **An identity**, only for a factory whose delivering stage names one (`x-ofs.deliver.as`):
  `identities` in the machine config says where that name's token comes from
  ([below](#the-identity-a-delivery-acts-as)). A factory that names none needs nothing of it.
- **A checkout of the repository** (`ofs checkout <owner>/<name> <dir>`), as every task needs.

## The identity a delivery acts as

A delivering stage can name the identity its `gh` commands act as:

```yaml
x-ofs:
  deliver:
    as: team-bot
```

A factory used by a team acts as a tool of the team, not as one person, and GitHub refuses
"request changes" and "approve" from the account that opened the pull request, so a factory that
reviews its own pull requests needs a second identity for that.

**The factory holds the name only.** `ofs validate` accepts any well-formed name (letters, digits,
`-` and `_`) wherever the factory is validated, so the same files are valid here and in CI. Where
that name's token comes from is this machine's statement, in `identities` of
`$OFS_HOME/config.yaml` ([`config.md`](config.md#fields)): the machine's own `gh` sign-in
(`source: gh`), a variable of the runtime's own environment (`source: env`), a program that prints
a token (`source: command`) or a GitHub App (`source: app`). The reserved name `default` always
means the machine's own `gh` sign-in, and a stage that names no identity acts as it: `gh` uses its
own sign-in exactly as it always has.

**Which commands run as it.** Every `gh` command of that delivery: `pr list`, `pr create`,
`pr edit`, `pr view` (of a parent's pull request), `extension list` and `stack link`. The token
is `GH_TOKEN` in the environment of each of those processes, with `GH_HOST` beside it when the
host is not `github.com`, and nothing else of the cleaned environment changes
([`config.md`](config.md#what-a-command-the-runtime-runs-sees-and-why)).

**`git push` is not changed by it, and cannot be.** The push keeps this machine's own git
credentials, whatever identity the stage names. The push is git's, and whose credentials git uses
is a separate question from which account opens a pull request: a token good for the API is not
the credential helper of a checkout, and nothing in the delivery needs them to be the same. An
identity for the push is its own decision and is not part of this patch (decision 325).

So the `git` of a delivery that names an identity runs **without every variable that identity
could speak through** (decision 330): `GH_TOKEN` and `GH_HOST`, which the runtime sets for
that step's `gh`, and the variable an `env` source reads its token from, whatever the machine
named it — even when `commands.env.pass` passes that name to the commands the runtime runs. All
of them are known from the name alone, so the one `git` of the delivery runs without them from its
first read of the remote on. Nothing else of the cleaned environment changes: `HOME`, a credential
helper and an SSH agent reach git exactly as they do for a delivery that names no identity. A
machine whose only git credential *is* `GH_TOKEN` (a `gh auth git-credential` helper with no
stored sign-in) has to give git one of its own — `gh auth login`, so the sign-in is under `HOME`,
or an SSH remote — for a factory that delivers under an identity.

**Nothing else is given the token.** Not an agent, not a check, not a gate's `openIf`, not a proof
command, not a command stage, not a `finally` step, not `git`, and not a `gh` call of a delivery
that names no identity. The token lives in the runtime's memory only — per identity, repository
and permissions, until shortly before the expiry the forge gave — and is never written to disk, to
the state store, to an event or to a log. Every text of a `gh` run made with it goes through the
runtime's credential scrub with that token and the App's JSON Web Token added to it, so neither
can reach an event, a log line or the message of a failed attempt.

One thing the runtime does **not** take back: a variable an `env` source names is a variable of
this machine's own environment, and `commands.env.pass` is this machine's own separate statement
about which of its variables every command the runtime runs may see. A machine that lists that
name there has said that its checks may see it, and the runtime honours both statements as they
are written — it adds no token of its own to any command, and it takes none of the machine's
variables away from them. Where the two statements meet, `git` is the exception above, because
there the runtime would otherwise be pushing under something it was told not to act as.

**A GitHub App.** The runtime reads the App's key file only to sign a JSON Web Token (RS256, with
`node:crypto`, issued a minute in the past and good for ten minutes), asks the forge for an
installation access token
(`POST /app/installations/{installationId}/access_tokens`) limited to the **one** repository the
delivery acts on and to the permissions a delivery needs — `pull_requests: write` and
`contents: read` — and uses that token. The address is the API of the delivery's own host:
`github.com` is `https://api.github.com`, another host is `https://<host>/api/v3`. The key file
must be absolute, must exist and must be outside every factory folder, task workspace and mapped
checkout of this machine ([`config.md`](config.md#what-a-command-the-runtime-runs-sees-and-why)).

**An identity this machine does not declare** is an on-machine error, the way an unmapped role is
([`review.md`](review.md)): `ofs validate` on this machine reports it as `identity/unmapped`,
`ofs doctor` reports it for each registered factory that uses it, and a delivery that meets it
**fails the stage's attempt before anything is pushed** (`unknown-identity`), with a message that
names the identity and the file to declare it in. A declared identity whose source does not answer
fails the attempt the same way (`identity-failed`), also before the push. The factory itself still
runs: the identity is needed by the delivery and by nothing else (decision 326).

`ofs doctor` names each identity a registered factory uses, the kind of source this machine
declares for it and whether that source answers, and prints no token
([`cli.md`](cli.md#ofs-doctor---no-sessions---offline---json)).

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
3. If one: `gh pr edit <number> --base <base> --title <title> --body-file <file>`.

So a stage visited again, a retried task and a process restarted after a crash never open a second
pull request. An update does not change the draft state of a pull request that exists:
`x-ofs.deliver.draft` says only how one is opened. It does set the **target branch**, because the
base of a task on top of another one changes when that task's pull request is merged or closed: the
base the log records is the base the pull request has (decision 316).

The description is written to a file under `$OFS_HOME/factories/<id>/deliver/<task>/`, which only
the runtime and `gh` read, so no text an agent wrote is ever part of a command line.

### The description

The runtime writes it, in this order, and the same form at creation and at every update
(decision 251). One module builds the whole body (`src/deliver/description.ts`), so there is one
place that decides what a reader of a pull request sees.

```markdown
## Summary

Adds greet() and its test.

Jira: [OFS-13](https://example.atlassian.net/browse/OFS-13)

Stacked on [#41](https://github.com/example/demo-app/pull/41).

## Approach

Start at greet.js: one function, called from index.js and nowhere else. The empty name was
left for a later task; the test covers it as skipped.

### Key functions

- [src/greet.js:12](https://github.com/example/demo-app/blob/9f1c0b6d3a5e47c18f2b90d4e6a7c3b812f5d904/src/greet.js#L12) — greet: the greeting itself

## Test plan

- [x] check tests: `npm test` — passed, exit 0
- [x] c1 greet(name) returns a greeting — proven by `node --test greet.test.mjs`
- [ ] c2 the message reads well — left for a person: read the new message in the diff

## Review

Verdict: approved, after 2 review(s).
What the last review found (1):
- low, src/greet.js:12: a name of its own would read better

Written by the ofs runtime for task t-k3m9qa: the summary, the approach and the key functions are the delivering stage's own words; the test plan is the runtime's own record.
```

Where each part comes from:

| Part | Where it comes from |
| --- | --- |
| **Summary** | The stage's `summary` output, escaped |
| **The ticket line** | The task's key and the factory's `x-ofs.tracker`; absent when the task has no key |
| **The stacked-on line** | The pull request of the task this one is on top of, as a link built from that task's `deliver.pull_request`; absent when the pull request is in no stack |
| **Approach** | The stage's `approach` output, escaped |
| **Key functions** | The stage's `keyFunctions`, each checked against the delivered commit and written as a link to its line |
| **Test plan** | The runtime's log: the checks it ran on the delivered commit and the criteria of the approved proof plan |
| **Review** | The log of the task's review stage; only with `x-ofs.deliver.review: true`, and last |
| The footer | The runtime, with the task id |

**The ticket.** The key belongs to the task: `ofs run --ticket <key>` or the `ticket` field of
the MCP tool `start_task`, recorded with `task.created`. A key is letters, digits, `-`, `_` and
`#`, at most 64 characters; a key that does not fit is a usage error before the task exists
(exit 2, an error result for `start_task`; decision 306), and it is percent-encoded
where it goes into the tracker's address. The line reads `Jira: [OFS-13](https://…/browse/OFS-13)`
with a tracker declared, and `Ticket: OFS-13` — text, with no link — without one.

**Key functions.** The runtime checks each entry against the commit it delivers: the path is a
file of that commit, and that file holds the name as a whole word. Each one becomes a link to
that file and line at the delivered commit — a permalink with the commit's full hash, built from
the host and `owner/name` of the remote the runtime read from the checkout itself. An entry that
does not check out **fails the stage's attempt** with a message that names it (`bad-key-functions`),
before anything is pushed, so the agent can correct it; the list a reader clicks through is never
wrong. No link is ever built from text the runtime did not check: a path must be a plain relative
path, and a remote whose URL is not a forge URL (a local path) has no host, so the entries are
written as text (decision 303).

**The test plan** is built by the runtime from its own log and from nothing an agent says. One
checkbox line for each check it ran on the delivered commit (the command and its result), and one
for each criterion of the approved proof plan with how it was proven ([`proof.md`](proof.md)). A
box is ticked only where the log holds a **passing result on the delivered commit**; a criterion
that is unproven, failed or left for a person keeps an empty box and says which of the three it
is, so whoever merges sees what is still theirs to check. A factory without a proof plan gets the
lines of its checks only, and one that ran neither gets one sentence saying so. A check that ran
on an earlier commit gets no line at all (decision 300).

**Review**, optional and last: **what was found and what was fixed**, read from the log of the
task's review stage ([`review.md`](review.md)) — the verdict, how many reviews there were, the
findings of every review before the last one line each, marked as raised in that review, and then
what the last review found. Off by default; `x-ofs.deliver.review: true` asks for it.

A finding of an earlier review is **not called fixed unless the log shows it**: the rule is that
the next review by the same stage does not list it again — the same file, the same line and the
same severity, which is all the log carries about a finding's identity. So an approving later
review that drops a finding, and a later review that no longer lists it, both read as fixed; a
finding the next review lists again is marked with that review's number and never as fixed
(decision 312):

```markdown
Verdict: approved, after 3 review(s).
What the reviews before the last found (3):
- raised in review 1: high, src/greet.js:2: no test — fixed (review 2 did not list it again)
- raised in review 1: low, src/greet.js:9: a name of its own — raised again in review 2
- raised in review 2: low, src/greet.js:9: a name of its own — fixed (review 3 did not list it again)
The last review found nothing to report.
```

**Text of an agent is escaped** before it goes into the description (decision 302), so
it cannot

- open or close a section: a line that would be a heading, a fenced block, a thematic break or a
  setext underline has its first character written as an entity (a bullet stays a bullet);
- write a checkbox or a link: `[` and `]` are entities, so `- [x] done` and `[text](url)` are
  text, and a bare address (`https://…`, `www.…`), which a renderer links by itself, keeps its
  punctuation as entities — a reader sees the address and can copy it, and nothing is clickable
  that the runtime did not build;
- carry an HTML tag: every `<` and `>` is an entity, and Markdown renders the character;
- mention a person: the at-sign of a mention (`@name` at the start of a word) is dropped, so a
  description notifies nobody. An address (`team@example.com`) is not a mention;
- carry a control character (a line break and a tab stay).

The runtime adds nothing else an agent wrote. The title is made one line the same way; it is an
argument of `gh`, never Markdown.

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
| `bad-outputs` | The stage's outputs do not hold the parts of the description |
| `bad-key-functions` | A key function the stage named is not in the delivered commit; the message names each one |
| `unknown-identity` | The stage names an identity (`x-ofs.deliver.as`) this machine does not declare; the message names it and the file to declare it in |
| `identity-failed` | The identity is declared and its source gave no token: the variable is not set, the program failed, the key file cannot be read or does not parse, or the forge refused the installation token |

The push happens before `gh`, so a delivery that fails at the pull request has already put the
work on the remote: nothing is lost. Everything that can still reject the attempt happens before
the push, the whole description included: a `bad-key-functions` attempt never reaches the remote,
and neither does one that could not act as the identity the stage names.

The stack is made **after** the pull request, so a failure there is its own event,
`deliver.stack_failed`, and not `deliver.failed`: the log keeps the `deliver.pull_request` of the
pull request that is open (decision 314). Its causes:

| Cause | What happened |
| --- | --- |
| `stack-extension-missing` | The `gh stack` extension is not installed; the message gives `gh extension install github/gh-stack` |
| `stack-failed` | `gh stack link` failed: not signed in, stacks turned off for the repository, or an error of the service; or an address the log holds is not a pull request's, and the command was not run (decision 319) |

## The crash rule

`deliver.started` is written on its own, in its own transaction, right before anything is pushed.
A log that holds it with no `deliver.pushed`, `deliver.pull_request` or `deliver.failed` after it
says the runtime died mid-delivery. **The next process does the delivery again**, and says so
(`deliver.started.again: true`): pushing the same branch again changes nothing, and "find, then
create or edit" finds the pull request the dead process opened and updates it. The log shows
both deliveries.

## A task on top of another task

Work that builds on a task whose pull request is not merged yet starts **on top of** it:

```sh
ofs run "Add the gift message to the order form" --onto t-k3m9qa
```

and the `onto` field of the MCP tool `start_task` does the same. The parent is named by **task
id**, never by a branch name a caller types: the runtime reads the branch from the parent's own
`workspace.prepared` event, which no agent can write (decision 307, the rule of
decision 235). It is recorded with `task.created` (`onto: { task, branch }`).

- **The workspace** of the child is prepared from the parent's branch instead of the repository's
  default branch, and the tip of that branch is the child's **base commit** — in
  `workspace.prepared` and so everywhere the base is read from the log: the red/green proof, the
  review diff and the risk tier ([`proof.md`](proof.md), [`review.md`](review.md)). A child's diff
  is its own change, not its parent's.
- **A parent that has not been delivered yet** (no `deliver.pull_request` in its log) is allowed:
  the child works on the parent's branch as it is now.
- **What a child does not get: later commits of the parent.** Its branch is cut once, when its
  workspace is prepared. A commit the parent makes after that is not in the child, and the
  runtime does not fetch, rebase or merge it in — taking a target's commits in by a merge is
  patch 0.2.6.

**Refused** as a usage error (exit 2, an error result for `start_task`), before the task exists,
each with its own message:

| What | Why |
| --- | --- |
| No task of that id on this machine | `--onto` names a task, and that one is not one |
| A task of another factory | A stack is built from this factory's own log |
| A task whose log holds no single git worktree (a queued task, a plain-folder workspace, several repositories) | A child is prepared from the one branch of its parent |
| A task that failed or was cancelled | Its branch is not work to build on |
| `--onto` together with `--stage` | A child's workspace is prepared from the parent's branch before any stage runs, so it starts at the blueprint's start (decision 308) |

### The pull request of a child

- **Its base is the parent's branch** (`--base <the parent's branch>`), not the default branch,
  while the parent's own pull request is open. `x-ofs.deliver.base` on the stage still wins when
  it is set, and then the pull request is not stacked at all — it does not sit on the parent's
  branch, so nothing is linked and `deliver.stack_skipped` says the base was declared
  (decision 309).
- **When the parent has no open pull request** at that moment — never delivered, or merged or
  closed since — the child is delivered against the stage's or the remote's default base as an
  **ordinary** pull request, `deliver.stack_skipped` says why, and nothing is linked. A pull
  request that is already open and was on the parent's branch is **retargeted** to that base by
  the same update that writes the description (`gh pr edit --base`, decision 316), so the
  log and the forge say the same thing.
- **A pull request that is already in a stack keeps its branch.** GitHub refuses to change the
  target branch of a pull request that is part of a stack, so the retargeting above cannot be
  done for a child that was linked before its parent's pull request was merged or closed. The
  runtime then updates the title and the description without the base, `deliver.pull_request`
  records the base the pull request really has, and `deliver.stack_skipped` says that it stayed
  there and that taking it out of the stack on GitHub lets the next delivery move it. The
  attempt does not fail (decision 320). Seen in a real run on 2026-12-19, with a closed parent;
  what GitHub does to a stack when a parent is merged was not tried.
- Whether a parent's pull request is open is asked of `gh pr view <number> --json
  number,state,url`, with the number from that task's own `deliver.pull_request`. A `gh pr view`
  that fails **fails the attempt**: the answer decides which branch the change goes against, and
  a pull request opened against the wrong branch is worse than an attempt that is asked again
  (decision 310).
- **The parent's branch is never pushed by the child's delivery.** The push stays exactly the
  task's own branch, as decision 234 says, whether the task is in a stack or not.

### The stack

After the child's pull request is opened or updated, the runtime runs **one** command of the
`gh stack` extension (`github/gh-stack`, decision 250):

```sh
gh stack link <url of the bottom pull request> … <url of this task's pull request>
```

- **URLs only, bottom to top.** The chain is the parents the log says are delivered and `gh` says
  are still open, read upwards from the direct parent and stopped at the first one that has none,
  then the child. Every URL comes from a `deliver.pull_request` event of this factory's log. A
  number, a branch name or anything else is never given: the extension reads a bare number that
  matches no pull request as a branch, and a branch name makes it push that branch and open a
  pull request by itself. The chain is walked whole, however long it is, and the walk ends at a
  task it has already seen: a stack is never cut short without saying so (decision 317).
- **It never runs `gh stack submit`, `sync`, `push` or `rebase`** (decision 250): they push every
  branch of the stack, and `sync` rebases and force-pushes them.
- **Making a stack and adding to one are the same command.** The runtime tells the two apart from
  its own log, not by asking GitHub: every child links its own pull request when it is delivered,
  so a chain whose open parents number more than one is already a stack and this command adds the
  new pull request to it. `deliver.stack_linked` says which it was (`result: created` or `added`)
  and carries the stack's own URL or number when the command printed one (decision 311).

**The extension** is looked for only when a delivery needs it, with `gh extension list`, which
names `github/gh-stack` whatever the command is called. A delivery that needs it and does not
find it **fails the attempt after the pull request is open**, with a message that gives

```sh
gh extension install github/gh-stack
```

and the next attempt links the stack without opening anything again (it finds the pull request it
opened and updates it). `ofs doctor` checks for the extension for each registered factory whose
log holds a task started with `--onto` — one row of the log answers that, so the check costs the
same on a log of any size (decision 313). Without stacks nothing needs the extension, and a
plain delivery calls neither `gh stack` nor `gh extension`.

**A failed `gh stack link`** — not installed, not signed in, stacks turned off for the repository,
an error of the service — never takes the pull request back and is never followed by another
`gh stack` command. `deliver.stack_failed` says what failed, the attempt fails, and the message
says the pull request is open and what to do. The pull request stays in the log, so the next
attempt updates it instead of opening a second one (decision 314).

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
  draft. It prints the task this one is on top of (`on top of: task t-… (branch ofs/t-…)`) and,
  under the pull request, the stack it is in — the URLs bottom to top, or `stack: none`.
  `ofs tasks --json`, the MCP task record and the control room's API for a task carry the same
  record, read from the log (`onto` and the stack's URLs); the task page shows the pull request as
  a link, and there is no view of its own for a stack.
- `ofs log <task>` has one line per delivery event.
- The events and their fields are in [`events.md`](events.md): `deliver.started`,
  `deliver.pushed`, `deliver.pull_request`, `deliver.failed`, `deliver.stack_linked`,
  `deliver.stack_skipped` and `deliver.stack_failed`.
- There is no cache column for a delivery (decision 295), so `rebuildTaskState` and
  `ofs verify` have nothing new to compare: the log is the only place it is written.
