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

The command runs `gh` twice, both times reading only:

```sh
gh pr view "$PR_URL" --json state,reviewDecision --jq '[.state, (.reviewDecision // "NONE")] | join(" ")'
gh pr view "$PR_URL" --json reviewDecision,reviews --jq '{ state: …, comments: … }'
```

The first says whether the pull request is still open and what its review decision is. When it is
`APPROVED` or `CHANGES_REQUESTED`, the second writes the stage's outputs file — `state` and
`comments`, the bodies of the reviews with who wrote them — and the stage ends with those outputs,
which the next stage reads. `gh`'s own `--jq` builds that JSON, so no text a reviewer wrote is
assembled by a shell.

**The address of the pull request** reaches the command as `PR_URL`, from the delivering stage's
outputs (`{{outputs.deliver.pullRequestUrl}}`, [delivery.md](delivery.md#what-a-factory-declares)).
It is never part of the command's text: `{{` in a command is refused at `ofs validate`, because an
output is written by an agent and text spliced into a command would let that agent choose what the
runtime runs.

**How often.** Every five minutes (`x-ofs.run.retry.intervalSeconds: 300`), for at most two days
(`maxRuns: 576`, `timeoutSeconds: 172800`; the first limit reached ends the waiting and fails the
task with which limit it was, how many runs were made and the last exit code). While it waits the
task is `waiting_retry` and holds no run slot, so a factory with many tasks waiting for reviewers
still runs others. The due time is in the task's log and row: a runtime restarted in the middle of a
wait picks it up at the recorded time, not a full interval after its own start.

| Exit code | What the command met | What the task does |
| --- | --- | --- |
| 0 | a review decision is in | the stage ends with `state` and `comments` |
| 75 | no review decision yet | run again at the next interval |
| 71 | `gh` could not be asked | run again at the next interval: the usual cause is a passing one, and one failed call should not end a task that waits for days |
| 70 | the pull request is merged or closed | the task **fails** with that as its reason (below) |

A code the map does not list fails the task as well (`default: fail`).

## "Review state" when there are several reviewers

The wait reads **one** field, GitHub's own `reviewDecision` of the pull request, and computes
nothing of its own (decision D-loop-4). GitHub derives it from the **latest review of each reviewer** and from the
repository's own review requirement: `CHANGES_REQUESTED` while a reviewer's latest review asks for
changes, `APPROVED` once the required approvals are in and nobody is asking for changes, and
`REVIEW_REQUIRED` while a required review is missing. So:

- one reviewer asking for changes is enough to send the task to `plan_fix`, however many others
  approved;
- a reviewer who asked for changes and then approves moves the decision by themselves, because only
  their latest review counts;
- the comments the plan stage reads are the bodies of **every** review, not only the deciding one.

**A repository that requires no review** leaves `reviewDecision` empty, and the wait then finds no
decision until its limit is reached. A factory that uses this loop should require a review on the
branch the pull request targets (a branch protection rule or a ruleset); a repository without one
has nothing for the loop to wait for.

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
| `stop` | the task ends at `end` — `completed`, not failed (decision D-loop-5). The pull request stays open, as the last delivery left it |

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
pull request, a new commit, the description written again — and then to the wait. So a second
round of reviewing starts where the first one left off.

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

## What a person sets up

What a delivery needs ([delivery.md](delivery.md#what-a-person-sets-up)), and nothing more: `gh` on
the `PATH` of the commands the runtime runs, signed in for the host of the remote. The wait's `gh`
calls only read. The task has to run under a process that keeps looking at it — `ofs start`, or
`ofs run`/`ofs resume` in the foreground — for the wait to be run again at its due time.

## What is not covered

- **A review that only comments.** GitHub does not change `reviewDecision` for a `COMMENTED`
  review, so the wait keeps waiting; a reviewer who wants the task to act has to approve or request
  changes. Comments that are not part of a review (an issue comment on the pull request, a reply in
  a review thread) are not read at all.
- **A pull request merged or closed while the task waits.** The command exits 70 and the **task
  fails**, with the state it saw in the command's output: the decision was taken outside the loop,
  and a task that kept waiting or quietly ended would say nothing about it
  (decision D-loop-3). A person then marks the task with `ofs resolve <task>` when the work
  was taken by hand, or runs `ofs retry <task>` to start the wait again with fresh limits.
- **Posting the factory's own review on the pull request**, and the identity it would act as: a
  separate part of 0.2.5 ([roadmap.md](roadmap.md)). This loop reads GitHub and writes nothing to
  it but the delivery's own push and description.
- **More than one pull request or repository per task**, a pull request a person opened by hand,
  and a task that is on top of another one in a stack: the wait reads the pull request of this
  task's own delivery and no other.
- **A real run.** This part has deterministic tests only — the scripted agent, a fake `gh` and a
  local bare repository as the remote (`test/runtime/review-loop-*.test.ts`,
  `test/helpers/review-loop.ts`, and `test/exec/read-only-stage.test.ts` for the read-only stage
  on its own). Nothing in it has been run against GitHub yet; what
  [`status.md`](status.md) says about real runs is the record.

## On Windows

The wait's command is written for `sh`, and the example says so (`x-ofs.run.shell: sh`). On Windows
the runtime starts **Git for Windows'** `sh` — looked up on `PATH` outside `System32` and
`WindowsApps`, whose `bash.exe` starts WSL, and then in Git's own install folders
([execution.md](execution.md#a-command-stage)). The CI job for Windows has it, and the tests of this
loop run there as they do elsewhere: the fake `gh` is this process's own `node` linked as `gh.exe`
and the command's text uses nothing but `sh`'s own syntax (`$(…)`, `case`, `>` and `||`) and `gh`'s
`--jq`, so no `jq`, no `grep` and no Unix-only tool is needed.
