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

This is patch 0.2.4 ([its plan](history/roadmap-2026-12.md#024-delivery-by-the-runtime)). It delivers **one repository per task**, writes
the description of decision 251 (the ticket, the approach, the key functions and the test plan
built from the log), and puts the pull request of a task that was started on top of another task
into a stack with its parents' ([below](#a-task-on-top-of-another-task)). Patch 0.2.5 adds the
**pull request artifacts** a factory can turn on ([below](#pull-request-artifacts)): the documents
the runtime already makes, published on the pull request it opened.

## What a factory declares

```yaml
x-ofs:
  tracker: # optional; the factory's issue tracker
    name: Jira
    url: https://example.atlassian.net/browse/{key}
  taskTag: acme-task # optional; default ofs-task

blueprint:
  # ...
  deliver:
    worker: implementer
    prompt: Write the pull request's description of this change.
    outputs: The title, the summary, the approach and the key functions.
    x-ofs:
      deliver:
        base: main # optional; for a task that names no branch; default: the remote's default
        draft: false # optional; default false
        ready: false # optional; default false: take an approved draft out of draft
        review: false # optional; default false: close with the factory's own review
        as: team-bot # optional; default: this machine's own gh sign-in
        # rework: implement and sync: true (both optional): see "Delivery rework" and
        # "Syncing with the target branch" below; reuse: true: see "Landing"
        artifacts: # optional; default: nothing is published on the pull request
          evidence: true
          review: true
          documents: true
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
  (`x-ofs/deliver-several-repositories`): a delivery is of one repository. A
  change that spans several is not delivered ([the roadmap](roadmap.md#named-in-a-released-patch-and-not-built)).

**The stage's outputs** are the runtime's, as a review stage's are (decision 301):

| Output         | Limit                                                           | What it is                                          |
| -------------- | --------------------------------------------------------------- | --------------------------------------------------- |
| `title`        | 120 characters                                                  | The pull request's title, one line                  |
| `summary`      | 1000 characters                                                 | What changed and why                                |
| `approach`     | 1500 characters                                                 | A few short points a developer reads in a minute    |
| `keyFunctions` | 8 entries of `{ path, name, why }` (200 / 120 / 200 characters) | The functions, types or files that carry the change |

The stage **ends** with one output more, which no turn writes: `pullRequest`, the address of the
pull request the runtime opened or updated. It is in `output.accepted` and in the stage's outputs,
so a stage after the delivery is given it in its prompt like any other output of an earlier stage
and never has to ask `gh` for it; a stage whose delivery did not finish, or had
[nothing to deliver](#nothing-to-deliver), has no such output, and
neither has any other stage (decision 353). A command stage reads it with
`{{outputs.<the delivering stage>.pullRequest}}` in `x-ofs.run.env`
([execution.md](execution.md#a-command-stage)), which is how the wait of
[`examples/review-loop-factory`](../examples/review-loop-factory) is told which pull request to ask
GitHub about ([review-loop.md](review-loop.md)).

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

**The factory's task tag** (`x-ofs.taskTag`) names the last line of every description
([below](#the-line-that-names-the-task)).

[`examples/deliver-factory`](../examples/deliver-factory) implements, reviews and delivers, and
[`factory/`](../factory/factory.yaml), the factory this repository uses for its own changes, does
the same between its `review` stage and its `ship` gate ([`dogfood.md`](dogfood.md)).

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
`pr edit`, `pr ready`, `pr view` (of a parent's pull request), `extension list` and `stack link`.
A review stage names its own identity, and its one `gh api` runs as that one
([`review.md`](review.md#posting-a-review-on-the-pull-request)). The token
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
machine whose only git credential _is_ `GH_TOKEN` (a `gh auth git-credential` helper with no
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
**fails the task before anything is pushed** (`unknown-identity`), with a message that
names the identity and the file to declare it in. A declared identity whose source does not answer
fails the attempt (`identity-failed`), also before the push, and the task at once when a new try
[cannot change it](#what-is-tried-again). The factory itself still
runs: the identity is needed by the delivery and by nothing else (decision 326).

`ofs doctor` names each identity a registered factory uses, the kind of source this machine
declares for it and whether that source answers, and prints no token
([`cli.md`](cli.md#ofs-doctor---offline---json)).

## The push

- **What is pushed:** exactly `refs/heads/<the task's branch>`, as one refspec. Ordinarily the source is
  the same branch (decision 234). With delivery rework the branch must match this attempt’s
  successful final check. The source is pinned to that commit so a later branch move cannot
  change what reaches the remote (decision 387). The target branch is never pushed.
- **The branch name** comes from the task's log (`workspace.prepared`), never from a file an agent
  can write (decision 235) and never rebuilt from the task id. A task that carries a **ticket key**
  is on `ofs/<key>-<task id>`, so the branch and the pull request on it say which slice of the plan
  arrived; a task without one is on `ofs/<task id>`. A task a poll started for an item it
  **claimed** is on `ofs/<key>`, the same name on every machine, so a second runtime's push for
  the same item is refused ([`execution.md`](execution.md#work-sources-and-the-claim)). The name is chosen **when the task is
  created** and written into its `task.created`, so a task whose `task.created` holds no branch name
  — one created by any version before the one that ships this, the published 0.2.5 included — is on
  `ofs/<task id>` however long after the change it is first run, and a task whose workspace already
  exists keeps the branch its commits are on (decision 404).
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
  configuration. So is a remote whose address holds a line break, or
  whose name holds a tab (637). Of several addresses to push to, only the first is
  looked at. `gh` is given the repository outright (`--repo host/owner/name`) for the same
  reason (decision 299).
- **Never forced.** A push the remote refuses as not fast-forward fails the task with a
  message that says the remote moved and names the branch. Take the remote's commits into the
  branch (`git fetch` and merge) and let the stage run again (`ofs retry`). The force push with lease at a gate
  of decision 234 is not built: the runtime never forces a push and has no option to.
- Hooks of the checkout do not run (`core.hooksPath` points at nothing, `--no-verify`), and git
  never asks for a password (`GIT_TERMINAL_PROMPT=0`).

## The pull request

With `gh`, in the task's worktree and with no `--repo`: `gh` resolves the repository from the same
remote the push used.

1. `gh pr list --head <branch> --state all --limit 30 --json
number,url,isDraft,baseRefName,state,mergeCommit,mergedBy` — is one open? The same answer says
   whether the task's own has merged ([What the runtime notices](#what-the-runtime-notices)).
2. If none: `gh pr create --head <branch> --base <base> --title <title> --body-file <file>`, and
   `--draft` when the stage asks for one.
3. If one: `gh pr edit <number> --base <base> --title <title> --body-file <file>`.

So a stage visited again, a retried task and a process restarted after a crash never open a second
pull request. A merged task that is opened again does: its [round](execution.md#rounds) is on a new branch. An update does not change the draft state of a pull request that exists:
`x-ofs.deliver.draft` says only how one is opened — with one exception, `x-ofs.deliver.ready`
([below](#a-draft-that-the-review-approved)). It does set the **target branch**, because the
base of a task on top of another one changes when that task's pull request is merged or closed: the
base the log records is the base the pull request has (decision 316).

The description is written to a file under `$OFS_HOME/factories/<id>/deliver/<task>/`, which only
the runtime and `gh` read, so no text an agent wrote is ever part of a command line.

### A draft that the review approved

A factory that has the runtime post its reviews on the pull request
([`review.md`](review.md#posting-a-review-on-the-pull-request)) delivers a **draft** after
`implement` — a review is posted on a pull request, so the pull request comes first — reviews it,
and publishes it once the review approved. The step that publishes it is a **later delivering
stage** with `x-ofs.deliver.ready: true` (decision 355): it updates the same pull request, so
the description is rewritten with the review section, and

```sh
gh pr ready <number>
```

takes it out of draft. The runtime runs that command only when the pull request **is** a draft and
the task's **log** holds an approving review of a review stage — never from a file or an output an
agent can write. Otherwise it is not run and the pull request stays as it is.
`deliver.pull_request` then carries `readied: true` and `draft: false`. A failing `gh pr ready`
fails the stage's attempt, like a failing `gh pr edit`: the pull request is open and the next
attempt finds it.

`examples/post-review-factory` is the whole shape: `implement` → `deliver` (a draft) → `review`
(which the runtime posts) → `publish` (`ready: true`), with the review's verdict deciding
between `implement` and `publish`.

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
Notes, which did not block (1):

- low, src/greet.js:12: a name of its own would read better

Written by the ofs runtime for task t-k3m9qa: the summary, the approach and the key functions are the delivering stage's own words; the test plan is the runtime's own record.

ofs-task: t-k3m9qa
```

Where each part comes from:

| Part                    | Where it comes from                                                                                                                                                                                                                                                                                                                       |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Summary**             | The stage's `summary` output, escaped                                                                                                                                                                                                                                                                                                     |
| **The ticket line**     | The task's key and the factory's `x-ofs.tracker`; absent when the task has no key                                                                                                                                                                                                                                                         |
| **The stacked-on line** | The pull request of the task this one is on top of, as a link built from that task's `deliver.pull_request`; absent when the pull request is in no stack                                                                                                                                                                                  |
| **Approach**            | The stage's `approach` output, escaped                                                                                                                                                                                                                                                                                                    |
| **Key functions**       | The stage's `keyFunctions`, each checked against the delivered commit and written as a link to its line                                                                                                                                                                                                                                   |
| **Test plan**           | The runtime's log: the checks it ran on the delivered commit, the target sync of that commit when the stage syncs ([below](#syncing-with-the-target-branch)), and the criteria of the approved proof plan                                                                                                                                 |
| **Review**              | The log of the task's review stage; only with `x-ofs.deliver.review: true`, and last. The last review's findings are listed as `Blocking (n):` and `Notes, which did not block (n):`, from what each finding says it blocks as ([review.md](review.md#the-review-stage)); a review recorded before findings said so is listed as one list |
| The footer              | The runtime, with the task id. Its last line names the task, `ofs-task: <id>` or with the factory's own tag ([below](#the-line-that-names-the-task))                                                                                                                                                                                      |

**The ticket.** The key belongs to the task: `ofs run --ticket <key>` or the `ticket` field of
the MCP tool `start_task`, recorded with `task.created`. A key is letters, digits, `.`, `-`, `_`
and `#`, at most 64 characters, with no leading `.`, no `..`, no reserved Windows device name
before a dot (`CON.`, `NUL.`, `COM1.`, …) and never the shape of a task id (decision 402); a key that does not fit is a usage error before the task exists (exit 2, an
error result for `start_task`; decision 306), and it is percent-encoded where it goes into the
tracker's address. The line reads `Jira: [OFS-13](https://…/browse/OFS-13)` with a tracker
declared, and `Ticket: OFS-13` — text, with no link — without one.

The key is not only the ticket line: it is shown wherever the task is, it **names the task**
wherever a task id does ([`cli.md`](cli.md#naming-a-task-by-its-ticket-key)), and it is in the name
of the task's branch, `ofs/<key>-<task id>` ([above](#the-push)).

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
what the last review found. A finding's line holds the first 200 characters of its description and
ends in `…` when the description is longer (decision 377): the whole finding is in the task's
log, in the review artifact and, for a factory that posts its reviews, on the pull request. Off
by default; `x-ofs.deliver.review: true` asks for it.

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

### The line that names the task

Every description ends with `ofs-task: <task id>`. The line is a git trailer: when a forge takes the
description as the message of a squash merge, the line is in the target's history, and the runner
finds a failed task by it ([`cli.md`](cli.md#resolved-by-the-runtime)).

The default says where the line is from. The history is the team's, so a factory can name its own
tag with `x-ofs.taskTag`: with `acme-task` the line is `acme-task: <task id>`. A tag holds letters,
digits and hyphens, and at least one of them; `ofs validate` refuses anything else
(`x-ofs/invalid-task-tag`).

- **The setting is in the factory's file**, not in the machine's config: the file travels with the
  repository, so every machine that works on it writes and reads the same tag (1127).
- **`ofs-task:` and `Task:` are always read too**, whatever the setting and in any case. The runtime
  wrote `Task:` before, and commits of other machines may carry either (1128).
- **A task is found by the tag of the factory's files it ran under.** After the tag was changed, a
  task that failed before is still found by its old one.

## Pull request artifacts

GitHub can hold Markdown and HTML documents on a pull request, each tied to a commit, in an
**Artifacts** tab. A delivering stage can have the runtime publish the documents it already makes
there, so a reader of the pull request sees the evidence and the spec without the machine the task
ran on:

```yaml
x-ofs:
  deliver:
    artifacts: # off by default
      evidence: true # the evidence sheet of the task, when the factory makes one
      review: true # the reviews of the task, as one HTML document
      documents: true # every document attached to the task
```

`artifacts: true` turns every kind on; a mapping turns on exactly the kinds it sets to `true` (for
`documents` also a list of names, below), and each one is off by default, so a factory that wants
the spec on the pull request and not the whole evidence sheet beside it writes
`{ documents: true }` (345). A mapping that turns nothing on says the same as leaving the setting
out. An unknown key under `artifacts` is refused at `ofs validate` (`schema/unknown-property`), and
so is a value that is neither a switch nor a mapping of the three kinds (`schema/type`).

**Which documents.** `documents` takes one of three forms:

| Value                             | What is published                                                                 |
| --------------------------------- | --------------------------------------------------------------------------------- |
| `true`                            | Every document attached to the task, also what a person attached when starting it |
| `false`, an empty list, or no key | None                                                                              |
| A list of names                   | Only the documents of the task with one of those names                            |

Whoever can read the pull request can read what is published there. So a factory on a public
repository names the one document it wants there, such as the recording of a changed page:

```yaml
x-ofs:
  deliver:
    artifacts:
      documents: [walkthrough.html] # this document and no other
```

A name is compared whole, upper and lower case included, with the name the task holds the document
under ([execution.md](execution.md#documents-of-a-task)); it is no pattern. It says nothing about
who attached the document: one that a person attached under a listed name is published too. A name
the task has no document for publishes nothing and records nothing, and a document that is not in
the list is not recorded as skipped (914). `ofs validate` refuses a value that is
none of the three forms and an entry that is no string (`schema/type`), and the same name twice
(`schema/unique-items`).

**What is published, and under which name.** Each kind has **one fixed name per task**, so a
second delivery replaces what the first published instead of adding a copy. Every name carries the
task's id, which is what makes it fixed and says which task the document belongs to (346):

| Kind        | Name                             | `type`                       | What it is                                                                                                                                                            |
| ----------- | -------------------------------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `evidence`  | `ofs-evidence-<task>.html`       | `embedded_html`              | The evidence sheet of [proof.md](proof.md#the-evidence-sheet), as `ofs evidence` writes it                                                                            |
| `review`    | `ofs-review-<task>.html`         | `embedded_html`              | Every round of every review stage: its verdict and its findings, each with file, line, severity and description                                                       |
| `documents` | `ofs-document-<task>-<document>` | `embedded_html` or `generic` | One per document attached to the task that the setting asks for ([execution.md](execution.md#documents-of-a-task)), its newest version, under the document's own name |

Both documents the runtime renders are built from the task's event log alone, by the runtime, with
**no model call**: one HTML file each, with no script, nothing loaded from anywhere (a
Content-Security-Policy forbids it), its styles inline, light and dark mode, and every value
HTML-escaped — the rules the evidence sheet already follows. An attached document is published as
it was attached: HTML as `embedded_html`, Markdown and plain text as `generic`, which is what
GitHub reads as Markdown (347). No extension is needed in a name and none is checked for.

A kind that is on and has nothing to publish — a factory that makes no evidence sheet, a task with
no review or no document — publishes nothing and records nothing (349). A review stage whose
review was **skipped** counts as no review, whether the policy skipped it for low risk
([`review.md`](review.md)) or the stage returned a skipped result: the log then names a review
stage and holds no verdict and no finding, so nothing is published for it. A task whose other
review stage did review has that stage's rounds published, and the skipped one is not named in the
document.

**The call**, once per document, after the pull request was opened or updated:

```sh
gh api --method PUT repos/<owner>/<name>/pulls/<number>/artifacts/<name> --include --input <file>
```

- The file holds `type`, `body` and `commit_oid` as JSON and is written under
  `$OFS_HOME/factories/<id>/deliver/<task>/`, beside the description's own file: the text of a
  document is never part of a command line.
- **`commit_oid` is always sent**, and it is the delivered commit: without it the artifact is tied
  to no commit.
- `--include` prints the status line, which says whether GitHub created the artifact (201) or
  replaced the one that had that name (200). The event records which it was (348).
- It runs under the identity the stage names (`x-ofs.deliver.as`), with the token handled exactly
  as every other `gh` of the delivery handles it: `GH_TOKEN` in those processes only, and scrubbed
  out of every text the runtime keeps.
- `--hostname` is given when the remote's URL is a forge URL, because `gh api` takes no `--repo`.
- It needs **no `gh` extension** and nothing else installed, so `ofs doctor` asks for nothing new.
- It runs **after the pull request and before the stack step**: the pull request the artifacts hang
  on exists by then, and a stack that cannot be made does not keep the evidence and the spec off
  the pull request (350).

**The size.** A body over **3 MiB** is not sent at all and is recorded as skipped with its size. A
body of 4 MiB was accepted by GitHub and one of 16 MiB refused when this was tried by hand, so the
runtime keeps a margin under what was accepted (348). An evidence sheet with large images
inline is the one document that reaches the limit; an attached document is at most 2 MiB by its own
rule.

**A failed publish never fails the delivery or the task.** The pull request is the delivery, and
the Artifacts tab is a public preview that may be off for the repository or the account. Each of
these is recorded as `deliver.artifact_skipped` with its cause and one sentence for a person, and
is reported by `ofs log` and `ofs show`:

| Cause             | What happened                                                                                                                                                               |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `too-large`       | The body is over 3 MiB; nothing was sent                                                                                                                                    |
| `publish-failed`  | `gh api` failed or GitHub refused: the preview is off for the repository, a permission is missing, the server does not know the route, or the answer carried no status line |
| `content-missing` | The text of an attached document is not in this factory's blobs any more                                                                                                    |
| `log-text`        | It holds text of another task's log, which stays on this machine ([improve.md](improve.md#loops-that-start-tasks))                                                          |

Nothing is taken back, the stage's attempt does not fail, and the next delivery publishes the same
names again.

**What is not known.** GitHub's feature is a public preview; the route was tried by hand once,
on 2026-12-19 ([the plan of 0.2.5](history/roadmap-2026-12.md#025-the-review-loop-and-the-validation-level)), and by one real delivery the day after. Three things
are open:

- **How GitHub shows the HTML**: whether a script in it would run, which styles survive, and what a
  reader sees. The two documents the runtime renders hold no script and load nothing, so nothing of
  theirs depends on the answer. A person also sees the tab only after turning the preview on for
  their own account.
- **What a GitHub App needs** on other repositories and plans. Seen once, on 2026-12-20, on a
  private repository: a delivery under an App identity opened the pull request and published two
  artifacts (a review document as `embedded_html` and an attached Markdown document as `generic`),
  each answered with 201, with the installation token the runtime asks for — `pull_requests:
write` and `contents: read` and nothing more ([`status.md`](status.md)). A publish that replaces
  an artifact (200) and the evidence sheet as an artifact have not been seen for real. Where the
  route asks for more, the publish is refused and recorded like any other refusal, and the pull
  request stands.
- **GitHub Enterprise Server**: whether the route exists there. `--hostname` names the host of the
  remote, and a server that does not know the route answers 404, which is recorded as
  `publish-failed`.

## Nothing to deliver

A task's work can turn out to be on the target branch already: another task did it, or somebody
merged it meanwhile. The task's branch then holds no commit its base lacks, and a forge opens no pull
request for that. The delivery sees it before it asks the forge and records it: the event
`deliver.nothing`, with the base and the commit of the base that holds the work. It pushes
nothing, opens no pull request and calls `gh` for nothing (only a task
[on top of another one](#a-task-on-top-of-another-task) asks first which branch is its base). It is
not a failure, so the attempt stands and the agent is not asked again (927).

**What is compared.** The last commit of the task with the target. A stage that
[syncs](#syncing-with-the-target-branch) has compared the two already, and the delivery reads the
answer from the sync's event (`held`). A stage that does not sync, or whose fetch failed, takes a yes from an earlier sync of
the task, by another stage or visit, and when the base was fetched again since, compares with that
newer commit. When there is no such yes, the commit is compared with the checkout's remote-tracking
branch, on this machine. That branch is as new as the last fetch into the checkout, and the delivery
makes no fetch to renew it: a merge the checkout has not seen is not found this way, and the delivery
then asks the forge as ever. A merge of the base that a sync made is no work of the task's and does
not count. A worker can move the remote-tracking branch, so where that
one says that commits of the task are on the base, the base is fetched and compared before it is
believed. When git cannot say, the delivery goes on as ever (929).

**The outputs** of the stage then hold, in place of `pullRequest`:

| Output             | Value                                                                                        |
| ------------------ | -------------------------------------------------------------------------------------------- |
| `delivered`        | `nothing`. A stage that delivered a pull request has no such output                          |
| `nothingDelivered` | The same in a sentence: `nothing was delivered: the branch holds what main holds (<commit>)` |

Both are the runtime's, like `pullRequest`: a turn that writes one of them is not believed.

**What follows is the blueprint's.** An edge reads the output like any other
(928):

```yaml
to:
  - stage: end
    when: There was nothing to deliver.
    x-ofs:
      when: { output: delivered, equals: nothing }
  - stage: ship
    when: Any other delivery.
```

`ofs validate` refuses a comparison with another value, since the edge could never be followed, and
names the edge (`x-ofs/when-delivered`). Without such an edge the task goes on as after any
delivery. A later command stage that is given `{{outputs.<stage>.pullRequest}}` then fails once,
before its command starts, with that sentence in its reason.

**This repository's factory** has that edge at `deliver`, after the review judged the criteria on the
files as they are.

`ofs show` then says `status: completed: nothing to change; the work is on main as <commit>`, and
the task's page says the same. A task that did deliver a pull request, which somebody then merged,
shows that pull request instead. What the numbers count is in [`numbers.md`](numbers.md).

## When it cannot be done

The attempt fails with a message that names the cause and what to do. Then the stage is asked again
within `x-ofs.maxAttempts`, or, when a new try cannot change the error, the task fails at once
([What is tried again](#what-is-tried-again)). `deliver.failed` carries the cause as one word:

| Cause                                 | What happened                                                                                                                                                                                                                                                                                       |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gh-missing`, `git-missing`           | The tool is not on the `PATH` of the commands the runtime runs. A missing `gh` is found earlier when it can be: a task of a factory that declares a delivery is refused before it exists (`ofs run` says so and starts nothing), so this cause is a `gh` that went missing while the task ran (774) |
| `not-signed-in`                       | `gh` is there and not signed in for the host; the message gives the `gh auth login` command                                                                                                                                                                                                         |
| `repository-unreachable`              | `gh` cannot reach the repository (unknown, no access, or the checkout has no forge remote)                                                                                                                                                                                                          |
| `remote-moved`                        | The remote refused the push as not fast-forward                                                                                                                                                                                                                                                     |
| `no-worktree`, `no-remote`, `no-base` | The task has no single worktree, no remote to push to, or no target branch                                                                                                                                                                                                                          |
| `push-failed`, `gh-failed`            | Anything else `git` or `gh` reported                                                                                                                                                                                                                                                                |
| `bad-outputs`                         | The stage's outputs do not hold the parts of the description                                                                                                                                                                                                                                        |
| `bad-key-functions`                   | A key function the stage named is not in the delivered commit; the message names each one                                                                                                                                                                                                           |
| `log-text`                            | The task was started by a loop, proposes an improvement or came from such a proposal, and its description, a commit message or a line its commits add holds text of another task's log; the message names the line ([improve.md](improve.md#loops-that-start-tasks))                                |
| `unknown-identity`                    | The stage names an identity (`x-ofs.deliver.as`) this machine does not declare; the message names it and the file to declare it in                                                                                                                                                                  |
| `identity-failed`                     | The identity is declared and its source gave no token: the variable is not set, the program failed, the key file cannot be read or does not parse, or the forge refused the installation token                                                                                                      |

The push happens before `gh`, so a delivery that fails at the pull request has already put the
work on the remote: nothing is lost. Everything that can still reject the attempt happens before
the push, the whole description included: a `bad-key-functions` attempt never reaches the remote,
and neither does one that could not act as the identity the stage names.

The pull request artifacts are published **after** the pull request too, and a publish that fails
is neither a `deliver.failed` nor a cause above: it is its own event and the attempt goes on
([above](#pull-request-artifacts)).

The stack is made **after** the pull request, so a failure there is its own event,
`deliver.stack_failed`, and not `deliver.failed`: the log keeps the `deliver.pull_request` of the
pull request that is open (decision 314). Its causes:

| Cause                     | What happened                                                                                                                                                                                            |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stack-extension-missing` | The `gh stack` extension is not installed; the message gives `gh extension install github/gh-stack`                                                                                                      |
| `stack-failed`            | `gh stack link` failed: not signed in, stacks turned off for the repository, or an error of the service; or an address the log holds is not a pull request's, and the command was not run (decision 319) |

### What is tried again

| Error                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | What follows                                          |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| **It stays**: `gh-missing`, `git-missing`, `no-worktree`, `no-remote`, `no-base`, `remote-moved`, `unknown-identity`, `stack-extension-missing`, an address that is not a pull request's; an identity whose variable, program or key file is not there or that the forge refuses (400, 401, 404, 422); and what `git` or `gh` says of a sign-in that is missing or refused, a missing right (403), a repository that is not found, a rule of the remote (a protected branch, a hook), a request the forge calls wrong (400, 410, 422), or a `gh` that is too old or does not know an argument | The task fails at once, with the error and what to do |
| **It passes**: a rate limit (also as a 403), a 5xx, 408 or 429, a time-out, no network, a host name that is not found                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | The stage is asked again, within `x-ofs.maxAttempts`  |
| **In neither list**, and `bad-outputs`, `bad-key-functions` and `log-text`, which the agent can put right                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | The same                                              |

An output that fits both lists passes. A `git` or `gh` that was killed for its time or did not start
is tried again too.

**After an error that stays**, `ofs retry` goes on with the delivery itself: the stage's outputs are
kept, and no turn is made unless a person's message waits. On a stage with `rework` a commit made by
hand in the task's worktree, as after `remote-moved`, is not the one that was approved, so the work
goes to the stage `rework` names first.

**A check is not run again for a commit it passed on.** When a delivery failed after the checks, the
next try (also the one of `ofs retry`) looks for the check's newest run in the visit. If that run
passed, with the same command, in a worktree without uncommitted changes, at the commit the clean
worktree is at now, and the target the stage synced with is the same, nothing is run: `check.ran` is recorded with `passedBefore`, the id of that
run, and is left out where runs are counted. A check that declares `findings` is run each time.

## The crash rule

`deliver.started` is written on its own, in its own transaction, right before anything is pushed.
A log that holds it with no `deliver.pushed`, `deliver.pull_request`, `deliver.failed` or
`deliver.nothing` after it
says the runtime died mid-delivery. **The next process does the delivery again**, and says so
(`deliver.started.again: true`): pushing the same branch again changes nothing, and "find, then
create or edit" finds the pull request the dead process opened and updates it. The log shows
both deliveries.

## The branch of a task

A task starts from one branch of its repository and lands on the same one, unless another is named:

```sh
ofs run "Add the gift message to the order form" --branch epic/gifts
```

The field `branch` of the MCP tool `start_task`, and of the control room's start act
([`ui.md`](ui.md)), does the same, and so does the branch button of
[New task](ui/new-task.md#the-branch). It is decided once, when the task is created, and recorded with
it (`targetBranch` of `task.created`, decision D-start-branch-1):

1. the branch named for the task (`auto` has a model choose it,
   [below](#a-branch-chosen-by-a-model));
2. else the one the factory's stages declare (`x-ofs.deliver.base`), when they agree on one;
3. else none is recorded, and the task is on the default branch, as the checkout has it.

A task that was created before the branch was recorded goes on as it was.

`--lands-in <name>` (`landsIn` of `start_task` and of the start act) has it land on another branch than
the one it starts from. `targetBranch` is then the one it lands on, and `startBranch` the one it
starts from (decision D-branch-page-1): the one `--branch` names, else the usual one. The same name
for both is one branch. It is refused with `--onto` and with `--branch auto`, which say themselves
where the task lands (decision D-branch-page-2).

What reads it:

- **The workspace** (also of a [round](execution.md#rounds) after a merge) starts from the branch's newest commit on the remote, fetched when the workspace
  is first prepared; the fetch moves the remote-tracking branch and no other ref. When it fails, the
  run stops with the reason and no older commit is taken (decision D-start-branch-3). In a checkout
  without a remote the local branch is taken.
- **The delivery** opens the pull request against the branch the task lands on, and `x-ofs.deliver.sync` takes in that branch.
- **A landing stage** lands on the pull request's own base, or reads the branch as `{{task.target}}`
  in its `env` ([`execution.md`](execution.md), decision D-start-branch-5). That is empty for a task
  that has none recorded. A task on top of another has its parent's there, also while its pull
  request is still against the parent's branch: land the parent first, or a landing on `{{task.target}}`
  puts the parent's changes there with the child's. A landing command whose `env` names one fixed branch lands there, whatever
  the task says.
  [`examples/branch-factory`](../examples/branch-factory) lands so with git alone, and
  [`examples/pick-factory`](../examples/pick-factory) takes changes from such a branch into a pull request.
- **Whether the work reached its target** ([`cli.md`](cli.md)) and `ofs meets` look at that branch.

`ofs show` prints it: `target branch: epic/gifts (starts from it and lands on it)`, or
`target branch: main (lands on it; starts from release/2.1)`.

A branch that does not exist is refused before a task is created, whether a person, an agent or the
factory named it, with up to five names that come close. The remote is asked (`git ls-remote`); when
it does not answer, what the checkout last fetched decides for a branch named for the task, and the
one a factory declares is taken as it is: the fetch at the start of the work then says what is wrong
(decision D-start-branch-2). In a factory with several repositories each of them must have it.

A task on top of another one names no branch (`--branch` with `--onto` is refused): it starts from its
parent's branch, and has the branch its parent lands on for when the parent's pull request is not
open (decision D-start-branch-4).

### A branch chosen by a model

`--branch auto` (`branch: "auto"` of `start_task` and of the start act) leaves the branch to the
factory. When a run first picks the task up, before its workspace is prepared, one short turn of a
small model reads the request and the names of the repository's branches and answers with one of
three, and one sentence of why:

```sh
ofs run "Next step of the checkout epic: keep the cart when the session ends" --branch auto
```

| Answer                                    | The task begins from and lands on                                                        |
| ----------------------------------------- | ---------------------------------------------------------------------------------------- |
| the usual one                             | the factory's branch, as without `--branch`                                              |
| an existing one                           | that branch                                                                              |
| a new one, with the branch it is cut from | a branch the runtime makes on the remote, at the newest commit of the one it is cut from |

- **The runtime makes the branch**, the model only names it. It is pushed once, under a name git
  accepts, at most 100 characters, and only where no branch has that name, the same one in other
  letters, or one that is a folder of the other. The push asks the remote to refuse it when the
  branch exists, so one that came meanwhile is not moved. No branch is moved, overwritten or
  deleted, and the runtime does not remove the branch when the work is done.
- **It never waits for a person.** An answer that cannot be used (no block, no reason, a branch that
  is not there, a new one that is), an agent that fails, takes longer than a minute or is at its
  usage limit, and a push that is refused all have the task go on from the factory's branch. The
  record says what was wrong. The model is not asked a second time, but for an account that does not
  have the first model (as for a title).
- **The record.** `branch.chosen` holds the answer and why ([`events.md`](events.md)), and `ofs show`
  prints it: `branch chosen: epic/gifts, made from main at 1a2b3c4d5e6f: <why>`. Until then it says
  `not yet`, and `none` for a task that was cancelled before. `--json` and the MCP records have it as `branchChoice`.
- **Which model, and what it is given.** The one that [writes titles](cli.md#a-title-written-by-a-model),
  in an empty folder and without tools: the request, up to 6000 characters, and at most 200 names of
  branches, those the request speaks of first. Both are data it is told to take no instruction from.
  When the task needs a title too, the same turn gives it. The turn's cost is in the task's cost.
- **A run that is cut off.** Until the answer is used only the turn, and a title, are recorded, and the
  next run asks again. A new branch is written down (`branch.making`) before it is pushed: the next
  run pushes that branch when it is not there, takes it when it is at that commit, and asks no model.
- **Several repositories.** The branch must be in each of them, and a new one is made in each. When
  one refuses it, those made before stay, and the record names them.

A branch that is itself called `auto` cannot be named with `--branch`. In a checkout without a remote
no branch is made: the task goes on from the factory's.

## A task on top of another task

Work that builds on a task whose pull request is not merged yet starts **on top of** it:

```sh
ofs run "Add the gift message to the order form" --onto t-k3m9qa
```

and the `onto` field of the MCP tool `start_task` does the same. The parent is named by its **task
id**, or by a **ticket key** only one task of that factory carries (decision 403), and never by
a branch name a caller types: the runtime reads the branch from the parent's own
`workspace.prepared` event, which no agent can write (decision 307, the rule of
decision 235). It is recorded with `task.created` (`onto: { task, branch }`), by the parent's task
id whichever name was typed.

- **The workspace** of the child is prepared from the parent's branch instead of the repository's
  default branch, and the tip of that branch is the child's **base commit** — in
  `workspace.prepared` and so everywhere the base is read from the log: the red/green proof, the
  review diff and the risk tier ([`proof.md`](proof.md), [`review.md`](review.md)). A child's diff
  is its own change, not its parent's.
- **A parent that has not been delivered yet** (no `deliver.pull_request` in its log) is allowed:
  the child works on the parent's branch as it is now.
- **Later commits of the parent** are not in the child while it works: its branch is cut once, when
  its workspace is prepared. With `x-ofs.deliver.sync` the child's delivery merges the parent's
  branch in while the parent's pull request is open
  ([below](#syncing-with-the-target-branch)); without it nothing takes them in. Nothing is rebased.

**Refused** as a usage error (exit 2, an error result for `start_task`), before the task exists,
each with its own message:

| What                                                                                                          | Why                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| No task of that id on this machine                                                                            | `--onto` names a task, and that one is not one                                                                                       |
| A task of another factory                                                                                     | A stack is built from this factory's own log                                                                                         |
| A task whose log holds no single git worktree (a queued task, a plain-folder workspace, several repositories) | A child is prepared from the one branch of its parent                                                                                |
| A task that failed or was cancelled                                                                           | Its branch is not work to build on                                                                                                   |
| `--onto` together with `--stage`                                                                              | A child's workspace is prepared from the parent's branch before any stage runs, so it starts at the blueprint's start (decision 308) |

### The pull request of a child

- **Its base is the parent's branch** (`--base <the parent's branch>`), not the default branch,
  while the parent's own pull request is open. When the stage sets
  `x-ofs.deliver.base`, the pull request is not stacked at all: it goes against the branch the
  parent lands on ([above](#the-branch-of-a-task)), else the stage's base, nothing is linked, and
  `deliver.stack_skipped` says so (decision 309).
- **When the parent has no open pull request** at that moment — never delivered, or merged or
  closed since — the child is delivered against the branch its parent lands on
  ([above](#the-branch-of-a-task)), else the stage's or the remote's default base, as an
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
find it **fails the task after the pull request is open**, with a message that gives

```sh
gh extension install github/gh-stack
```

and `ofs retry` then links the stack without opening anything again (it finds the pull request it
opened and updates it). `ofs doctor` checks for the extension for each registered factory whose
log holds a task started with `--onto` — one row of the log answers that, so the check costs the
same on a log of any size (decision 313). Without stacks nothing needs the extension, and a
plain delivery calls neither `gh stack` nor `gh extension`.

**A failed `gh stack link`** — not installed, not signed in, stacks turned off for the repository,
an error of the service — never takes the pull request back and is never followed by another
`gh stack` command. `deliver.stack_failed` says what failed, the attempt fails, and the message
says the pull request is open and what to do. When a new try cannot change the error the task fails
at once ([What is tried again](#what-is-tried-again)). The pull request stays in the log, so the next
attempt updates it instead of opening a second one (decision 314).

## Where a task may start

`ofs run --stage` and `start_task`'s entry stage cannot enter

- at a stage that declares `x-ofs.deliver`, or
- at a stage from which a stage that declares it is reached along the blueprint's edges without
  passing a stage that declares `x-ofs.review` or a stage that carries at least one gate.

The entry stage itself counts as such a guard, so entering at the review stage before a delivery
is allowed: its review still runs. A gate of the delivering stage is no guard — a completion gate
opens after the stage's work, and the delivery is part of that work. Nor is a gate that opens only
when an agent asks for it (`x-ofs.openIf: requested`, 544). Either refusal is a usage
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
- `ofs show <task>` also lists the **artifacts** of the last delivery under the pull request, one
  per line — the name, the kind, the type, the bytes and whether GitHub created or replaced it —
  and every document that was not published with its cause and reason (field `artifacts`, in
  `ofs tasks --json`, the MCP task record and the control room's API too). Only the newest
  delivery's round is listed: an older one said what an older commit held.
- `ofs log <task>` has one line per delivery event.
- The events and their fields are in [`events.md`](events.md): `deliver.started`,
  `deliver.pushed`, `deliver.pull_request`, `deliver.failed`, `deliver.nothing`,
  `deliver.stack_linked`, `deliver.stack_skipped`, `deliver.stack_failed`, `deliver.artifact_published`,
  `deliver.artifact_skipped` and `deliver.synced`. The task's page knows `deliver.synced` by
  type and shows it with the commits (the overlapping or conflicted files listed);
  `ofs show <task> --times` lists each sync with its time and its fetch's.
- There is no cache column for a delivery (decision 295), so `rebuildTaskState` and
  `ofs verify` have nothing new to compare: the log is the only place it is written.

## Delivery rework

Set `x-ofs.deliver.rework` to the name of a writable sibling agent stage to send a failed
delivery check back to someone who can fix it (decision 387). Put the commands in
the delivering stage's `x-ofs.checks`. See [the policy and example](verification.md).
Omitting the option keeps the same-stage retry behaviour. It needs a check or a
[`sync`](#syncing-with-the-target-branch): without either nothing would be sent back.

The target must already have completed in the current scope. The runtime requires a workspace
provider with snapshots of one Git worktree. Before and after each command the worktree must
be clean and at the delivering stage's starting commit. A mismatch before execution produces
a rejection without a check event. A mismatch afterwards fails the check even on exit zero.
The PR test plan uses the candidate recorded in `check.ran.checkedCommit` when present.
Generated files should be ignored. Git cleanliness does not certify installed dependencies.

The rejected delivery neither pushes nor closes the stage as successful. The repair stage
gets the failure and command output with its usual instructions on a new, counted visit.
Its ordinary outgoing edges apply. Route repairs through review. Missing prior work fails
the task. Rejected reporter output and forge errors still use normal attempt limits, but for the
errors [a new try cannot change](#what-is-tried-again).

**At the visit limit of the repair stage** the task fails like at a direct entry, and `ofs retry`
allows one more round of the loop ([execution.md](execution.md#visits)). When the stage carries
`x-ofs.atVisitLimit`, the runtime opens its `visit-limit` gate instead, on the delivering stage: it
names the failed check, and its answers are `again` (one more round) and `stop`. None accepts, so
there is no way around a failed check
([execution.md](execution.md#the-gate-at-a-visit-limit), 1108).

When the delivering stage syncs with its target ([below](#syncing-with-the-target-branch)), the
starting commit is followed by the merge the runtime made in that visit: the checks expect the
newest merge commit a `deliver.synced` of the visit names, and the push is pinned to it.

## Syncing with the target branch

While a task runs, other pull requests merge into the branch its pull request targets. A clean
check on the task's own commit then says nothing about what will land, and a pull request that
conflicts with its target gets no CI from the forge. `x-ofs.deliver.sync: true` moves that to the
left: the runtime brings the task's branch up to date with the target **before** the delivery
checks run, so they run on what will land and the pull request never arrives conflicted.

```yaml
deliver:
  worker: reporter
  x-ofs:
    checks:
      - name: check
        run: npm ci && npm run check
    deliver:
      rework: implement # required beside sync: where a conflict goes
      sync: true # optional; default false
      base: main
```

Off unless a factory asks for it, and only beside `rework` (`x-ofs/deliver-sync` at
`ofs validate`). A stage without checks syncs too: the target is taken in, a conflict goes back, and
nothing runs on the merge. Its push is pinned to the clean commit the runtime found in the worktree
after the sync, as a checked one is to the commit its last check ran on. [`factory/`](../factory/factory.yaml) does it so.

**What happens**, before the first check of each attempt of the stage, in a step of its own:

1. The candidate is checked first, as without the setting: the worktree must be clean and at the
   commit the stage started at. A worktree with a change or an unexpected commit is refused and
   sent through `rework` as before; the sync never runs on it and never touches it.
2. The runtime fetches the target branch from the delivery's remote with the delivery's `git`
   environment, hooks off. The target is the branch the pull request will go against, by the
   delivery's own rule: [the task's own branch](#the-branch-of-a-task), else the stage's `base` or
   the remote's default branch, and for a task on top of another task ([below](#a-task-on-top-of-another-task)) the
   parent's branch while the parent's pull request is open (read with `gh`, as the delivery reads
   it). The base an open pull request has now is not read: the update after the push gives it the
   delivery's base ([The pull request](#the-pull-request)), and that is the one synced with. A
   base that is not a branch name git accepts (`git check-ref-format`) is never fetched. The fetch
   updates no remote-tracking branch of the checkout (the worktrees share them); the target's head
   is read from the worktree's own `FETCH_HEAD`. Once the task has pushed, the same fetch asks for
   the task's own branch too, to notice a push of somebody else
   ([What the runtime notices](#what-the-runtime-notices)).
3. When the candidate already holds that commit, nothing is merged (`current`).
4. Otherwise the runtime makes the merge itself, **without the worktree**: `git merge-tree
--write-tree` merges the candidate and the target into a tree, and `git commit-tree` writes a
   merge commit of it with the identity the runtime commits a stage's work with (the checkout's,
   else `ofs-runtime`). Never a rebase: the commits a review has seen keep their ids, and the
   reviewed commit is the merge's first parent (`merged`). Nothing of the branch, the index or the
   files changes while the sync runs, so a cancel or a crash in the middle leaves at most a commit
   no ref names. Every git command of the sync and of the move below runs with hooks, the
   file-system monitor and signing off. A merge driver the checkout's own git configuration
   declares (`local` or `worktree` scope, or a `-c` of the environment) — a program, and that
   configuration is writable by an agent — is switched off: a file with such a driver is a
   conflict, which goes through `rework`. A filter declared there cannot be switched off without
   changing the files git writes, so the sync does not run beside one (`blocked`); a driver or a
   filter of the user's or the machine's configuration (`global`, `system`), such as Git LFS's,
   runs as it does in every checkout. A configuration that cannot be read, or names a driver no
   `-c` can name, is `blocked` too: a cause an agent can make never lets the delivery go on
   without the look. Git's own drivers (`text`, `union`, `binary`) are unaffected.
5. The event naming the merge is committed with the step. Only then is the branch moved to the
   merge, and only when the worktree is on the task's branch, at the merge's first parent, with
   no change to a tracked file, for a run that was not cancelled; anything else is left exactly
   as it is and refused by the candidate check. Nothing is ever reset or aborted. The move touches
   no other branch: the files move by `git checkout --detach --no-overwrite-ignore` of the merge
   (git itself refuses to overwrite an ignored or untracked file at a path the target starts to
   track), the task's branch by `git update-ref` only while it is still at the merge's parent,
   and HEAD is then attached to it again; a branch someone switched to meanwhile is left where it
   was. Files in the way send the work through `rework` with their paths, listed as untrusted
   text; any other failure (a branch that moved) rejects the attempt with git's
   exit code, and the next attempt moves it again. A git lock in the way is waited for, or removed
   when it is dead ([execution.md](execution.md#git-locks)). A run cancelled while the files move checks the
   branch out again. A move a stop interrupted is taken up where it stopped: with HEAD detached at
   the merge, the branch is moved if it is still at the merge's parent and HEAD attached to it.
   The event names a merge _made_; the branch holds it only once the move succeeded, and a move
   that did not is recorded by the rework or the rejection that follows.
6. The checks run on that merge, and the push is pinned to it (decision 387).
7. **The last look, just before the push**: after the checks, the evidence, the documents of the
   step and the description's git reads (its key functions), the delivery fetches the target once
   more (`recheck: true`) on the base the delivery asks for, the one the update after the push
   gives the pull request. Nothing of the pull request changes before the push, so a look that
   sends the work elsewhere leaves it as it was. After the look come only the text of the
   description (no git) and the push. When the target moved meanwhile, its head is merged on top
   of the checked merge in the same way and the checks run again from the first; a conflict goes
   through `rework`. A target in place whose base and commit the attempt's newest sync already
   named is not recorded again; any other (the newest sync's fetch failed, or it named another
   base or commit) is recorded and the checks run again from the first, since they ran with
   `OFS_TASK_BASE` measured from another target. A target that kept moving is bounded: a look that
   would send the checks round a fourth time in one attempt (three merges or new targets already)
   is recorded as `blocked`, with no merge in it, the attempt is rejected — nothing is pushed —
   and the next attempt syncs and checks again. A fetch that fails is recorded and the delivery
   goes on (decision 413). So the newest sync in the log always names the base and target
   the delivered commit was last looked at and checked with.

**A conflict is not a failure of the task.** Nothing was changed — the branch is as the review saw
it — and the work goes back through `rework` as a failed delivery check does, but the round it
starts does not count toward `x-ofs.maxVisits`, because only the target caused it. How many such
rounds there may be is bounded by `x-ofs.maxTargetRounds` of the repair stage (default 3); past
it a stage with `x-ofs.atVisitLimit` asks a person, with the conflicting files and no answer that
accepts ([execution.md](execution.md#visits)). It is a new visit of the repair stage whose repair text names the target's commit and asks for `git
merge <commit>` — the commit is fetched already — with the conflicts resolved; the runtime's
commit of the stage's work concludes the merge, even when the resolution keeps the branch's own
files and so changes none (a merge in progress is always committed). A factory that turns that
commit off (`x-ofs.defaults.commit: off`) is asked in the repair to conclude the merge itself
(`git commit --no-edit`). Every conflicted file is listed, one per line as a JSON string, in the part of
the repair that is untrusted output, so a file's name cannot pose as an instruction. Its ordinary
edges apply, so a review follows, and the next delivery syncs again (`conflict`, decision
410). A target that shares no history with the branch (it was replaced) cannot be merged at
all, and is sent through `rework` with the reason (`refused`), on a visit that counts: delivering a
branch known not to hold its target is what the setting is there to prevent.

**A sync that cannot happen does not stop the delivery**: a fetch that fails (no network, no
remote, no such branch), no `gh` to read a parent's pull request, a task with no single worktree.
The event says the sync did not happen and why (`failed`), in the runtime's words only — neither
git's nor gh's output is kept, since an error of a fetch can quote the remote's address and an
address can carry a credential; where the delivery's own message would quote it, the event names
its cause only — and the delivery goes on as it would without the setting. Once the target
is fetched and the branch is known not to hold it, though, a merge git cannot make (a `git`
older than 2.38, which cannot merge without a worktree, or a commit it could not write) rejects
the attempt and nothing is pushed (`blocked`): a commit known to lack its target is not published.

**A stack.** The sync merges the base the delivery asks for, the parent's branch while the
parent's pull request is open. A pull request already in a stack keeps its base: GitHub does not
let it be changed, and the update keeps the one it has (decision 320) and records it
(`deliver.pull_request.base`); that kept base was not looked at by the sync. When a parent is
merged while its child's checks run, the child's last look merges the default branch on top of
a branch that holds the parent's commits already — it was started on them — so its history keeps
them, as it would without the sync; what the forge shows as the child's change is measured from
the merge base, which the merge moves to the default branch's head.

**What a reviewer, the risk rules and a check read** keeps its meaning: after a sync, the task's
change is measured from the target the log says it last synced with, as the forge measures a
pull request — not from the commit the task was prepared at. The diff the review stage gives a
reviewer (`src/review/diff.ts`), the risk tier computed from it, the lines a posted review may
comment on, and `OFS_TASK_BASE` all take that base, so the target's commits a merge brought in are
never read as the task's change. The base is the merge base of the target and the head: once the
branch holds the target, the target itself. It never moves back: a merge base the recorded base
already holds gives the recorded base (after a first conflict not merged yet, the merge base is
the recorded base itself), while one that is not in the recorded base's history is taken, whether
it descends from it or shares no line with it — as for a task started on top of a parent that was
squash-merged into the target, whose recorded base (the parent's tip) is no ancestor of the
target. After a conflict with a target that moved again it is the earlier target the branch
already holds. For a task that never synced it is the recorded base (decision 409). The
lines a posted review may comment on belong to the published commit, so they are measured from
the target synced before the last `deliver.pull_request`: a later delivery that fetched another
target and then went to rework, or failed, published nothing.

**When a new review is needed.** A merge that brought in nothing the reviewed change touches
needs none. A conflict went through `rework` and is reviewed as any repair is. Between the two is
a clean merge that changed files the task also changed — git merged both sides without a
conflict. Such a merge is checked and delivered without another review: the clean check runs on
the merged result. The files are recorded in the event (`overlap`), and the pull request's test
plan leaves its box empty for a person: "left for a person: git merged files both sides changed
without a conflict, read them in the merge", with the files (decision 411).

**The record.** One `deliver.synced` per sync before the checks, whatever came of it, and one per
last look that did not find in place the base and target the attempt's newest sync named
([`events.md`](events.md)): the target branch and
commit, the commit before, the merge commit, the overlapping files or the conflicts (at most 50
names, with the count) — or that git could not list the files the two sides changed
(`overlapUnread`), which is left for a person like an overlap — or why it did not happen, with how
long the fetch and the whole sync took. `ofs log` has a line for it (file names quoted),
`ofs show <task> --times` lists it as runtime time with the fetch's share, the task's page shows
it, and the test plan has a line for the runtime's merges the delivered commit holds — every merge
the log names that git finds in the delivered commit's history (`git merge-base --is-ancestor`),
however many commits of the task came after; an overlap in any of them stays left for a person
whatever a later merge or attempt found — and, for each base the commit was looked at with, one
for the newest sync of that commit: ticked when it held the target, unticked when the sync did
not happen.

**A restart.** The sync's event is committed with the step, before the branch moves and before the
first check runs. A restart before the event repeats the fetch and the merge, which had changed
nothing yet. A restart after it repeats the move of the branch to the merge the event names (or
nothing when the branch is there already) and the check, and does not sync again
in that attempt. A later attempt or visit of the stage syncs again, on top of the merge before it,
so a pull request updated after the target moved again is merged once more and never rewritten.

**A table every change adds to.** `docs/decisions.md` merges by union (`.gitattributes`), so two
branches that each added rows merge without a conflict and a sync of such a branch goes through.
Union merging does not number the rows: each arrives with the placeholder id its branch gave it,
two branches can still carry the same placeholder, and the numbers are given at merge
(`node scripts/number-decisions.mjs`). It keeps both sides of any other edit to the same lines,
too — a reworded row is kept twice — so only appending rows is safe there.

## What the runtime notices

A task that got help must not read as done autonomously because nobody wrote the help down. So the
runtime records by itself what it can see of a person's push and merge: one `task.intervened`
([`events.md`](events.md#what-was-done-to-a-task-from-outside)) of the kind `push` or `merge`, with
`by: runtime` and what it saw in `noticed` (933). The numbers count it as a time the task
needed you, like one told with [`ofs note`](cli.md#recording-what-was-done-from-outside), and an act that was both
told and noticed counts once.

**Who did it is not in the record, because the runtime cannot know.** The author field of a commit
says what whoever made the commit wrote there, and the forge names an account. Both are kept as
what the commit (`author`) and the forge (`mergedBy`) say, never as the one who acted.

| Act                                | When it is noticed                                                                                    | What is compared                                                                                                             |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Commits in the task's worktree     | At the start of a run of the task, before anything of it works there                                  | The tip of the task's branch with the one the last run left (`branchTip` of `runner.stopped`)                                |
| A push to the branch on the remote | At a [sync](#syncing-with-the-target-branch), once the task has pushed                                | The branch's head on the remote with the commits the log names as the task's own and the ones made in its worktree           |
| The same                           | At the push of a delivery                                                                             | Where the branch was before the push, as git's own answer says; for a push that was refused, the branch's head on the remote |
| A merge                            | When a delivery looks for the branch's pull request                                                   | Whether the pull request the task delivered has merged, and no landing of the task can have done it                          |
| A merge                            | When a delivery has [nothing to deliver](#nothing-to-deliver) after the task delivered a pull request | Whether the base holds what that pull request was opened or updated with, and no landing of the task can have done it        |
| A merge                            | When the [landing](#landing) finds the pull request merged                                            | Whether an earlier run of the landing can have merged or queued it                                                           |

A push is recorded once for each newest commit, with how many commits it holds (a merge counts as
one), and the newest one's id and title. A merge is recorded once for each merge commit, which the
forge or the landing gives. The runtime only records: a refused push still fails the delivery as
before, and nobody's commits are taken in or removed.

**The task's own commits are never recorded**: a worker's, those the runtime makes of a stage's
work, and its merges of the target. A commit that a worker pushed by itself is known by the reflog
of the worktree, which lists every commit made there. What a worker takes in from the remote
stays what it was, a person's, also when the stage did nothing but move its branch to it.

A [direct landing](#landing-on-the-factorys-own-check) moves the pull request's branch on the
remote to the commit it lands. That is no push of a person, and no look takes it for one: when the
commit landed the target holds it, and when it did not the branch is back at its own commit before
the landing ends with a result. Only a look between a landing that was killed at that moment and
the next landing, which puts the branch back, would record it (819).

**What tells the runtime that a landing merged.** A landing is a command stage with `PULL_REQUEST`
and `LAND_BY` or `LAND_COMPLETE` in its environment. It ends with `result: merged`, and with
`checked` or `note` beside it when it merged the pull request itself or has more to say of the
merge; then nothing is recorded. Nothing is recorded either when an earlier run of it may have
acted: one that was cut or ended without a result, or that waited with a note other than those the
shipped scripts give for running or failed checks, a branch it took in, a pull request `gh` could
not read, a forge that is working out whether it can merge or did not take it, another change that
is landing or a mend task that goes first, a batch that failed its check or lost a change, a base that could not be fetched, moved during the check or fails the check too, or a
person who must merge. The results `behind`, `failed` and `broken` say that the pull request did
not land, so a merge found after one of them is recorded. A script of your own that merges and
reports it in one run has to say `checked`, or its merge is recorded as somebody else's. With
`LAND_BY: person` the merge is always a person's, so it is recorded (935).

**What it cannot see:**

- An edit of the worktree that was not committed, and a commit made there while a run of the task
  goes on. After a run that crashed or ended in an error, nothing is compared at the next start,
  since the worker's last commits are not in the log.
- A push nobody looks at again: the remote is read only at a sync and a delivery. A task that ends
  first, and a push made after its last delivery, leave no record.
- A push whose commits a worker took in without a commit on top, when no sync looked and the
  delivery that followed was cut before its events were written, or its push failed for another
  reason than commits it did not have: that delivery may have pushed the same commit.
- Where a commit was made, beyond the task's worktree. One that a worker made in another worktree,
  moved its branch to and **pushed by itself** reads as somebody else's push.
- A push in a task with several repositories, or in a checkout whose files the runtime does not
  read itself (another ref storage, an extension in its config).
- A merge where the log leaves open whether the landing did it: once the runtime put the pull
  request in the merge queue, a merge counts as its own.
- A check that was run again on the forge. Only a factory's own scripts read checks, and they do
  not read who had one run again; asking would be one more call to the forge (936).
- A change of the machine's config, and who did any of it.

Tell the runtime of those with `ofs note`.

**What it costs.** Nothing in a delivery, a sync or a stage nobody intervened in: no more calls of
`gh` and no more processes of git than without it. The sync's fetch asks for the task's branch
beside the target, `gh pr list` for more fields and rows, and the branch and the reflog are read
from git's files. Only when a head is not the task's own does git list the commits (one
`git rev-list`). A push that is refused costs a fetch, with the reads of git's configuration, of
the base's name and of the fetched heads. When the branch is gone from the remote, the fetch of
both fails and the target is fetched alone.

## How this factory lands a change

This repository's factory merges first and goes on testing after. An implementer is a trusted
coworker: it tests its change as it likes, another agent reads it, and the whole gate runs once, at the
landing. **So tests run twice before the merge, as with a person's pull request**, and a merge does not
mean that the work is done. Like the landing this is no setting of the runtime: it is stages of
[`factory/`](../factory/factory.yaml), the scripts in `factory/land/` and the workflow
`.github/workflows/ci.yml`.

| Moment                                            | Fires                                                                                         | On a failure                                                                                     |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| the task starts                                   | setup                                                                                         | the task fails with the reason                                                                   |
| the implementer's turn ends                       | the fast check: format, types, lint and the pinned type findings, in seconds and with no test | the implementer gets the output in the same conversation                                         |
| the fast check passes                             | the review, by another agent, which reads the change and runs no tests                        | the implementer gets the findings                                                                |
| the review approves                               | main is merged in, the fast check runs on the two together, and the pull request is written   | a conflict, or two changes that do not compile together, goes to the implementer                 |
| the pull request is written                       | the `ship` gate, unless the change [lands without an answer](#what-lands-without-an-answer)   | the implementer gets the person's note                                                           |
| the change is accepted, or nobody has to be asked | the whole gate once, on main with all that waits                                              | [the change that breaks it](#when-several-changes-wait) goes to its implementer, the others land |
| merged                                            | Linux, Windows and the whole browser suite, on main's newest commit                           | once more; then a repair, or the change comes out                                                |
| all three green                                   | the commit is recorded as tested                                                              |                                                                                                  |

- **No test runs after a turn.** Only the fast check does (`npm run check:fast:root` and
  `check:fast:app`, side by side): what takes seconds and would else fail at the landing, where it
  costs a round trip. The page's part also looks for exports nothing uses and at the page's format:
  an unused exported type once sent a change of 73 files back from the landing. It stays under ten seconds; nothing slower is added to it. The implementer is
  told that it owns the proof ([`implement.md`](../factory/stages/implement.md)). `npm run checkpoint`
  ([`quality/checkpoint.ts`](../quality/checkpoint.ts)) is there for it: the types, the format, the pins
  and the tests near the change. A change of a page also runs the short
  browser test of that page and the browser tests the change edits. One that can add or remove a state, a
  section of the workbench or a component of the kit, or that edits a sentence such a test holds, also
  runs the browser tests that walk all of them (`sections*.test.ts`, `phone-width.test.ts` and others):
  about 70 seconds on this factory's machine, and none for a change without page code
  ([quality.md](quality.md#the-tests-that-walk-everything)). The whole browser suite runs after
  the merge ([quality.md](quality.md#the-browser-suite-runs-after-the-merge)).
- **The review** sends work back only when a criterion does not hold, or for what
  [`review.md`](../factory/stages/review.md) lists: security, data loss, regression, harm, and a false
  statement that would mislead. Anything else is [kept](#the-smaller-findings).
- **The landing** starts at once when the slot is free. It takes along what waits then, up to 16
  changes, and what comes during its run is the next batch ([below](#when-several-changes-wait)).

**To go back**, revert the commit that brought this section, with `git revert`. It is one commit, and
no setting of the forge was changed for it.

### What lands without an answer

The `ship` gate asks a person about a change, with three exceptions. Two are older: a change of the control
room and the documents alone, and [the revert of a landing](#when-the-target-branch-is-red). The third
is a change that its review approved and that touches no guard, when **all** of these facts hold
(D-ship-unasked-1):

| Fact | It holds when |
| --- | --- |
| `review` | the last review approved, its reviewer ran on another model than the implementer, and what is delivered is the reviewed commit, with nothing added but the runtime's own merge of main |
| `findings` | that review has no finding above `low`, and none of the category `security` |
| `criteria` | that review records every acceptance criterion as met |
| `guards` | no changed file is a guard: the factory, the quality gate, the scripts, the workflows, packages, lock files and configurations of the checks, the documents of the rules, the code of permissions, secrets and answers, and a test file of the group `protection` or `data`, before or after the change. The list is at the top of [`facts.mjs`](../factory/ship/facts.mjs) |
| `tests` | no test file is deleted or moved, and no test gets a `.skip`, `.only`, `.todo`, a retry or a higher time limit |
| `returns` | the landing never sent the task back, nor did an answer `rework` at the `ship` gate, nobody accepted it at a visit limit, and no message to it waits for its answer |
| `starter` | a person, a delegate, a coding agent's session outside any task, or the automation `small-findings` started the task, or one of the first three planned it and the [queue](queue.md) started it; not another task, another automation, a proposal or complaints |
| `size` | at most 40 files changed |

**A task the queue started** goes by the [history of its entry](queue.md#changes) up to the start
(D-ship-queue-1). A person, a delegate or a coding agent's session outside any task must have written all
that the task was given (title, request, criteria, documents, branch), and must have changed the entry last. Putting
it into a lane, the Backlog or a draft counts as a change, and a new place in the list it stands in does not. Each document is
the word of who attached it as it is, and one that is gone of who took it away. When an agent of a task did one of these, the gate says that another
task planned it. A text that was brought back stays its writer's. When the history does not say who wrote the entry,
the fact does not hold.

No model is asked. The script [`factory/ship/facts.mjs`](../factory/ship/facts.mjs) reads the task's log,
git and the queue's history, and what it cannot read does not hold.

- **The stage `ship_facts`** runs it after the delivery and records the facts, the number of findings and
  the files as its outputs.
- **The note** then says in its first line below the address which fact did not hold: `Not landed on
  its review alone: ...`. The check of the note holds it to that.
- **The gate** runs the script again. It does so only while every file of `factory/` in the task's worktree
  is main's, so a task that changes the rule is always asked about.

What landed unasked, newest first, each with the facts that held:

```sh
node factory/ship/facts.mjs --list             # the last 7 days
node factory/ship/facts.mjs --list --days 30   # or more; --json for a script
```

It lists what the two older exceptions let through too, and says so. A landing from before the facts were
recorded is not on it.

**To turn it off**, write `off` for `SHIP_UNASKED` in the stage `ship_facts` of
[`factory/factory.yaml`](../factory/factory.yaml). A task that runs already keeps the file it started with.

**Where it stops.** The two older exceptions are asked first and look at no fact: a change of nothing but
the control room and the documents lands unasked also when it touches `docs/security.md`,
`docs/principles.md` or the control room's own server rules in `src/ui/server`, or weakens or deletes a test under `test/ui`, `test/browser` or `test/numbers`.
The fact `tests` reads the changed lines of the files under `test/` and of the test files elsewhere. It
knows the usual ways to write a limit: a number, a product or a name behind the body of a test, and a
constant whose name is in capitals or sounds like a limit. Other ways get past it, and so does a limit set in a
file that is no test; in a new file no limit counts as raised. A line that only looks like a skip or a limit
opens the gate needlessly.

A task that a coding agent's session started outside any task counts as the person's own. The cost: the log
cannot tell which agent session started it, the person's foreman or another one on this machine.

### The forge's checks beside the review

There are none, for any path. On the forge the pull request of a task of this factory, whose branch is called
`ofs/...`, runs nothing: every job is skipped, which the forge shows. A person's pull request, one from
a fork and the merge queue are checked as ever.

### After the merge

`ci` tests main's newest commit on Linux, on Windows and in the browser, in one run. One run goes on
and the newest commit waits: a landing meanwhile takes the place of the one that waited. So one run
covers several landings and no commit is tested twice, unless something failed in it.

- **What the forge does.** The first attempts on main are one concurrency group. While a run of a group
  goes on, the forge lets one more wait. The next to come takes its place, whichever commit it is of,
  and the one that waited ends as `cancelled` with no job started. `cancel-in-progress: false` protects
  only the run that goes on.
- **A commit passed over** is not tested by itself. Its cancelled run says neither green nor red: the
  commit is not recorded as tested, and no repair starts for it.
- **The pull request's own run stays out of the group.** A landing moves the pull request's branch and
  pushes main, so the forge starts two runs. When the pull request counts as merged by then, its run is
  on `refs/heads/main` as well. Until 2026-12-26 it was in the group, came about a second after the
  push and took its place: main's newest commit was passed over with nothing newer to follow. Now it
  is a group of its own, and every job of it is skipped.
- **A run started by hand** on main (`gh workflow run ci.yml`) is in the group and can take the place of
  the push that waits. It tests the newest commit, but the factory reads only the runs of a push: the
  commit is not recorded as tested before the next landing's run.

**The newest tested commit** is the newest one whose run is green on all three. The forge's own list
of runs is the record, so there is no second one that could differ. For whoever installs a version:

```sh
node scripts/tested-commit.mjs
```

It prints the commit, or ends with 1 when there is none among the newest 100 runs. The automation
[`releases`](../factory/automations/releases/automation.md) releases that commit by itself:
[`releasing.md`](releasing.md).

### The smaller findings

The notes of a review that approved a change, and the tests that failed and passed again on the same
commit, stay in the log of their task. The automation
[`small-findings`](../factory/automations/small-findings/automation.md) hands them on every hour, in one
task at a time: when ten have come together or the oldest has waited a day, and about twenty at most.
The next batch begins after the last task that a batch covered, so nothing is handed on twice. A batch
whose task fails or is cancelled is not listed again: `ofs retry` goes on with it. A look reads only the
logs that changed since the look before. What it found is kept in
`$OFS_HOME/small-findings/ofs-runtime.json`, which can be deleted without harm: the next look then reads
the logs once more.

### The trial

It starts when this lands. After 20 tasks more, this prints them beside the 20 before:

```sh
node scripts/merge-first-trial.mjs
```

Minutes and rounds a task, the minutes main was red, and each failure found on main with the time until
it was gone. A task that was under way at the landing is on neither side. A repair of main is no task
there: it counts as the time a failure took to mend. The script reads the logs on this machine and the
runs on the forge, and changes nothing.

## The walkthrough of a page

Whoever follows this repository's own factory sees a changed page of the control room being used: a
short recording with captions, attached to the task. Like the landing this is no setting of
the runtime. It is two command stages of [`factory/`](../factory/factory.yaml) between the approval
and `deliver`, and the scripts in `factory/walkthrough/`; no model is called
(1180). To turn it off, write `deliver` for `pages_changed` in the two edges that name it.

1. **The steps.** The implementer of a change a person can see gives `walkthrough` in its outputs:
   two to eight steps as data, each with a caption and, where there is one, the criterion it
   shows ([`implement.md`](../factory/stages/implement.md)). A step opens an address of the
   workbench or of the browser tests' made-up home, clicks or types at a part named by its role and
   name, presses a key, or waits for a part.
2. **`pages_changed`** lists the files the task changed under `app/src`, tests left out. With none
   the task goes to `deliver`.
3. **`walkthrough`** builds the page, serves it as the browser tests do, and plays the steps in the
   installed Chrome (`OFS_UI_BROWSER` names another, where the machine's `commands.env.pass` lists
   it). Each step is shown for four seconds or more, the whole for 20 to 40 seconds.

**The document** (`walkthrough.html`) holds the recording with each caption under the picture, the
steps with the time each begins, the commit, and a still before and after the change of each
address that the task's base has too: the commit the branch was cut from, or the newest one of
`main` that it has taken in since. A document is at most 2 MiB; the recording
and the stills are held to 1,000,000 bytes, a third more as text, so that the recordings of six
rounds fit in what a task may hold (1186).

| Kind                              | Pictures    |                                         |
| --------------------------------- | ----------- | --------------------------------------- |
| `standard`, the default           | 15 a second |                                         |
| `motion`, for a changed animation | 60 a second | and once more at a quarter of the speed |

The page's clock stands still while a picture is taken, so a busy machine takes longer and misses
none (1184). The document says how many the browser did not give.

**On the pull request** this factory publishes the recording and no other document of a task
(1188): its delivering stage has `artifacts: { documents: [walkthrough.html] }` under
`x-ofs.deliver` ([Pull request artifacts](#pull-request-artifacts)). That gives the newest version of
the recording to whoever can read the pull request, which on a public repository is everybody. It
shows the made-up home of the tests and the workbench, never a factory of the machine. Taking the
setting out stops it, and the task keeps its recording. With `documents: true` it would be **every**
document attached to the task, also those a person gave with `ofs run --attach`.

**With ffmpeg** on the `PATH` the recording is H.264 in MP4. Without it, or when it fails, the
browser writes the recording, in as much time as it lasts, and when that is too large the document
shows a picture of each step. The document says which. Nothing is downloaded or installed for it.

**When something is missing** the task goes on (1182). A step whose part is not on the
page within five seconds is marked in the document and the next one is played. Without a browser,
or when the pages cannot be built, the document holds the captions and the reason. Without a
walkthrough there is no document. The outputs of the stage name each in `missing`, with the
seconds each part of the work took.

**What it costs a task.** One that changes no page: about 0.04 seconds of a command. One that
does, on the 30-core machine with other tasks running: 19 seconds for a standard recording of 20
seconds (0.6 MB), 41 for one of 40 seconds (1.2 MB), and 57 for a motion one of 20 seconds
(1.2 MB), half of it or more for the pictures. On a busier machine a standard one took 33 and a
motion one 84. It takes 3 units of the work pool, and waits for them as any command does.

**A restart.** Each run starts from nothing, in `test-output/`, and writes the same files again
(`rerun: true`); the document is attached once, when the command has ended the stage.

## Landing

A delivery opens a pull request; it does not put the change on the target branch. A factory that
stops there ends its task as `completed` with the pull request open, and somebody else has to wait
for its checks, merge it, and start again when the merge is refused. A factory can declare that
its tasks **land**: after the gate, a stage waits for the pull request's checks, merges it by the
way the factory names, watches what becomes of it, and ends the task only when that is known.

This is not a setting of the runtime. It is a
[command stage that is run again later](execution.md#running-a-command-again-later), edges
decided by its output, the delivery's own [sync](#syncing-with-the-target-branch), and a script,
[`factory/land/queue.mjs`](../factory/land/queue.mjs) (892, 833). A factory
with another forge writes another script; a factory with none lands with git alone
([Landing on the factory's own check](#landing-on-the-factorys-own-check)) or declares no such
stage, and behaves exactly as before. While a task lands it is `waiting_retry`: no agent session is open,
nothing is paid for, it holds no run slot, and the due time of the next look is in the log.
That is the wait between two looks. Under `LAND_BY: direct` the check runs inside one look, so
the task is `running` and holds a run slot for the whole check
([below](#landing-on-the-factorys-own-check)).
This repository's own factory lands its tasks this way since 2026-12-23.

**What "completed" means is declared**, by `LAND_COMPLETE` in the stage's environment
(834):

| `LAND_COMPLETE`        | The task is `completed`                                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `merged` (the default) | when the change is on the target branch; the stage's outputs are `{ "result": "merged", "commit": "<the commit there>" }` |
| `delivered`            | after one step, with the pull request open: `{ "result": "delivered", "landing": "<where it stood>" }`. Nothing waits.    |

A factory with no landing stage is completed where its graph ends, as it always was.

**How it lands** is `LAND_BY`: `queue` (the default) adds the pull request to the forge's merge
queue, `merge` merges it (`LAND_MERGE_METHOD`, default `SQUASH`) on a target without a queue, and
`person` does neither: the task says `waiting: a person must merge <address>` and waits.
`direct` waits for no check of the forge and uses no queue: the factory checks the combination
itself and pushes it ([Landing on the factory's own check](#landing-on-the-factorys-own-check)).

**What follows a failed check** is `LAND_RERUN`: `once` (the default) has the forge run the failed
jobs of the commit again the first time and waits for them; `never` ends the landing as `failed`
at the first failure (below, "When the pull request's own checks fail"; 829).

**A factory that adds this stage lets the runtime merge a pull request on a person's gate answer.
A task whose gate did not open must not reach a stage that merges.** So the edge to the stage
carries the accepting answer as its condition, and the edge without a condition, which is the one
a gate that did not open falls to, goes to a stage that only waits (`LAND_BY: person`) or to `end`.
A factory whose own rule is what keeps the gate shut (`x-ofs.openIf`) may send that edge to the
landing too, which is what this repository's factory does (835):

```yaml
deliver:
  # ...
  x-ofs:
    deliver:
      rework: implement
      sync: true
      reuse: true # entered again from `land`, it keeps its words and makes no turn
      base: main
  to:
    - stage: land
      when: The landing sent the task here to take in its target.
      x-ofs:
        when: { output: result, of: land, equals: behind }
    - stage: ship
      when: Any other delivery.

ship:
  # ... the gate `ship`, with the answers ship and rework
  to:
    - stage: implement
      when: The ship gate was answered 'rework'.
      x-ofs:
        when: { gate: ship, equals: rework }
    - stage: land
      when: The ship gate was answered 'ship'.
      x-ofs:
        when: { gate: ship, equals: ship }
    # A gate that did not open: nobody accepted the change, so a person merges it.
    - stage: end
      when: The ship gate did not open.

land:
  worker: reporter
  prompt: >-
    The runtime runs a command instead of an agent turn: it waits for the pull request's checks,
    adds it to the merge queue and asks what became of it, often at first and then every five minutes.
  outputs: '{ "result": "merged", "commit": "..." }, or behind, failed or delivered with the reason.'
  x-ofs:
    maxVisits: 4
    atVisitLimit: { accept: end }
    run:
      shell: sh
      command: node factory/land/queue.mjs
      timeoutSeconds: 240
      rerun: true
      env:
        PULL_REQUEST: "{{outputs.deliver.pullRequest}}"
        LAND_BY: queue
        LAND_COMPLETE: merged
      exitCodes: { 0: success, 75: retry }
      retry:
        intervalSeconds: 30
        unchangedSeconds: 3600
        timeoutSeconds: 28800
        backoff: { factor: 1.5, maxSeconds: 300 }
  to:
    - stage: deliver
      when: The pull request conflicts with its target.
      x-ofs:
        when: { output: result, equals: behind }
        targetMoved: true # not a round that maxVisits counts (docs/execution.md, "Visits")
    - stage: ship
      when: Its checks failed twice, or the queue dropped it twice.
      x-ofs:
        when: { output: result, equals: failed }
    - stage: end
      when: The pull request has merged.
      x-ofs:
        when: { output: result, in: [merged, delivered] }
```

`deliver` is the factory's delivering stage. The command runs in the task's worktree, so this path
is the script as the task's own branch holds it: the version the person accepted with the change. A
factory whose script is not in the repository it changes names it where it is on the machine.

**One run is one step.** What to do is read from the pull request on the forge each time, never
from a file, so a second run and a run after a crash do the same thing (`rerun: true` says so
to the runtime, 831). In order:

| The pull request                                                                                                                                                                   | What the run does                                                                                                                                                              | The task says (`waiting`)                                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| has merged, by the queue or by a person meanwhile                                                                                                                                  | `{ "result": "merged", "commit" }`, exit 0                                                                                                                                     |                                                                                                                                                                              |
| was closed without being merged                                                                                                                                                    | exit 1 with a sentence; the task fails and its reason carries that sentence. `ofs retry` after reopening it goes on                                                            |                                                                                                                                                                              |
| `LAND_BY: person`                                                                                                                                                                  | exit 75                                                                                                                                                                        | `waiting: a person must merge <address>`                                                                                                                                     |
| is in the queue                                                                                                                                                                    | exit 75                                                                                                                                                                        | `landing: in the merge queue, position 2, checks running`: the position and the state of its entry (`queued`, `checks running`, `ready to merge`, `not mergeable`, `locked`) |
| was added and the forge shows neither an entry nor a removal yet                                                                                                                   | exit 75                                                                                                                                                                        | `landing: in the merge queue`                                                                                                                                                |
| conflicts with its target (`mergeable: CONFLICTING`), and the task's branch does not hold the target's head                                                                        | `{ "result": "behind", "reason" }`, exit 0                                                                                                                                     |                                                                                                                                                                              |
| conflicts, and the branch holds the target's head already; or the forge has not worked out yet whether it merges                                                                   | exit 75: the forge has not caught up                                                                                                                                           | `landing: took in main, the forge is reading the branch again`                                                                                                               |
| was dropped by the queue twice in this visit                                                                                                                                       | `{ "result": "failed", "reason" }` with the forge's reason and the failed checks, exit 0                                                                                       |                                                                                                                                                                              |
| has failed checks on its newest commit, for the first time, and every workflow run of that commit has ended                                                                        | has the forge run the failed jobs again (`gh run rerun <run> --failed`, for each run of the commit that failed); exit 75                                                       | `landing: checks failed once on <names>; running them again`                                                                                                                 |
| has failed checks, and a workflow run of that commit has not ended: one job failed and the others go on, or the jobs are being run again and the forge still shows the old failure | exit 75                                                                                                                                                                        | `landing: checks failed on <names>; its run has to end before they are run again`, or the line above                                                                         |
| has failed checks after they were run again; or `LAND_RERUN: never`; or no workflow run of the commit failed (a check of another service); or the forge refuses to run them again  | `{ "result": "failed", "reason" }` with their names, and after a second failure the names of the first, exit 0                                                                 |                                                                                                                                                                              |
| has checks still running                                                                                                                                                           | exit 75                                                                                                                                                                        | `landing: checks running`, or `landing: took in main, checks running again` when its newest commit is a merge                                                                |
| is ready                                                                                                                                                                           | adds it (`enqueuePullRequest`) or merges it; exit 75. A forge that refuses is `failed` with what it said, or asked again while no checks are reported yet                      | `landing: in the merge queue, position 3, queued`; after a drop, `landing: in the merge queue again, position 3, queued, after it dropped the pull request once (<reason>)`  |
| is ready and still the draft it was opened as                                                                                                                                      | takes it out of draft (`gh pr ready`) and adds or merges it in the same run. A refusal right after that is asked again. One that a person turned into a draft is not taken out | as the row above                                                                                                                                                             |
| cannot be read for a moment (a call that failed, a 5xx answer)                                                                                                                     | exit 75                                                                                                                                                                        | `landing: the forge did not answer, asking again (...)`                                                                                                                      |
| the forge limits this caller (a rate limit, on the read or on the add)                                                                                                             | exit 75; nothing is added and nothing counts as a drop                                                                                                                         | `landing: the forge is limiting requests (rate limit), asking again later`                                                                                                   |
| no `gh`, no sign-in, no pull request's address, no queue on the target with `LAND_BY: queue`                                                                                       | exit 1 with a sentence that says what is wrong and what to do; the task fails, and `ofs retry` goes on from the pull request's state                                           |                                                                                                                                                                              |

"In this visit" is everything from the first add the forge dates at or after
`OFS_VISIT_STARTED_AT` ([execution.md](execution.md#a-command-stage)), less a minute for the two
clocks; what the queue did before it was answered by an earlier visit.

**When the queue drops it for a conflict.** `behind` goes to the delivering stage. Its sync
fetches the target and merges it with git as this checkout is configured — a file that merges by
`union` here is a conflict to the forge, which is how a clean merge reaches this path at all. A
merge git can make is checked by the stage's checks and pushed, and the stage's first edge returns
to the landing: no person is asked and, with `reuse: true` (832; this repository's factory
leaves it out, 674), no turn is made — the
stage is at the commit it delivered last, so it delivers with the words of that delivery. A real
conflict goes through `rework` to the implementer, then through the factory's
review and the delivery (which writes its words again: the commit changed) and back to the
landing. The person who answered `ship` is not asked again on this path; a factory that wants
that leaves the first edge of `deliver` out. In this repository's factory that edge holds only when a
person did answer `ship`: a change its gate let through unasked goes through
`ship` once more, where the gate may open (884).

**When the pull request's own checks fail.** The first failure of the checks of a commit is
followed by one more run of them, because a check fails for a slow machine or a flaky test more
often than for the change: twice on 2026-12-23 a landing went back to its gate for a test the
change did not touch, and a person ran the failed jobs again and answered `ship`. The script
now does the first half of that itself. It lists the workflow runs of the pull request's newest commit, waits until all of them
have ended (the forge runs nothing again before that), asks the forge to run the failed jobs of
each failed run again, and says `landing: checks failed once on <names>; running them again`.
The next looks read `checks running` and then whatever the checks say.

**Whether the checks of a commit were run again already is read from the forge, and kept nowhere
else**: a workflow run of that commit whose attempt (`run_attempt`) is above one. So the script
still keeps no state, a run of it after a crash decides the same, and a new commit (a rework, a
merge of the target) starts again by itself, because its runs are new. A run a person ran again
counts as the one time too, and so does a run that passed on its second attempt when another
run of the same commit fails only afterwards: one automatic rerun for a commit, not one for each
workflow.

A failure after that ends the visit as `failed` with both failures in the reason, `checks failed
twice on <address>: <names>; the first time, before they were run again: <names>`, and the
factory's edge takes the task to its gate, as before. The same end, at the first failure, when
`LAND_RERUN` is `never`, when the failed check is not a workflow run's (a status another service
reports, which this script cannot run again), and when the forge refuses (the reason carries what
it said). One refusal is waited out: just after a rerun the forge's list of runs can still show
the old attempt as ended, so the next look asks once more and is refused (`gh` prints `run <id>
cannot be rerun; ...`). For ten minutes after the failed run ended, or after the visit started
if that is later, a refusal is therefore a wait (`landing: checks failed once on <names>; the
forge does not run them again yet, asking again (...)`); one that lasts longer is `failed`. A rate limit or a 5xx answer is waited out like any other. The script still does not
tell a test the change touched from one it did not.

**When the queue's own run fails.** The first drop in a visit is followed by one more add, with
the forge's reason and the failed checks in the task's `waiting` line and in the log: a queue's
run fails for a slow machine or a flaky test more often than for the change. A second drop ends
the visit as `failed`, and the factory's edge takes the task to its gate with the reason in the
note: the person answers `ship` to land it again, with fresh limits, or `rework`. The script
does not tell a test the change touched from one it did not; it names the failed checks, not the
tests in them.

**The two do not multiply.** The failed jobs of a commit are run again once whatever the queue
did, because the forge's attempt number outlives the visit; the pull request is added once more
after a drop in a visit whatever its checks did. The runs of the queue's own merge group belong
to another commit and are never run again by this script: the second add is what repeats them.
For one commit that is at most one rerun and one more add without a person.

**A landing waits while something moves.** With `retry.unchangedSeconds` the wait of a visit ends
when the `waiting` line has stayed the same that long (an hour here), not at a time: a pull
request that moves up in the queue, or whose entry changes its state, starts the count again, and
one that stands does not. The line leaves out how long the queue is, because a queue grows behind
an entry that stands still. Any other change of the line counts too, a forge that does not answer
for a moment included, so `retry.timeoutSeconds` is the upper bound (eight hours here). Both are
the runtime's ([execution.md](execution.md#running-a-command-again-later), 984);
the script only says where the landing stands.

**Every loop is bounded and in the log.** At most one rerun of a commit's failed checks; at most
two adds in a visit; the stage's `retry.unchangedSeconds` and `retry.timeoutSeconds` for the
waiting of one visit, after which the task fails
with the limit named and `ofs retry` lands it again; `maxVisits` of the landing and of the
delivery for the rounds, with `atVisitLimit` asking a person instead of failing. The rounds of
`behind`, on an edge marked `targetMoved`, do not count toward `maxVisits` and are bounded by
`maxTargetRounds` of the delivery ([execution.md](execution.md#visits)). Every run is a
`command.started` and a `command.ended` with its output, every wait a `command.retry_scheduled`
with what was waited for, every round a `visit.counted`, and every merge a `deliver.synced`
([`events.md`](events.md)).

**What a look costs, and how many tasks can wait.** One look is one process and **one call to
the forge**: a single GraphQL query that reads the pull request's state, whether it merges, the
checks of its newest commit, its queue entry and the queue's last events. Two looks of a landing
make one call more, the add (or the merge), and two more before it for a draft; a look that follows a drop makes one more to name the
failed checks. A look that finds the pull request's checks failed makes one more, the list of
the commit's workflow runs, then one for each failed run it has run again, or one for each run
whose first failure it names; a look that only waits still makes one. With the settings above the looks of a visit are 30, 45, 68, 101, 152 and 228
seconds apart and then five minutes (`x-ofs.run.retry.backoff`,
[execution.md](execution.md#running-a-command-again-later)): 16 looks in the first hour of a
visit, 12 an hour after that, about 100 in the eight hours a visit lasts at most. A limit or a 5xx answer
of the forge is waited out at the same pace and is never a failed landing.

GitHub gives one sign-in 5,000 points of GraphQL an hour, and this query is one point as GitHub
counts it (about 150 nodes asked for). So about **400 tasks could wait at once** on the calls
alone (12 an hour each), and about 300 if all of them started landing in the same hour. The
same sign-in pays for the deliveries, for a person's own `gh`, and for anything else on the
machine, so half of that, **about 200**, is the number to plan with. The runtime does not put
the looks of several tasks into one call: that would need the forge's API in the runtime.
Neither figure was measured against GitHub; the cost of the query is read from its rules, and
`gh api rate_limit` shows what a real look takes.

**A restart.** A runner that stops while the task waits changes nothing: the next one reads the
due time from the log. One that stops in the middle of a run starts the command again
(`rerun: true`). A pull request a person merged meanwhile reads as merged at the next run.

**What it needs.** `gh` signed in for the pull request's host, in the environment of a command the
runtime runs ([What a person sets up](#what-a-person-sets-up)), with the right to add to the queue
or to merge, and to run a workflow's jobs again unless `LAND_RERUN` is `never`. An identity of the delivering stage (`x-ofs.deliver.as`) does not reach this command.

**What is left out.**

- A person's removal of the pull request from the queue is not told apart from a failed merge
  group: it is a drop, and the next run adds it again once.
- Failed checks are run again once, never twice, and only where a workflow run of the forge
  reported them. After the second failure the task asks a person, who may start them again on the
  forge and answer `ship`: the landing then waits for them, and a third failure asks again.
- A crash between the reruns of two failed runs of one commit leaves the second one out: the
  first already has an attempt above one, so the next failure asks a person.
- It has run against a fake forge only. What the forge writes as a removal's reason, whether the
  commit a removal names holds the merge group's checks, how soon `mergeable` is right after
  the target moved, and how soon the list of runs shows a rerun are not verified against a real
  queue. What the forge itself says when it refuses a rerun that is under way is not documented,
  so the wait above goes by the time and not by the words. The two reads the rerun decides from (the runs of a commit with `run_attempt`, the jobs
  of an earlier attempt) were read from GitHub once, 2026-12-23; the rerun itself was not sent.

### Landing on the factory's own check

`LAND_BY: direct` lands a change on the strength of the check the factory runs on its own
machine, without the forge's checks and without its merge queue. It is also how a factory with
no forge at all lands: with no `gh` and no pull request, git and a remote are all it needs
(815). The script is [`factory/land/direct.mjs`](../factory/land/direct.mjs);
`queue.mjs` hands the run to it when `LAND_BY` is `direct`, so the stage, its exit codes and its
edges are the ones above, and nothing changes for a factory that does not ask for it.

**What it guarantees.** One landing at a time takes the repository's landing slot, and the check
runs on the real combination, the base branch's tip as the remote has it plus this change, so
**the base branch only ever receives a commit the factory's check passed on**. The push is a
plain one of a commit whose only parent is the tip that was checked (of a batch, a chain of such
commits): the remote takes it only while the base is still that tip. The slot saves work and does not carry the guarantee. Two
landings that both held it (two machines, or a slot taken over too early) would each check
their own combination, and the remote would take the first push and refuse the second.
With `LAND_MOVED_CHECK` a combination can also be one that a shorter check passed on, after the
whole check passed on the same change a few commits earlier
([below](#when-the-base-moves-during-a-landing)). With `LAND_BATCH` one check can cover several
changes, and it is their combination that passed ([below](#when-several-changes-wait)). With
`LAND_RECHECK` a commit can land that had the whole check but for a change taken out of it, or for a
flaky test that passed alone ([below](#when-the-landing-check-fails)).

**What it gives up, compared with the forge's checks.**

- The check runs on one machine, the one the factory runs on. A forge that checks on other
  systems (this repository's runs Linux and Windows; the factory runs where its owner put it)
  no longer does so before the change is on the base.
- The forge's checks still run on the base branch after the push, where the forge is set up to
  run them on a push. A red one is then **a finding after the fact**: the commit is on the base
  already, and what follows is a task that fixes it or a revert, not a refused landing.
- Rules of the forge that speak about pull requests (a required review, a required check, a
  queue) are not met by a push. The script never works around one: where a rule refuses the
  push the landing ends as `failed` and says so. A factory that wants this way of landing
  changes its rules, or gives its sign-in the right to push to the base, by a person's hand.

**The pull request reads as merged** (817). A forge such as GitHub calls a pull request
merged when the base holds the commit its branch is at, and a squash is a new commit. So just before
the push to the base the landing pushes that same commit to the pull request's branch, and the
forge marks it as merged by itself. The landing then adds a comment that names the commit and the
checks.

- **Nothing of anybody's is thrown away.** The push to the branch is forced with a lease on the
  commit the landing read there before its check, and is made only when the task's branch holds that
  commit. Where somebody else pushed, before the check or during it, nothing lands and the outcome
  is `behind`: the delivery then says that the remote moved, as for any push to a task's branch
  (818). In a batch such a change is left out, and the others land.
- **It goes back when the commit does not land.** When the push to the base is refused, or the base
  moved, the branch is put back to the commit it held, before the landing goes round again or gives
  up. A landing that was killed in between leaves a note beside the slot (`ofs-land/moved/`), and the
  next landing that takes the slot, of any task on this machine, puts the branch back first. A note
  older than a week is dropped.
- **A note never moves a base** (821). One whose branch is the landing's base, the base
  the note itself names or the remote's default branch is removed and not followed, and the `note`
  says so when the landing ends in that run. One of another remote than the landing's own is left for
  the landings on that remote. Nor does a landing move such a branch when it is the pull request's own.
- **Where it does not work the pull request is closed**, with the same comment and the reason: when
  the forge still says open after four looks with 7 seconds of pauses in all, or the remote does not
  let the branch be moved (the `note` says so then). The change has landed all the same. A pull
  request from a fork, whose branch is not on this remote, is closed too.
- **The forge may check the moved branch once more**, beside the push to the base, where it checks each
  push to a pull request. In this repository a task's pull request runs nothing
  ([above](#the-forges-checks-beside-the-review)).
- **What it costs.** One read of the branch before the check and one push more for each landing, of
  a batch one push for all its branches, and the looks at the forge afterwards while the slot is
  held. The
  Commits tab of the pull request shows the one commit that landed; those it replaced are behind the
  forge's line about the force push.
- **Who reads the checks of a landed commit** has the pull request's run beside the base's own.
  `ofs doctor`, the task's page and [this repository's watch](#when-the-target-branch-is-red) go by
  the others where there are any (820).

**How to choose.** `queue`, `merge` and `person` keep the forge's checks before the base; use
them where a check on another system has to pass first, or where the base's rules ask for a
pull request. `direct` fits a factory whose own check is the same check, and one without a
forge.

```yaml
land:
  # ... as above
  x-ofs:
    run:
      shell: sh
      command: node factory/land/queue.mjs
      # Longer than the check's bound: the check runs inside this command.
      timeoutSeconds: 3000
      rerun: true
      env:
        # Left out by a factory without a forge.
        PULL_REQUEST: "{{outputs.deliver.pullRequest}}"
        LAND_BY: direct
        LAND_CHECK: npm ci --no-audit --no-fund && npm run check
        LAND_CHECK_TIMEOUT_SECONDS: "2700"
      exitCodes: { 0: success, 75: retry }
      # No `backoff`: a landing that waits its turn asks the forge nothing.
      retry: { intervalSeconds: 20, timeoutSeconds: 7200 }
```

| Variable                                         | Meaning                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `LAND_CHECK`                                     | The command that checks the combination, run by this machine's shell (`sh`, or `cmd.exe` on Windows) in a temporary worktree at the commit that would land. The worktree is new: a check that needs installed packages installs them. It does not see the landing's own settings (`LAND_*`, `MEND_*`, `PULL_REQUEST`, `OFS_OUTPUTS_FILE`), so it runs as it does anywhere else. Empty: see below |
| `LAND_CHECK_TIMEOUT_SECONDS`                     | The check's bound, default 1800. At it the check is stopped with what it started and the landing is `failed`. The stage's `timeoutSeconds` has to be longer: where it is not, a landing with a `LAND_CHECK` ends as `failed` before it checks anything, naming both                                                                                                                              |
| `LAND_RECHECK`                                   | Off (empty) by default. A command that runs again what failed in `LAND_CHECK`, for a failed check to be looked into before anybody is asked ([below](#when-the-landing-check-fails)); a check stopped at its bound is then `broken`. It does not see the landing's settings either, but for two variables of its own. Without a `LAND_CHECK` it is not used                                      |
| `LAND_RECHECK_TIMEOUT_SECONDS`                   | The bound of each run of `LAND_RECHECK`, default the check's. One of them can run the whole suite, so it is no shorter than that takes. The check's bound and twice this one have to be shorter than the stage's `timeoutSeconds`, or the landing ends as `failed` before it checks anything, naming all three; a third run and any after it start only while one more bound fits                |
| `LAND_MOVED_CHECK`                               | Off (empty) by default. A short check that stands in for `LAND_CHECK` when that passed on an earlier tip in the same run and the base moved since ([below](#when-the-base-moves-during-a-landing)). Without a `LAND_CHECK` it is not used                                                                                                                                                        |
| `LAND_MOVED_CHECK_TIMEOUT_SECONDS`               | Its bound, default the check's. At it the short check is stopped and the full one decides                                                                                                                                                                                                                                                                                                        |
| `LAND_MOVED_MAX_TIMES`, `LAND_MOVED_MAX_COMMITS` | The full check runs again when the base moved more than this many times (default 3), or by more than this many commits (default 20), since it passed                                                                                                                                                                                                                                             |
| `LAND_MOVED_FULL_FILES`                          | Git pathspecs from the repository's root, separated by spaces (`*package.json` matches in every folder, `scripts/` a whole folder). The full check runs again when either side changed a file they match. Empty by default: no file does                                                                                                                                                         |
| `LAND_BATCH`                                     | How many changes that wait for the slot one check may cover ([below](#when-several-changes-wait)), default 1: each lands by itself. Without a `LAND_CHECK` it is not used                                                                                                                                                                                                                        |
| `LAND_WAIT_STALE_SECONDS`                        | A landing that waits and has not looked for this long counts as gone, default 600. Longer than the time between two looks, also when every run slot is taken                                                                                                                                                                                                                                     |
| `LAND_BASE`, `LAND_REMOTE`                       | The base branch (the pull request's, else `main`) and the remote (`origin`)                                                                                                                                                                                                                                                                                                                      |
| `LAND_TITLE`, `LAND_BODY`                        | The commit's message where there is no pull request to read; a factory may set them from its delivering stage's outputs                                                                                                                                                                                                                                                                          |
| `LAND_SLOT_STALE_SECONDS`                        | The age at which a held slot is taken over, default the longest bound of the checks that are set plus 600. The age counts from the start of the holder's newest check of any kind, and anew when the base moved                                                                                                                                                                                  |
| `PULL_REQUEST`                                   | Optional. With `gh`, its title and body name the commit, and after the push it reads as merged, with a comment, or is closed with one                                                                                                                                                                                                                                                            |

**The stage's settings for a check.** The check runs inside the stage's command, so the
stage's `timeoutSeconds` has to be longer than `LAND_CHECK_TIMEOUT_SECONDS` (plus the fetch and
the push: 300 seconds more is ample; with `LAND_RECHECK`, twice its bound more), and `retry.timeoutSeconds` long enough for the landings
that wait their turn. The script reads the stage's limit from `OFS_STAGE_TIMEOUT_SECONDS`, which
the runtime sets. **While the check runs the task is `running` and holds a run slot**
(`limits.parallelRuns`); only a landing that waits its turn is `waiting_retry` and holds none.
Write `retry` without a `backoff`: a look that finds the slot held calls no forge, and a landing
that looks every 20 seconds takes the slot soon after it is free, where an interval that
grows to five minutes leaves it idle that long. The stage keeps `weight: 0`
([work pool](execution.md#checks-and-commands-under-the-work-pool-weight)): most of its runs
only look at the slot, and a weight on the stage would make each of them wait for units. A
heavy check takes its units itself, by being written as
`ofs exec --weight <n> -- "<the check>"`; the time it waits for units then counts against the
check's bound. `ofs` in a stage's command is always the runtime's own CLI, on the runner's
home: the runtime puts it first on the `PATH` of every command it runs, so nothing has to be
installed for it (649). `ofs pool` shows the check with its task.

`LAND_COMPLETE`, `LAND_RERUN` and `LAND_MERGE_METHOD` are not read: a direct landing ends when
the commit is on the base, and there is no check of the forge to run again.

**One run is one landing attempt**, decided by git and by nothing a model said:

| What the run finds                                                                                                                                                                             | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | The task says (`waiting`)                                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| the pull request has merged, by a person                                                                                                                                                       | `{ "result": "merged", "commit" }`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |                                                                                                     |
| `gh` is on the `PATH` and does not read the pull request (no answer, no sign-in)                                                                                                               | exit 75: without the read the base and the pull request's state are not known, so nothing is landed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `landing: gh could not read the pull request, asking again`                                         |
| `gh` is not on the `PATH`                                                                                                                                                                      | lands with git alone on `LAND_BASE` (default `main`); the outputs carry `note: the pull request was left open: gh is not on the PATH`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |                                                                                                     |
| the checkout's own git configuration (`--local`, `--worktree`) sets a merge driver or a filter                                                                                                 | exit 1 with a sentence: each is a program git would start, and an agent can write that configuration (as the delivery's sync, decision 410)                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |                                                                                                     |
| `LAND_CHECK` is set and `LAND_CHECK_TIMEOUT_SECONDS` is not smaller than the stage's `timeoutSeconds`                                                                                          | `{ "result": "failed", "reason" }` that names both numbers, before the slot, the forge or the check                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |                                                                                                     |
| another landing holds the slot                                                                                                                                                                 | exit 75; it never waits inside the run. The slot is read before the forge is asked anything, so a pull request a person merged meanwhile is seen when the slot is free                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `landing: another change is landing (task <id>)`                                                    |
| a batch of another task's landing put this change on the base, or a run of this task's own landing that was stopped right after its push                                                       | before the slot is read: tells the pull request as below, if its comment is not there yet, and answers `{ "result": "merged", "commit", "checked" }` with what that landing checked (823). Only a change with a receipt, which a landing writes before its push, costs a fetch here                                                                                                                                                                                                                                                                                                                                    |                                                                                                     |
| a [mend task](#when-the-target-branch-is-red) waits for the slot, and this is no mend task                                                                                                     | exit 75, also when the slot is free                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `landing: a task that mends the base goes first (task <id>)`                                        |
| the slot is this task's own, from before a restart, and its process is gone (or, on macOS and Linux, the process with that id started after the slot was taken)                                | takes it over as below and goes on                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |                                                                                                     |
| the slot is this task's own and its process is still there: a killed runner's landing in the seconds it is given to end, or on Windows one that goes on                                        | exit 75                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `landing: this change's landing from before a restart is still ending, asking again`                |
| the slot's holder is not running any more, or the slot is older than its bound                                                                                                                 | takes it over, removes its worktree, and ends the check that landing left running when the process is shown to be that check; otherwise leaves the process alone and says so in `note`                                                                                                                                                                                                                                                                                                                                                                                                                                 |                                                                                                     |
| the base cannot be fetched                                                                                                                                                                     | exit 75                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `landing: <base> could not be fetched from <remote>, asking again`                                  |
| the commit this branch's landing pushed is on the base already, and that was not seen before the slot (no receipt, or the base could not be fetched then)                                      | `{ "result": "merged", "commit" }` with that commit; nothing is pushed. The pull request gets its comment if that is not there yet                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |                                                                                                     |
| the pull request was closed, and not by this landing                                                                                                                                           | exit 1 with a sentence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |                                                                                                     |
| a landing of this task that was stopped left the pull request's branch at a commit that did not land, and the branch cannot be put back; or the same after a push to the base that was refused | exit 75                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `landing: <remote> did not take the pull request's branch back to the commit it held, asking again` |
| the pull request's branch on the remote is at a commit that the task's branch does not hold                                                                                                    | `{ "result": "behind", "reason" }`: somebody pushed there. Nothing is pushed over it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |                                                                                                     |
| the remote does not say where that branch is                                                                                                                                                   | exit 75                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `landing: <remote> did not say where the pull request's branch is, asking again`                    |
| the branch and the base's tip do not merge                                                                                                                                                     | `{ "result": "behind", "reason" }`: the delivery takes the base in, as for the queue                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |                                                                                                     |
| the base holds everything of the branch already                                                                                                                                                | `{ "result": "merged", "commit": "<the base's tip>", "note" }`; nothing is pushed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |                                                                                                     |
| `LAND_CHECK` is empty and the branch holds the base's tip                                                                                                                                      | no check runs: the commit's tree is the branch's own, which the delivery's check ran on. `checked` in the outputs says so                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |                                                                                                     |
| `LAND_CHECK` is empty and the base moved since                                                                                                                                                 | `{ "result": "behind", "reason" }`: there is nothing to check the combination with, so the delivery's sync takes the base in and its checks run (816)                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |                                                                                                     |
| `LAND_CHECK` is set                                                                                                                                                                            | runs it on the combination, whether the base moved since the delivery or not. When the base moves during the landing itself, see [below](#when-the-base-moves-during-a-landing)                                                                                                                                                                                                                                                                                                                                                                                                                                        |                                                                                                     |
| the check fails, cannot be started, or passes its bound                                                                                                                                        | `{ "result": "failed", "reason" }` with the end of its output (standard output and standard error in the order they were written, through one file beside the worktree; on Windows read from two pipes, so the end can be the end of either), at most 1,000 characters; the base is untouched. The factory's edge takes it to the gate, as a failed landing of the queue. With `LAND_RECHECK` a check that ran is looked into first ([below](#when-the-landing-check-fails))                                                                                                                                           |                                                                                                     |
| `LAND_RECHECK` is set, and less than 15 minutes ago this same commit of the branch met this same tip of the base and the tip failed the check too                                              | exit 75; nothing is run                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `landing: <base> at <commit> fails the check too, without this change; trying again later`          |
| the remote refuses the push and the base has moved                                                                                                                                             | keeps the slot and goes round again from the read of the pull request, on the new tip ([below](#when-the-base-moves-during-a-landing)). The base is never forced; the pull request's branch is put back first                                                                                                                                                                                                                                                                                                                                                                                                          |                                                                                                     |
| the same, and the stage's limit has no room for the next check at its bound and 300 seconds more                                                                                               | exit 75; the next run starts with the full check                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `landing: <base> moved while the change was checked, landing again`                                 |
| the remote refuses the push and the base has not moved                                                                                                                                         | `{ "result": "failed", "reason" }`: the remote's rules do not allow a direct landing, what to change, and the remote's own words, or git's where it sent none                                                                                                                                                                                                                                                                                                                                                                                                                                                          |                                                                                                     |
| the remote takes the push                                                                                                                                                                      | when there is a pull request and `gh` reads it: waits a few seconds for the forge to show it as merged and adds a comment naming the commit, the checks that ran, the tip each ran on and how often the base moved; one that is still open is closed with that comment, and one that `gh` does not close because it has merged by then gets the comment only. `{ "result": "merged", "commit", "checked" }`. A pull request that could not be told or closed is a `note` in the outputs, never a failed landing. After a `LAND_CHECK` the `note` also holds the end of what the check printed, cut as for a failed one |                                                                                                     |

**When a git command fails** and the landing cannot go on, the task fails with a sentence that names
the step, and behind it what git said: `git could not read the task's branch; run ofs retry; git said:
fatal: ...`. That is the first line of git's error that starts with `fatal:` or `error:`, else its first
line: at most 200 characters, without control characters and without the user and password of an
address (D-missing-run-4). The scripts of a [mend task](#when-the-target-branch-is-red) do the same.

When a check ran or the base moved, every outcome but a wait also carries `ran`, each check of this run
with the tip it ran on and how it ended (`LAND_CHECK on main at <commit> passed; ...`, the end of
it when it is longer than 1,000 characters), and `moved`, how often a push was refused because the
base had moved. Both count from the start of the run that ended the landing.

**The commit** is the one a squash merge of the forge would make: one commit on the base's tip,
with the pull request's title and number as its subject and the pull request's body as its
text. Without a pull request the subject is `LAND_TITLE` or the subject of the branch's first
commit. Authors of the branch's commits other than the committer are named as co-authors. It
is made as objects only (`git merge-tree`, `git commit-tree`): the task's worktree and its
branch there are not touched, and no branch is deleted. On the remote only the pull request's
branch is moved to it, as above.

**An empty `LAND_CHECK` is a statement of the factory's**: that the delivering stage's check
is the landing check. The script can tell that the tree is the same (the branch holds the
base's tip), not that the delivery checked it; a factory whose stages after the delivery may
change files sets `LAND_CHECK`.

**A stop halfway.** The slot is a file under the repository's git folder
(`ofs-land/slot.json`) with the process and the time; one whose process is gone, or that is
older than its bound, is taken over by the next landing. **On macOS and Linux a landing does not
outlive its runner**: when the runner is gone, killed or not, the command is asked to end, the
script then ends its check, and what is left of the command is killed two seconds later
([execution.md](execution.md#a-command-stage)). With `rerun: true` the next runner starts it
again. On Windows a command may outlive a killed runner: a landing there can still push and
tell the pull request, and the next run finds its commit. A landing that is itself killed (at
the stage's `timeoutSeconds`, by a cancel) can leave its check
running: the check has a process group of its own, so that this script can stop it at its
bound, and the runtime's kill of the command at `timeoutSeconds` does not reach it. The slot
therefore names the check's process and when it started, and the landing that takes the slot
over ends it with what it started, but **only a process it can show is that check**: one
with that id that started at that time (`ps -o lstart=`) and leads its own process group. A
process id is given to another program after a restart or in time, and the script never ends
one it cannot show is its own. A check it ended is in the outcome's `note` (`ended the check
an earlier landing left running (process <id>)`). When a process with the id is there and is not shown to be the
check, it is left running and the outcome's `note` says `a check of an earlier landing may
still be running` and why (the landing was stopped before it noted when its check started,
that time cannot be read, or the process started at another time). **On Windows an orphaned
check is always left to end by itself**: the check is a plain child there, the system ends
its shell with a killed landing, and what the shell started is not found again from the slot;
the takeover says so in its note. Each landing's temporary
worktree has a name of its own (the repository's, then the landing's process id, under the
machine's temporary folder), so a folder such a process still holds never stands in the next
landing's way; every landing removes the ones earlier landings left, when they can be removed. A run stopped after its push finds its commit again: before the push it is
kept under `refs/ofs/landed/<the branch's head>` in the local repository, and a later run that
finds it on the base says `merged` with it. Those references are removed after a week.

**What is left out.**

- It ran against local bare repositories only, a rule of the remote played by a hook. No push
  to a forge's protected branch was made, and what a forge says when a rule refuses a push was
  not read from one.
- A base that moves faster than the check runs sends every landing round again, inside one run for
  as long as the stage's limit has room and then within its retry limits. A short check
  ([below](#when-the-base-moves-during-a-landing)) makes that rarer.
- Landings wait in line for the slot inside the stage's `retry.timeoutSeconds`. Without `LAND_BATCH`,
  with a check of 45 minutes and a limit of two hours, the third task in line passes the limit and fails
  with it named (`ofs retry` lands it); a factory with a long check raises the limit, or sets
  `retry.unchangedSeconds` above the time of one check: the line of a landing that waits names
  the task that holds the slot, so it changes when the next task takes it.
- Until the next landing takes the slot, the check of a landing killed at the stage's limit or
  by a cancel keeps running.
- A check's bound just under the stage's `timeoutSeconds` is accepted, although the fetch and
  the push need time too: the stage can then be killed after its check, and the task fails with
  the stage and `timeoutSeconds` named.
- Every full check starts from a new worktree, so it pays for its installs each time.
- A push the remote refuses for a sign-in that may not push reads as a refusal by its rules.
- The slot is one machine's. Two machines landing on one remote are kept right by the push and
  not kept from checking side by side.

#### This factory's delivery check

There is none. The landing runs the whole check on main's newest commit plus the change before it
pushes, so the delivery proves nothing first. It takes main in
([`sync`](#syncing-with-the-target-branch)), which finds a conflict before the landing does. A change
that breaks something only together with main is stopped at the landing, which looks into it
([below](#when-the-landing-check-fails)) and sends it to `implement` as `broken`.

**Only together with `LAND_BY: direct`.** Where the delivery's check is the last whole one before
the target, as in a factory without `LAND_CHECK`, keep it whole.

#### When the base moves during a landing

Something else can reach the base while a landing checks: a pull request merged by hand, or a
landing on another machine. The remote then refuses the push. The landing keeps its slot, makes
the new combination at once and checks that. A conflict ends it as `behind`. Each round
reads the pull request, the branch and the base anew, so one that a person merged or closed
meanwhile is seen.

By default the new combination gets the whole `LAND_CHECK` again. On a busy base that can go on for
ever, so a factory can name a **short check**, `LAND_MOVED_CHECK`, for exactly this case: the full
check passed on this change on an earlier tip, in this same run, and only the base's commits since
are new (824). When it passes, the landing pushes. When it fails, cannot be started or
passes its bound, the full check runs on the same combination and decides, with `LAND_RECHECK` as
ever: a change is never turned away by the short check.

The full check runs again, and not the short one, when

- it has not passed in this run;
- the base moved more than `LAND_MOVED_MAX_TIMES` times, or by more than `LAND_MOVED_MAX_COMMITS`
  commits, since it passed;
- either side changed a file that `LAND_MOVED_FULL_FILES` matches;
- the branch has other commits, the batch has other changes, or the base no longer holds the tip it
  passed on.

The outcome's `note` says which, but for the first. When the base moves again during a short check, the next one again looks at
everything since the full check, not since the last short one.

The command runs as `LAND_CHECK` does, with four variables of its own, and **in the worktree of the
full check that passed**, put to the new combination: files that git ignores (installed packages,
built output) are still there, and everything else is as in the commit. What the build made is of the older
combination, so a command that needs it builds it again.

| Variable            | Meaning                                                                                                                                                                                        |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LAND_MOVED_FROM`   | The tip that the full check passed on                                                                                                                                                          |
| `LAND_MOVED_TO`     | The base's tip now, the parent of the commit in the worktree                                                                                                                                   |
| `LAND_MOVED_CHANGE` | The change's own commit: the head of the task's branch. Of a batch the head of each branch, in order, with spaces between                                                                      |
| `LAND_MOVED_FILES`  | A JSON file, `{ "base": [...], "change": [...] }`: the paths that the base's new commits changed, and those that the change does, or all the changes of a batch. A rename is both of its names |

**The net under it.** After a landing on the short check the watch on the base
([below](#when-the-target-branch-is-red)) judges the commit by the forge's full checks, as after every
landing. A short check cannot see everything that two changes do to each other, and what it misses is
found there, after the fact. A factory without such a watch, or without checks on its base, should leave the short
check out.

**Room in the stage's limit.** A further round starts a check only when it would end, at its bound,
300 seconds inside the stage's `timeoutSeconds`. Otherwise the landing gives its slot back and the next
run starts again with the full check. So a limit with room for a second full check
(`LAND_CHECK` twice, the short check, and `LAND_RECHECK` twice) lets the slot be kept.
Without a limit, as when the script is run by hand, it goes round for as long as the base moves.

**This factory's short check** is `npm run checkpoint:moved`
([`quality/moved-check.ts`](../quality/moved-check.ts)): the type checks of the root and `app/`, and the tests that changed or name a file
that either side changed, by an import or by a relative path in quotes. A test that reaches a changed file only
through another module does not run: following every import selects most of the suite for
nearly any file of the runtime (825). It took 14 to 37 seconds for commits of 8 and 15
files, and 81 for one of 35, on a busy machine. It does not run the linter and the other pins, the
formatter, the coverage floor or the builds. The list in
`LAND_MOVED_FULL_FILES` holds the package and lock files, the configuration of the build and of the
tests, the gate, the tests' helpers, the mock agent they start, and the landing itself.

No real landing has used it yet: it ran against local repositories, and the short check on past commits.

#### When several changes wait

One check for each change makes the third in line wait for three. With `LAND_BATCH` above 1 the
landing that takes the slot takes the changes that wait along: **one check on all of them together,
and one push of a commit for each** (810). This factory's limit is 16.
A landing starts at once when the slot is free: it never waits for company, and what comes during its
check is the next batch.

**The line.** A landing that finds the slot held leaves a record in the slot's folder
(`ofs-land/waiting/`): its task, its commit, since when it waits, and what names its commit on the
base. Every look renews it, and a new commit starts at the end of the line. The landing with the slot
makes the combination: the base's tip, its own change, then each change of the line in the order they
came, up to the limit. Each is one commit with its own title, text and co-authors, as when it lands
alone. In each round it reads the pull request of each change it would take along with `gh`, when
there is one. Left out, to wait as before, is a change that

- conflicts with the combination so far, or adds nothing to it;
- has another base, remote or `LAND_CHECK` than the one that has the slot;
- has a pull request that `gh` does not read or that is not open;
- met this very tip of the base broken in the last 15 minutes
  ([below](#when-the-landing-check-fails)).

**It passes.** Just before the push the landing looks at the line once more. When a change is gone or
has a new commit, nothing is pushed: the combination is made again without it, or with the new commit
of the change that has the slot, and gets a full check of its own. Otherwise the commits go to the base in one push,
so it has all of them or none. Before the push a receipt for each change is written beside the slot;
it counts once the base holds the commit it names. The next look of each task finds its receipt before
it reads the slot, comments on its own pull request (or closes it) and ends as `merged`. `checked` says which command ran,
on which commit, and for which tasks.

**It fails.** With `LAND_RECHECK` the landing finds the change that breaks it by running only what
failed, sends that one back and lands the others, on the one whole check
([below](#when-the-landing-check-fails)). Halving is the fallback, without `LAND_RECHECK` or when what
failed cannot be run alone: the landing goes on with the first half of the combination, rounded down,
until a check passes or its own change, which is in front, is alone. Each is a whole check. The
combinations that failed are kept for a day in the slot's folder (`failed.json`), by their files and
the command, and the next landing halves such a one at once.

| The run finds                                                                             | What it does                            | The task says (`waiting`)                                                       |
| ----------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------- |
| the check of several changes failed, and the stage's limit has no room for the next check | exit 75; the next run starts with fewer | `landing: the check of <n> changes together failed, landing fewer of them next` |
| a change went away or has a new commit, and there is no room for another check            | exit 75                                 | `landing: a change of the batch went away while it was checked, landing again`  |
| a mend task began to wait since the check started, and another full check is needed       | exit 75; the mend task takes the slot   | `landing: a task that mends the base goes first (task <id>)`                    |

**A task that ends has to leave the line.** The landing cannot see that a task was cancelled. A step at
the [task's end](execution.md#steps-that-run-when-the-task-ends-x-ofsfinally) removes its record:
`node factory/land/direct.mjs release`. Without it a cancelled task's change can still land until its worktree is gone or
`LAND_WAIT_STALE_SECONDS` have passed since its last look.

```yaml
blueprint:
  x-ofs:
    finally:
      - name: leave-the-line
        shell: sh
        command: node factory/land/direct.mjs release
```

**A stop halfway.** A landing killed before its push leaves the base as it was; one killed during it
leaves all of the batch or nothing, and the receipts tell the tasks which. The slot is taken over as
for any landing, and the line is still there.

**What to know.**

- Only the last commit of a batch was checked, with all of the changes in it. The ones before it on
  the base were not checked by themselves. A forge that checks a push checks its last commit too, so when that
  is red every change of the batch is a suspect, and the mend task looks for the one.
- The landing that takes the slot is in front of its batch, also when another has waited longer.
- A change that goes away while the check runs is seen when the check has ended, not before.
- The order in the line, the records and the receipts are of one machine, as the slot is.
- It has run against local repositories only; no real landing has used it.

#### When the landing check fails

By default a failed `LAND_CHECK` is `failed`, and the factory's edge takes the task to a person.
With `LAND_RECHECK` the script first finds out what the failure is, with short runs of what failed
and no second whole check, and nobody is asked about a flaky test, a broken base or a change that
breaks it (826, D-two-runs-landing-1). In this order, for one change and for a batch:

1. **Once more, on the same commit.** It passes: it was flaky, and the outcome's `note` names it.
   The parts of the check that had not run follow (`rest`), and the commit lands.
2. **On the base's tip.** It fails there too: the base is broken. Nothing is pushed, and the landing
   exits 75 with `landing: <base> at <commit> fails the check too, without this change; trying again
later`. For 15 minutes the looks that follow run nothing while the branch and the base stay where
   they are, also those of the changes that were to land with it, and give the slot back at once: a
   task that mends the base needs it.
3. **On the commits of the batch**, by halves: they build on each other, so four runs find the first
   that fails among 16. That change is run on the base alone as well. It fails: its task gets `broken`
   at its next look, without a check of its own. The verdict is kept in the slot's folder
   (`ofs-land/broken/`) for that very commit, and is used once. It passes alone: it breaks only
   together with one before it, so nobody is blamed, and it is checked again in a later landing. When the
   change that breaks it is the landing's own, the landing ends as `broken` and the others wait for
   the next.
4. **On the others, put together again without it**, then the `rest`. It fails again: from 3 on, or
   from 1 on for a new failure in the rest. They land when both pass.

`broken` is `{ "result": "broken", "reason": "..." }` with the end of the output, at most 1,000
characters. When the branch does not hold the base's tip, `start` tells the implementer how to take
it in first. The factory routes it to the stage that implements.

| `LAND_RECHECK_ON` | What the command runs, in the worktree it is started in                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `change`          | what failed, alone, on the commit it failed on. Exit 0: it was flaky, and a line `flaky: ...` names it. Exit 90: it cannot be run without the whole check |
| `base`            | what failed, alone, on the base's tip                                                                                                                     |
| `part`            | what failed, alone, on another commit, with some of the changes                                                                                           |
| `rest`            | the parts of the check that come after what failed                                                                                                        |

`LAND_RECHECK_OUTPUT` is the file with the whole output of the run that failed: the check's, or that of
a `rest`. All runs use the check's worktree, put to another commit in between. What git ignores
stays, so the command itself brings installed packages and a build in line.

**The bounds.** One whole check leads to at most five looks: a flaky failure, or a change taken out,
is one. The stage's limit is known to hold the first two runs; each further one starts only when its
bound still fits, with 300 seconds for the push. When either ends, or a later failure cannot be run
alone, a batch that has lost a change leaves the slot and the next landing checks what is left. One
that has lost none is halved, and a change alone is `failed`. A change that is cancelled or gets a new
commit during the search is noticed, and what is left gets a whole check.

A check stopped at its bound is `broken` for a change alone, without a second run, and halves a
batch; so does a `change` run stopped at its own. `failed` also stays for a push the remote refuses,
settings that do not fit, and a command that could not be started, for which the shell's exit codes 126
and 127 count (9009 on Windows).

```yaml
        env:
          # ... as above
          LAND_RECHECK: node factory/land/recheck.mjs
          LAND_RECHECK_TIMEOUT_SECONDS: "2700"
  to:
    - stage: implement
      when: The change fails the check on the newest commit of its target.
      x-ofs:
        when: { output: result, equals: broken }
    # ... the edges for behind, failed and merged as above
```

A factory that turns it on writes that edge, and lets the first edge of its delivering stage take
`in: [behind, broken]`: the repair was reviewed, so it goes back to the landing and the person who
accepted the change is not asked again (828). Where a gate can let a change through
unasked, write the condition on the gate's answer instead, `{ gate: ship, of: ship, equals: ship }`, as this
repository's factory does: a change nobody accepted then goes through the gate again (884).
A person is asked when the visits of
`land` run out (`maxVisits` with `atVisitLimit`). To turn it off, leave `LAND_RECHECK` out.

**What it costs**, in whole checks:

| What failed                                                 | Whole checks                                |
| ----------------------------------------------------------- | ------------------------------------------- |
| a flaky test, one change that breaks it, or several of them | 1                                           |
| the landing's own change                                    | 1, and 1 for the others in the next landing |
| a change that breaks it only together with another          | 1, and 1 when it comes again                |
| the base                                                    | 1, and 1 when it is mended                  |
| what cannot be run alone                                    | up to 5 in one landing of 16                |

**This factory's recheck** is [`factory/land/recheck.mjs`](../factory/land/recheck.mjs). Its check
ends in `npm run check`, a chain that stops at its first failure, so it reads from the output which part
failed, in the runtime or `app/`. Failed tests are run by their files. The tests do not run
a second time for their coverage, which a run with a failed test does not measure: the next landing measures it
(D-two-runs-landing-2, D-short-suite-1). Another part, such as the typecheck or a pin, is run by itself on the other
commits; an install or a build that failed before the check is done again. Tests that fail and name no
file, as for the coverage, end with 90. On another commit it installs only when the packages differ, and
builds only when the sources do: a step with a build took 12 seconds.

**What is left out.**

- A failure that is flaky in two runs with the change and passes on the base reads as `broken`: the
  implementer gets it, and the prompt of this factory tells them to run such a test alone.
- The parts that had passed before a change was taken out are not run again without it: a change that
  needed the one taken out can land with a type error, which CI on main finds.
- When a change is broken and the base fails what failed as well, the landing waits for the base first.
- That holds for a task that mends the base too ([below](#when-the-target-branch-is-red)): when its
  own landing fails the check while the base fails it as well, it waits, first in the line. It checks again when the base has moved or 15 minutes have passed, and the wait ends
  with another outcome or with the stage's `retry`.
- The exit codes 126 and 127 are read wherever in the check they come from: a change whose check
  calls a program that is not installed goes to a person as `failed`.
- When the implementer takes in the base as `start` says, the review's diff also shows the commits
  that came with it.
- It has run against local repositories and stand-ins for npm only; no real landing has used it.

### When the target branch is red

Every failure on main has an owner. This repository's factory notices one, finds the landing that
brought it and starts one repair, first in line. The parts are files of the factory, and the runtime
knows nothing of them (869). `enabled` in the automation
[`self-healing`](../factory/automations/self-healing/automation.md) turns them on and off; here it is on.

**The watch** is a [poll trigger](execution.md#poll-triggers),
[`factory/poll/main.mjs`](../factory/poll/main.mjs), every minute. The newest ended run of `ci` on main
says what is broken now. Each failure, a test or a step on one system, is followed back through the red
runs before it to the one it was seen in first. The failures that began in one run are one item, and one
item starts one task, ever. So

- a failure that stands while its repair is under way starts no second one, whatever lands meanwhile;
- a red run that could not say whether the failure is there, because nothing was built or a job was cut
  off, is passed over;
- another failure, which came with a later landing, has a repair of its own;
- while a red run runs again, nothing new is said.

Without `gh`, or without a sign-in, it lists nothing and says so on standard error; a forge that does
not answer fails the poll, which is tried again at its next due time (870).

**The suspects** are the changes that landed since the last tested commit. A run that kept the tests of a
system where something fails now from being run or read does not count as a test of its commit. The task's request names each
with its pull request and, where the commit's message has a `Task:` (`ofs-task:`) or `Ticket:` line, the task
and the ticket. One change is named as the cause. Several are all named as suspects, and the request
says that the cause is not known; past 40 it lists the newest and counts the rest. Without an earlier
tested commit it says that the cause is not known, and the repair starts all the same. No test is run
for this (D-red-names-task-1).

The stage `mend` records them in its outputs as `suspects`, one time for each failed run:
`{ sha, title, pull?, task?, ticket? }`, oldest first, and an empty list when no earlier tested commit is
known. The list is one for the run, not one for each test: a test that failed in an earlier run too has its
own repair and its own list, and when that earlier failure was hidden in the run before, this list can go
further back than the request's. They are there when the repair is a `fix` or a `revert`, and when main was `green` meanwhile. A
`flaky` failure has none, since no change turned main red. `ofs show` prints them, with the request and
with the outputs; after the repair landed, the outputs shown are those of the later visit, and the
request still names them.

**The stage `mend`** runs [`factory/land/mend.mjs`](../factory/land/mend.mjs), without a model:

1. **Once more.** The forge runs what failed again on the same commit. When it passes, the failure is
   **flaky**: it is recorded as that and [handed on](#the-smaller-findings), and nothing is taken out.
2. **The landing.** The search looks at the landings since the newest run of main that ended before the red
   one, also one that could not say how the tests are. When such a run is right before a single landing,
   nothing is searched for a change that would stay, and the landing is not known. Of several, or when the
   change may be taken back out, the workflow `suspects` runs what failed on each of them and on the
   commit before, side by side on the system it failed on. The landing is the one from which on it fails.
3. **What to do**, by which test or step failed:

| What failed                                                                                                                                         | What happens                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Main does not build or start, a test of the group `data`, or one of the group `protection`; twice on main, and not on the commit before the landing | `revert`: the landing's revert goes to `deliver` and lands. Nobody is asked, and no review reads it                           |
| Anything else, and those above when one of the conditions does not hold or the revert conflicts                                                     | `fix`: the change stays. An implementer gets the landing and the errors, and the repair is reviewed and lands like any change |

The group of a test file is the one it [names](quality.md#a-test-file-names-its-group), as the red commit
has it. One that names none is ordinary.

**One failing test gets one repair.** Before `mend` looks for the landing, it looks whether another
repair of this factory names every test that failed in its own run
([`factory/land/share.mjs`](../factory/land/share.mjs), D-one-repair-1). It reads what the repairs keep of
their failures in the git folders of their worktrees, and asks `ofs tasks` which of them are open. The
same test is the same file and the same name, on any system. A failed step that is no test is named by no
other repair, and a record from before this rule names nothing.

- **Another repair names all of them.** This one starts no implementer. Its `waiting:` line names the task
  it waits for. It ends with `green` once main was tested and passes them. It goes on by itself when the
  other failed, was cancelled or ended otherwise, or when the other's repair landed and main still fails.
  When the other ended after its repair landed, main is tested with that repair first.
- **Another repair names only some of them, or none.** This one mends all of its own, also those the
  other names. No run is shared out between two repairs: each has to pass the landing check by itself.
- **Who goes first.** A repair at work is waited for. Among those that are not, the one with the fewest
  repairs that landed goes first, then the older task. So a repair that landed and left something failing
  waits itself for one that has landed fewer and names all that still fails. They look one after
  another, under a lock, so two never wait for each other.
- **Two hours at most.** A repair that has waited for others for two hours in all, since it began or since
  a repair of its own landed, goes on by itself, and `waited` says so (D-one-repair-2). The other one
  may stand at the `ship` gate for longer, and then both mend the same tests.

`waited` in the outputs, and `reason`, say for which task a repair waited and how that ended.

**Fixing forward has no time limit.** Other changes go on landing. Where the test is wrong and not the
change, the repair corrects the test, or deletes it when it only pins down an old detail.

**After the repair landed** the task waits until main was tested with it, by a run that shows whether the
failure is there. The failure is gone: the task
ends. It is not: an implementer goes on. After two repairs that did not help the gate `mend` opens, with
the answers `again` and `stop`, unless another repair of the same tests
goes first.

**A repair goes first.** While another landing has the slot, its record in the
[line](#when-several-changes-wait) says that it mends the base. No other landing takes the slot until it
had its turn, or has not looked for `LAND_WAIT_STALE_SECONDS`. It lands alone, never in a batch.

**The `ship` gate** asks about a repair as about any change, also when its
[review alone](#what-lands-without-an-answer) would let another change land. Beside one of the control
room and the documents alone, it stays closed for one only: exactly the revert that `mend` decided on,
with nothing else in it (882). Main may have moved since the delivery took it in: the landing checks the revert on what is there then. The gate asks
`mend.mjs unasked main` for that. The script is a file of the task's own worktree, so the gate first
compares every file under `factory/` there with main's at `OFS_TASK_BASE`: with any difference, a link
included, it is not asked and the gate opens (883). A revert that changes `factory/` is therefore asked
about.

**A stop halfway.** The stage may be run again (`rerun: true`): it decides from the forge and from git,
and finds a revert it already left. One small file in the git folder of the task's worktree keeps what
it asked the forge for, so nothing is asked for twice, the tests it names, whether it is at work on
them, and the repairs that landed. A lock whose process is gone is taken over.

**What to know.**

- It has run against a fake forge and local repositories only. That the forge starts `suspects`, keeps
  one run waiting on main and leaves a second attempt out of that line is read from its rules.
- A search takes one runner for each suspect. Past 40 landings, or after an hour, the repair starts
  without the answer and names all of them.
- A run that somebody had run again before `mend` looked counts as failed twice; the search then runs the
  failure once more in any case before a change is taken out.
- When other tests fail the second time than the first, what fails now is mended, and nothing is taken
  out.
- A repair whose task failed before its repair landed, and that is run again with `ofs retry`, goes on
  with its tests, also when another repair took them over meanwhile: cancel one of the two.
- One task is started for a key, also when that task was cancelled or failed: what is still red then is
  a person's to mend.
- A revert that conflicts with main by the time it is delivered fails its task: a conflict goes back to
  `implement`, where such a task has not been. It is made on main's newest commit right before.
- The commit on main carries the pull request's title and text, as every landing's does; the revert's own
  message, with `Reverts-Task`, is on the task's branch.
