# The review loop from people

What a task does after the runtime has opened a pull request and people review it on GitHub: it
waits for their verdict, has a fix planned and the plan approved by a person, makes the fix, pushes
it to the same pull request, and waits again. It ends when the pull request is approved.

This is a **factory**, not a new part of the runtime: the loop is written in `x-ofs` with the
pieces of 0.2.2 to 0.2.4 — a command stage that asks to be run again later
([execution.md](execution.md#running-a-command-again-later)), edges decided by an output and by a
gate's answer, a proof plan approved at a gate ([proof.md](proof.md)), a delivery that updates the
pull request it already opened ([delivery.md](delivery.md)) and the gate at a stage's visit limit.
The whole example is
[`examples/review-loop-factory`](../examples/review-loop-factory/factory.yaml).

It is the factory's own review ([review.md](review.md)) turned around: there, an agent of the
factory reviews the change before it leaves the machine; here, people review it on the forge and
the task carries what they asked for back into the work.

## The loop

```
implement ──▶ deliver ──▶ wait_for_review ──▶ (approved) ──▶ end
                 ▲              │
                 │        (changes_requested)
                 │              │
                 │              ▼
                 │          plan_fix ──▶ approve-plan gate ──▶ (stop) ──▶ end
                 │              ▲                 │
                 │          (revise)          (approve)
                 │              │                 │
                 │              └── plan_fix      ▼
                 └──────────────────────────── fix
```

| Stage | What it is | What decides where the task goes next |
| --- | --- | --- |
| `implement` | The change, with the factory's checks | one edge, in code |
| `deliver` | `x-ofs.deliver`: the runtime pushes the branch and opens the pull request, or updates the one that is open | one edge, in code |
| `wait_for_review` | A command stage: it asks `gh` for the review state and is run again while there is none | its own output `state` (`approved` / `changes_requested`) |
| `plan_fix` | `x-ofs.readOnly`: the plan of the fix, with the validation level of each criterion as an `x-proof` record | the answer at the `approve-plan` gate (`approve`, `revise`, `stop`) |
| `fix` | The fix, the checks, and `x-ofs.evidence: collect` for the approved plan | one edge, in code, back to `deliver` |

**No model decides an edge of this loop.** Every list of edges carries a condition — on the wait's
output or on the gate's answer — so the runtime follows the list itself and makes no foreman turn
([execution.md](execution.md#edges-decided-by-a-stages-output-or-by-a-gates-answer)); the rest are
single edges, which are taken in code. A test says so: the task's log holds no `edge` turn, and
every `edge.chosen` says `how: code`, `output` or `limit`.

## What the wait asks GitHub, and how often

The command runs `gh` **once** a run, and that call only reads:

```sh
host=${PR_URL#*://}
host=${host%%/*}
answer=$(gh api graphql --hostname "$host" -f query="$QUERY" -f url="$PR_URL") || exit 71
printf '%s' "$answer" | node -e "$DECIDE"
```

`QUERY` asks GitHub's GraphQL API for the pull request at that address: its `state`, its
`reviewDecision`, the commit its branch ends at (`headRefOid`), and its last 100 reviews, each with
its state, its body, its author, the commit it was made on and its first 100 comments on lines.
`DECIDE` is some thirty lines of `node` in the example's `x-ofs.run.env`: it reads that answer,
decides, and either writes the stage's outputs file — `state` and `comments` — or exits with a code
that says why not. One call means one picture of the pull request: the decision and the comments
cannot come from two different moments. `node` builds the outputs JSON, so no text a reviewer wrote
is assembled by a shell; and because the decision is a few lines of code and not a `jq` program,
the tests run the example's own lines against answers of every kind
(`test/runtime/review-loop-decide.test.ts`).

**The address of the pull request** reaches the command as `PR_URL`, from the one output the
runtime adds to a delivering stage (`{{outputs.deliver.pullRequest}}`,
[delivery.md](delivery.md#what-a-factory-declares), decision 353). It is never part of the
command's text: `{{` in a command is refused at `ofs validate`, because an output is written by an
agent and text spliced into a command would let that agent choose what the runtime runs. `gh api`
is told the host of that address, so a pull request on a GitHub Enterprise host is asked there.

**How often.** Every five minutes (`x-ofs.run.retry.intervalSeconds: 300`), for at most two days
(`maxRuns: 576`, `timeoutSeconds: 172800`; the first limit reached ends the waiting and fails the
task with which limit it was, how many runs were made and the last exit code). While it waits the
task is `waiting_retry` and holds no run slot, so a factory with many tasks waiting for reviewers
still runs others. The due time is in the task's log and row: a runtime restarted in the middle of a
wait picks it up at the recorded time, not a full interval after its own start.

| Exit code | What the command met | What the task does |
| --- | --- | --- |
| 0 | the pull request is approved, or changes were requested on the delivered commit | the stage ends with `state` and `comments` |
| 75 | no review decision yet, or changes requested only on an earlier commit | run again at the next interval |
| 71 | `gh` could not be asked, or its answer was not the pull request | run again at the next interval: the usual cause is a passing one, and one failed call should not end a task that waits for days |
| 70 | the pull request is closed, or merged without an approval | the task **fails** with that as its reason (below) |

A code the map does not list fails the task as well (`default: fail`).

## "Review state", with several reviewers and after a fix

The verdict is GitHub's own `reviewDecision` of the pull request; the wait counts no approvals
itself (decision 366). GitHub derives it from the **latest review of each reviewer** and from the
repository's own review requirement: `CHANGES_REQUESTED` while a reviewer's latest review asks for
changes, `APPROVED` once the required approvals are in and nobody is asking for changes, and
`REVIEW_REQUIRED` while a required review is missing. So:

- one reviewer asking for changes is enough to send the task to `plan_fix`, however many others
  approved;
- a reviewer who asked for changes and then approves moves the decision by themselves, because only
  their latest review counts.

**One thing is added to GitHub's verdict (decision 368): a request for changes counts only when it was made on
the delivered commit.** GitHub does not withdraw `CHANGES_REQUESTED` when a fix is pushed; it stays
until that reviewer reviews again or the review is dismissed. Read as it stands, the second wait of
the loop would end at once with the first round's verdict and comments, and the task would plan the
same fix again without anybody having looked at the new commit. So after a fix the wait goes on
(exit 75) until a review that asks for changes is on the commit the pull request now ends at —
which means a reviewer has to **review again**: approve, or request changes once more. A comment
alone does not move the task. An approval is taken as GitHub reports it, whichever commit it was
made on: whether an approval survives a push is the repository's own rule (*dismiss stale
approvals*), and GitHub applies it before the wait reads the decision.

**The comments** the plan stage reads are what was written about the delivered commit: for each
review made on it, who wrote it, its state and its body, and under it every comment the review left
on a line, as `path:line: text`. Reviews of earlier commits are left out — the fix for those was
already planned and made — and so is a review nobody submitted.

**A repository that requires no review.** GitHub can still give a `reviewDecision` there. Seen in
the real run of 2026-12-20, with the repository's owner as the reviewer, on a private
repository with no branch protection rule and no ruleset: empty before any review,
`CHANGES_REQUESTED` after the owner asked for changes, still `CHANGES_REQUESTED` after the fix was
pushed, and `APPROVED` after the owner approved — so the loop ran there as it is written
([`status.md`](status.md)). What it did **not** move for, on the same repository: an approving
review posted by a GitHub App left `reviewDecision` empty, so a review the factory itself posts
under an App identity ([review.md](review.md#posting-a-review-on-the-pull-request)) was no verdict
to this wait, which keeps waiting for a person. Requiring a review on the target branch (a branch
protection rule or a ruleset) is the repository's way of saying whose approval counts and how many
are needed; without one, the first approval GitHub counts ends the wait.

## The plan, and the validation level

`plan_fix` is declared `x-ofs.readOnly`
([execution.md](execution.md#turns-that-may-not-change-files)): its turn is refused `edit`, `delete`
and `move`, and a change it makes without asking is logged with its patch, undone and the attempt
rejected. It plans; the `fix` stage makes the change.

Its plan is a proof plan ([proof.md](proof.md)): one criterion per thing the reviewers asked for,
each with **how it will be proven** — a red/green test, a command, or a person reading the diff.
That is the validation level of the fix, and the `approve-plan` gate is where a person sets it:

| Answer | What the task does |
| --- | --- |
| `approve` | the plan is recorded as approved, and the task goes to `fix` |
| `revise` | the task goes back to `plan_fix` with the notes; the new plan voids the earlier approval |
| `stop` | the task ends at `end` — `completed`, not failed (decision 367). The pull request stays open, as the last delivery left it |

The gate prints the whole plan and every command the runtime will run, and it is
`x-ofs.answeredBy: person`: no delegate approves a plan.

**Nothing after that gate decides the level again.** The `fix` stage declares `x-ofs.evidence:
collect` and names no criterion and no command of its own; the runtime proves the criteria of the
**approved plan** in clean checkouts of the commit it made, and what the fix stage says about its
own results is recorded as ignored and changes nothing
([proof.md](proof.md#agent-supplied-evidence-is-not-accepted)). A criterion that fails rejects the
attempt like a failed check. The pull request's test plan then shows each criterion, ticked only
where the runtime proved it on the delivered commit.

## Going round again, and the limit

`fix` leads back to `deliver`, which finds the pull request it opened and **updates** it — the same
pull request, a new commit, the description written again — and then to the wait, which now waits
for a review of that new commit ([above](#review-state-with-several-reviewers-and-after-a-fix)).

The wait carries `x-ofs.maxVisits: 3` with
`x-ofs.atVisitLimit: { gate: true, accept: end }`
([execution.md](execution.md#the-gate-at-a-visit-limit)): after three rounds the edge into the wait
is held before it is taken, and the runtime opens its own `visit-limit` gate on the stage the edge
leaves, with `accept`, `again` and `stop`. A long exchange with reviewers therefore **asks a
person** instead of failing the task:

- `accept` takes the forward edge the wait names (`end`): the task ends and the pull request is
  left to the people on it;
- `again` enters the wait once more, and the limit is unchanged, so it asks again next time;
- `stop` fails the task, as reaching the limit would have.

The wait's limit is the one that is meant to be reached. `deliver`, `plan_fix` and `fix` are entered
once a round as well, and the default limit of a stage is 5, so with the defaults a person who
answered `again` twice would have found the task failed at `deliver`, with the fix made and not
pushed. The example therefore sets `x-ofs.maxVisits: 12` on those three. `plan_fix` is also entered
once more for every `revise`, and it carries its own `x-ofs.atVisitLimit: { gate: true, accept:
end }`: a plan sent back again and again asks a person too. `deliver` and `fix` have no edge a
person could sensibly accept in their place, so the twelfth round is where the task does fail — after
a person has said `again` nine times.

## A factory's own review that cannot end

The loop above waits for people. In the other one, where an agent of the factory reviews
([review.md](review.md)), the two sides can be at odds for good: the review asks for something the
implementer cannot give, nothing changes, and it asks again. A blueprint sends that to a person with
a condition on the verdict and on the work, before the edge that goes back to `implement`:

```yaml
to:
  - stage: stuck
    when: The review requested changes again and the work has not changed since it last did.
    x-ofs:
      when: { output: verdict, equals: changes_requested, workUnchanged: true }
  - stage: implement
    when: The review requested changes.
    x-ofs:
      when: { output: verdict, equals: changes_requested }
  - stage: deliver
    when: The review approved the change.
    x-ofs:
      when: { output: verdict, equals: approved }
```

`stuck` is a stage with a gate, and its answers are edges like any other:

| Answer | What the task does |
| --- | --- |
| `again` | goes back to `implement`; a text given with the answer (`--text`) is in the implementer's next prompt |
| `accept` | goes on to `deliver` with the work as it is |
| `stop` | ends at `end`: `completed`, with nothing delivered; the work stays on the task's branch |

The condition holds from the second request on the same commit, and not after one round without a
change: the implementer may have been right to change nothing, and the review may then approve. It
is a route this blueprint takes: a factory without the edge goes round as before, up to the visit
limit. [`examples/deliver-factory`](../examples/deliver-factory/factory.yaml) has the whole route,
and [execution.md](execution.md#when-the-work-has-not-changed) says what is compared.

`wait_for_review` above needs no such edge: it counts a request for changes only on the delivered
commit, and a person answers for every plan.

## An implementer that cannot go on

An implementer decides what a request leaves open and says so in its summary; it does not ask. In
rare cases no choice of its own can finish the task: every way on breaks an instruction it was
given, or needs a right it does not have. With `done` as its only result, its question would go to
the review as finished work. So the stage declares a gate the agent can ask for in the middle of
its work, with the result `needs_gate` in place of `done`:

```yaml
implement:
  gates:
    blocked:
      prompt: >-
        Only when no choice of your own can finish the task: every way on breaks an instruction
        you were given, or needs a right you do not have. Never for a preference. The question
        says what you need, the answer you recommend, and what you did so far.
      outputs: "'go-on', with the decision as its text, or 'stop'."
      x-ofs:
        answers: [go-on, stop]
        cancel: [stop]
        openIf: requested
  to: review
```

```
implement ──▶ (done) ──▶ review
   │   ▲
   │   └── (go-on, in the same conversation) ──┐
   │                                           │
   └──▶ (needs_gate) ──▶ blocked gate ─────────┤
                                               │
                                               └──▶ (stop) ──▶ cancelled
```

- **What the person sees is the question itself**, on the task's page, in `ofs gates` and
  wherever else the gate's text is shown. The gate's own `prompt` is for the agent: it stands in the stage's prompt
  and says when to ask.
- **Nothing else starts.** The stage has not ended, so its checks do not run and no edge is
  followed. What the agent changed so far is committed on the task's branch.
- **`go-on`** continues the same visit: the answer and its text are the agent's next message in
  the same conversation, with the gate's id. When it is done, the checks and the review follow as
  always. Every later review of the task is shown the question and the answer
  ([review.md](review.md#the-review-stage)), so it does not ask for what was decided.
- **`stop`** cancels the task (`x-ofs.cancel`, [execution.md](execution.md#gates)). The reason holds
  the question and the answer, and the work stays on the task's branch.
- **A task that asks nothing goes as before.** With `openIf: requested` the gate opens only
  when the agent asks for it. When the stage is done it is passed over: no command, no model call,
  no turn and no stage is added.

The agent can ask for the gate once in a visit; a second request is refused and it is asked for its
result again. A person answers, or a delegate whose rule in the machine config covers the gate
`blocked` ([cli.md](cli.md#who-can-answer-a-gate)).
[`examples/deliver-factory`](../examples/deliver-factory/factory.yaml) has this route beside
`stuck`, and this repository's own factory has it too.

## What a person sets up

What a delivery needs ([delivery.md](delivery.md#what-a-person-sets-up)): `gh` on the `PATH` of the
commands the runtime runs, signed in for the host of the remote. The wait's one `gh` call only
reads. The wait also runs `node`, which a machine that runs the runtime has. The task has to run
under a process that keeps looking at it — `ofs start`, or `ofs run`/`ofs resume` in the foreground
— for the wait to be run again at its due time.

## What is not covered

- **A review that only comments.** GitHub does not change `reviewDecision` for a `COMMENTED`
  review, so the wait keeps waiting; a reviewer who wants the task to act has to approve or request
  changes. What such a review says about the delivered commit is still in `comments` once a
  deciding review is in. A comment on the pull request's conversation, which belongs to no review,
  is not read at all.
- **A pull request merged or closed while the task waits** (decision 365). Three cases, each
  decided and tested:
  - *approved and merged* between two runs of the wait: the stage ends with `state: approved` and
    the task completes. The review said yes and the people on the pull request acted on it, which is
    the end the loop is for;
  - *merged without an approval*, or *closed* (whatever its review decision): the command exits 70
    and the **task fails**, with the state and the decision it saw in the command's output. The
    decision was taken outside the loop, and a task that kept waiting or quietly ended would say
    nothing about it. A person then marks the task with `ofs resolve <task>` when the work was
    taken by hand, or runs `ofs retry <task>` to start the wait again with fresh limits;
  - an address that is *no pull request* (any more) fails the same way.
- **A push to the task's branch by anybody else.** The wait compares reviews with the commit the
  pull request ends at, not with the commit the runtime delivered: a commit a person adds by hand
  is "the delivered commit" to it, and a request for changes made before that push stops counting.
- **More than 100 reviews, or more than 100 line comments in one review**: the wait reads the last
  100 reviews and the first 100 comments of each, in one call.
- **Posting the factory's own review on the pull request** ([review.md](review.md), `x-ofs.postReview`)
  is another setting and not part of this example. This loop reads GitHub and writes nothing to it
  but the delivery's own push and description.
- **More than one pull request or repository per task**, a pull request a person opened by hand,
  and a task that is on top of another one in a stack: the wait reads the pull request of this
  task's own delivery and no other.
- **More than one real run.** The loop was walked once against GitHub, on 2026-12-20: one task,
  one reviewer, one round — wait, a request for changes with a comment on a line, the plan, the
  gate, the fix, the same pull request updated, wait, an approval, completed
  ([`status.md`](status.md)). Not seen for real: several reviewers, a second round, `revise` and
  `stop` at the plan gate, the gate at the visit limit, a pull request closed or merged while the
  task waits, a repository that requires reviews, a wait of five minutes or of days, and a
  GitHub Enterprise host. Those have deterministic tests only — the scripted agent, a fake `gh`
  and a local bare repository as the remote (`test/runtime/review-loop-*.test.ts`,
  `test/helpers/review-loop.ts`, and `test/exec/read-only-stage.test.ts` for the read-only stage
  on its own).

## On Windows

The wait's command is written for `sh`, and the example says so (`x-ofs.run.shell: sh`). On Windows
the runtime starts **Git for Windows'** `sh` — looked up on `PATH` outside `System32` and
`WindowsApps`, whose `bash.exe` starts WSL, and then in Git's own install folders
([execution.md](execution.md#a-command-stage)). The CI job for Windows has it, and the tests of this
loop run there as they do elsewhere: the fake `gh` is this process's own `node` linked as `gh.exe`
and the command's text uses nothing but `sh`'s own syntax (`${…#…}`, `$(…)`, `||`, a pipe and the
built-in `printf`), `gh` and `node`, so no `jq`, no `grep` and no Unix-only tool is needed.
