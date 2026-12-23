# claim-factory: GitHub issues as a work source with a claim

Several people, each with a runtime on their own machine, poll the issues of one repository, and
each issue starts one task between them. [`docs/execution.md`](../../docs/execution.md#work-sources-and-the-claim)
says what a work source and a claim are to the runtime; this page says what the source in
`source/` does on GitHub, what it cannot guarantee, and how to run two accounts against one
repository.

## What the source does

| File | |
| --- | --- |
| `source/config.json` | `repository` (`owner/name`) and `label`: which issues are items |
| `source/list.mjs` | Lists the open issues with the label that an owner, member or collaborator wrote. Key `issue-<number>`, ticket `I-<number>` |
| `source/claim.mjs` | Claims one issue for the runtime that asks |
| `source/github.mjs` | Both, as functions, with the calls to `gh api` in one place |

Every call is `gh api` with the sign-in `gh` has on the machine. The runtime is given no token
and reads none.

**The claim** is a comment on the issue: a line for people ("Claimed by the runtime of
alex/r-k3m9qa. The work will be on the branch `ofs/I-12`. …") and a marker that holds the
claimant and how long the claim stands. Asked to `claim`, the command reads the issue's
comments and then:

- **nobody holds the issue:** it writes its claim and **reads the comments again**. The claim
  with the **lowest comment id** holds the issue; a claimant that finds another's first deletes
  its own and answers `{"claimed": false, "by": "<login> (<claimant>)", "since": …}`. The holder
  assigns the issue to its account, for people to see, and answers `{"claimed": true}`;
- **it holds the issue itself:** it **edits its own comment**. That is the renewal: GitHub sets
  the comment's `updated_at`, and the lease runs from there. No comment is added, at any poll;
- **another holds it and that lease has run out:** it writes a claim that names the one it
  follows, reads again, and answers `{"claimed": true, "after": {"by": …, "expired": …}}` if the
  take-over counts. The claim it followed stays on the issue, and no longer counts;
- **another holds it otherwise:** it writes nothing and says who.

Asked to `end`, it edits or removes its own comment and adds none: a **cancelled** task's claim is
removed; a **completed** or **resolved** one's becomes "Finished by the runtime of …: <pull
request>" and never runs out, so finished work is not started again while the issue is open; a
**failed** one's says so and stands for one more lease, for a retry.

**Whose clock decides that a lease ran out.** GitHub's. A claim stands for its lease after its
comment's `updated_at`. A take-over holds the `updated_at` it read on the claim it follows, and
counts if that time plus the lease is before the take-over's own `created_at`. If the old claim
was edited since, the edit decides: a renewal before the take-over was written keeps the issue,
one after it came too late. Every reader works that out from the same four values, so two
machines whose clocks disagree still agree on the holder. A machine's own clock is used for one
thing: whether to *try* a take-over. A clock that runs ahead writes a claim that does not count
and deletes it again, at every poll until the lease has really run out; a clock that runs
behind takes over that much later.

Only a comment written by an owner, member or collaborator counts as a claim: on a public
repository anybody may comment. A runtime whose own account is none of these has its comment
removed again and the claim fails with that reason, so nothing piles up on the issue.

Each listed issue that another runtime holds costs one claim command, and so one read of the
issue's comments, at every poll, for as long as the issue is open and labelled; `maxItems` does
not bound that. Each task of this runtime that has not ended costs one read, one edit and one
read at every poll. The claimant written on the issue holds the name the machine's events use:
set `OFS_ACTOR` or `actor.name` if the operating system's user name should not be on the tracker.

## What GitHub's API can and cannot guarantee

Read in GitHub's REST documentation (version 2022-11-28) on 2026-12-22; nothing here was tried
against GitHub.

| Call | What the documentation says | What follows |
| --- | --- | --- |
| [Add assignees](https://docs.github.com/en/rest/issues/assignees#add-assignees-to-an-issue) | "Users already assigned to an issue are not replaced." Only a user with push access can be assigned; others are "silently ignored". The one status is 201 | Two runtimes that assign themselves both succeed and both are assignees. An assignee shows who works on an issue and cannot decide a race |
| Add labels | Adds to the labels the issue has | The same, and a label names nobody |
| [Create an issue comment](https://docs.github.com/en/rest/issues/comments#create-an-issue-comment) | 201, 403, 404, 410, 422; nothing about a comment that is already there | Two claims are both written |
| [List issue comments](https://docs.github.com/en/rest/issues/comments#list-issue-comments) | "Issue comments are ordered by ascending ID." | Two claims have one order, the same for every reader. That is what the claim decides by |
| [Conditional requests](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api) | "Conditional requests for unsafe methods, such as `POST`, `PUT`, `PATCH`, and `DELETE` are not supported" unless an endpoint says otherwise; none of the above does | No write to an issue can be made to fail because the issue changed since it was read |
| [Create a reference](https://docs.github.com/en/rest/git/refs#create-a-reference) | 201, 409 Conflict, 422 "Validation failed" | The one call here that can be refused when the thing exists: a branch has one tip. It belongs to the forge, not to the tracker, and the documentation does not say in words that an existing reference is the 422 |

So: **the issues API cannot refuse a claim that lost the race.** Every write is accepted, and
the claim is decided afterwards, by every claimant reading the same ordered list. That decides
correctly whenever each claimant's second read shows every claim written before its own. The
documentation promises no such thing: if a read is served from a copy that does not hold the
other runtime's earlier comment yet, both runtimes are told the issue is theirs
(`test/runtime/claim-factory.test.ts` holds that case). How often GitHub serves such a read is
not known and was not measured.

A renewal and a take-over written in the same second cannot be ordered either: GitHub's times
have no finer grain. The second guard does not depend on any of this: both tasks are on `ofs/I-<number>`, the push
of a delivery is never forced, and the forge refuses the second runtime's commits. It acts when
the work is delivered, so it prevents two pull requests for one issue and not the second
runtime's work.

Not built, and the stronger first guard if the owner wants one: creating `refs/heads/ofs/I-<number>`
through "Create a reference" as the claim itself. It makes the forge refuse the loser at the
start instead of at the delivery. Its cost: the claim then needs `contents: write`, the branch
exists before any work does, and the task's first push must be a descendant of the commit the
reference was created at, which a checkout that is behind its remote is not.

## Two accounts on one repository

The proof that two runtimes with two GitHub identities start each issue once. It has **not been
run**. It needs a person: it writes comments and assignees on a real repository and signs in to
a second account.

What the owner provides:

1. **A second GitHub account** that is a collaborator (write access) of the scratch repository
   `<owner>/<repository>`. A claim counts only from an owner, member or collaborator, and
   only an account with push access can be assigned.
2. **A `gh` sign-in for it in a folder of its own**, made by the owner:
   `GH_CONFIG_DIR=$HOME/.config/gh-second gh auth login`. The first account is the machine's
   usual `gh` sign-in. `gh` reads `GH_CONFIG_DIR` itself; the runtime passes it on only when the
   machine config allows it (step 3).
3. **A sign-in for one agent adapter**, as for any factory: the tasks that start are run.
4. **A few open issues** on the scratch repository with the label `factory`, written by the
   owner. Create them after both runtimes are started and before the next poll is due.

Steps, with `A` and `B` as two folders outside any repository:

```sh
# The factory's files, once per runtime, pointed at the scratch repository.
for r in A B; do
  cp -R examples/claim-factory "$r/claim-factory"
  # in $r/claim-factory: source/config.json -> "repository": "<owner>/<repository>"
  #                      factory.yaml       -> repositories: owner <owner>, name <repository>
  #                      automations/issues/automation.md -> cron "*/5 * * * *", maxItems 5
  git clone git@github.com:<owner>/<repository>.git "$r/<repository>"
done

# Runtime A: the machine's own gh sign-in.
OFS_HOME=A/home OFS_ACTOR=first ofs register A/claim-factory \
  --checkout <owner>/<repository>=A/<repository>

# Runtime B: the second account. Its home passes GH_CONFIG_DIR to the source's commands.
OFS_HOME=B/home OFS_ACTOR=second ofs register B/claim-factory \
  --checkout <owner>/<repository>=B/<repository>
# Edit B/home/config.yaml so that it holds (docs/config.md):
#   commands:
#     env:
#       pass: [GH_CONFIG_DIR]

# Two terminals. Both polls come due at the same minute, which is the race.
OFS_HOME=A/home OFS_ACTOR=first ofs start
OFS_HOME=B/home OFS_ACTOR=second GH_CONFIG_DIR=$HOME/.config/gh-second ofs start
```

What to read afterwards, for every issue:

- `OFS_HOME=A/home ofs triggers issues` and the same for `B`: the issue is `started` in exactly
  one of the two, and `skipped … (claimed by <the other account> (<claimant>) since …)` in the
  other.
- On the issue: one claim comment, from the account whose runtime started it, and that account
  as the assignee. A second claim comment that stays means both runtimes held the issue: say so,
  with the two comments' times, because that is the case the comment cannot rule out.
- `ofs tasks` in both homes: the tasks of both together are one per issue, each on `ofs/I-<number>`.

To see a lease run out: set `leaseSeconds: 600` in both copies of the automation, stop runtime
A while a task of its own waits, and let B poll for more than ten minutes. B skips the issue,
then starts it; `ofs show` on B's task says whom it was taken over from. Start A again: at its
next poll it prints `lost the claim of issue-<number> to …`, and its task is cancelled.

**This run does not exercise the branch guard.** The example's blueprint ends without a
delivery, so nothing is pushed. The guard is held by a test against a local remote
(`test/runtime/work-source-claim.test.ts`), and can be seen by hand after the takeover above: in
the worktree of A's task and then of B's, `git push origin ofs/I-<number>` (never with
`--force`); the second is refused. A factory that delivers
([`examples/deliver-factory`](../deliver-factory)) makes that push itself.

**A branch a runtime that was gone left on the remote.** If A had pushed `ofs/I-<number>`
before it stopped, B's delivery for the same issue is refused, every time: the branch holds
commits B's does not. A person deletes or renames that branch on the remote, or finishes A's
work from it.
