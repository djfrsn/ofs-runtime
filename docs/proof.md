# Proof

An agent saying "the tests pass" proves nothing. With proof settings, a factory works like this:

1. A **plan stage** writes down each acceptance criterion of the request and how it will be
   proven, as a structured `x-proof` record.
2. A **person approves** that plan at a gate. Implementation cannot start before that.
3. The agent implements. The runtime commits its work.
4. The **runtime proves** every criterion itself, by running the approved commands in clean
   checkouts of the final commit. What the agent reports about its own results is ignored.
5. `ofs evidence <task>` writes an **evidence sheet**: one self-contained HTML file, built from
   the event log, with every criterion, its status and its evidence.

A factory without these settings runs exactly as before.

## The YAML

The complete example is [`examples/proof-factory`](../examples/proof-factory/factory.yaml).

```yaml
x-ofs:
  proof:
    allowUnproven: false   # default; true carries a criterion without a proof as "unproven"
    mutation: false        # default; see "Mutation check"
    # setup: npm ci        # run in each clean checkout before a proof command

blueprint:
  worker: foreman
  start:
    to: plan
  stages:
    plan:
      worker: planner
      prompt: List the acceptance criteria and how each will be proven.
      outputs: The acceptance criteria and how each is proven, under "x-proof".
      x-ofs:
        proofPlan:
          gate: approve-plan          # a gate of this stage
          # approve: [approve]        # default: the gate's first allowed answer
      gates:
        approve-plan:
          prompt: Approve the proof plan? Implementation starts only after you approve it.
          outputs: "'approve', or 'revise' with notes."
          x-ofs:
            answers: [approve, revise]
      to:
        - stage: implement
          when: The approve-plan answer is 'approve'.
        - stage: plan
          when: The approve-plan answer is 'revise'.

    implement:
      worker: implementer
      prompt: Implement the request and add the test files the approved plan names.
      outputs: A one-line summary.
      x-ofs:
        evidence: collect             # the runtime proves the approved plan after this stage
        checks:
          - name: tests
            run: node --test
      to: end
```

| Setting | Where | Meaning |
| --- | --- | --- |
| `x-ofs.proofPlan` | stage | `{ gate, approve? }`. The stage must return an `x-proof` record. `gate` is a gate of the same stage; it must always open (no `when`, no `openIf`) and have `x-ofs.answers`. An answer in `approve` (default: the first allowed answer) approves the plan. |
| `x-ofs.evidence` | stage | `collect`. After the stage's checks pass and the runtime has committed its work, the runtime proves every criterion of the approved plan. The stage refuses to start (the task fails with the reason) when the latest plan is not approved. |
| `x-ofs.proof.allowUnproven` | factory | Default `false`: a criterion without a proof method blocks the plan. `true`: it is carried as `unproven`, in the events and on the sheet. |
| `x-ofs.proof.mutation` | factory | Default `false`. See [Mutation check](#mutation-check). |
| `x-ofs.proof.setup` | factory | A command run in every clean checkout before the proof command (for example `npm ci`). Written by the factory's author, not by an agent; shown at the plan gate. |

`ofs validate` checks what it can without running anything (codes `proof/invalid-plan-gate` and
`proof/invalid-evidence-stage` in [`validation.md`](validation.md)): the plan gate exists on the
stage, is unconditional and has answers; `approve` lists allowed answers; `evidence` is on a leaf
stage that is not the plan stage, some stage sets `proofPlan`, and the factory does not turn the
runtime's commits off.

## The plan record

The plan stage returns its plan under the `x-proof` key of its outputs. Schema:
[`schemas/x-proof.schema.json`](../schemas/x-proof.schema.json). The runtime adds the format to
the stage's prompt.

```json
{
  "x-proof": {
    "criteria": [
      { "id": "c1", "text": "add(2, 3) returns 5",
        "proof": { "type": "test", "run": "node --test math.test.mjs", "files": ["math.test.mjs"] } },
      { "id": "c2", "text": "The whole suite passes",
        "proof": { "type": "command", "run": "node --test" } },
      { "id": "c3", "text": "The home page renders on desktop and phone",
        "proof": { "type": "screenshot", "run": "node scripts/shot.mjs",
                   "viewports": [{ "width": 1280, "height": 720 }, { "width": 390, "height": 844 }],
                   "files": ["home.png"] } },
      { "id": "c4", "text": "The bundle gets smaller",
        "proof": { "type": "metric", "run": "node scripts/bundle-kib.mjs", "direction": "lower", "minChange": 1 } },
      { "id": "c5", "text": "The error message reads well",
        "proof": { "type": "human", "instructions": "Read the new message in the diff." } }
    ]
  }
}
```

The result is validated when it arrives. An invalid plan is sent back to the agent with the reason,
like any rejected output, within `maxAttempts`. A plan is invalid when:

- it does not match the schema (ids are `[A-Za-z0-9._-]`, unique; file paths are relative, without `..`);
- a criterion has no proof and the factory does not allow unproven criteria;
- the factory has several repositories and a proof does not name one (`"repository": "owner/name"`),
  or names one the factory does not have;
- a proof command matches a deny rule of the runtime's default permission policy
  ([`harness.md`](harness.md)): for example `git push`, `gh pr merge`, `ofs answer`, `sudo`, or a
  destructive command on a path outside the checkout (`rm -rf /`, `> /etc/x`). Proof commands
  are written by an agent and run by the runtime outside the agent permission policy, so they are
  held to the same deny rules; they also run marked as an agent session, so a script they call
  cannot answer a gate. Write files to `$OFS_EVIDENCE_DIR` from a script, not with a shell
  redirection on the command line (a path with a variable counts as outside the checkout).

Agent-written result keys are removed before validation and recorded as ignored (see below).

### Proof types

Each `run` is a shell command, run from the repository root of a clean checkout. Default timeout
600 seconds per run (`timeoutSeconds` on the proof).

| Type | Fields | Passes when |
| --- | --- | --- |
| `command` | `run` | `run` exits 0 on the head commit. |
| `test` | `run`, `files` | Red/green. On a clean checkout of the **base** commit with the head version of `files` laid over it, `run` must **fail** (any non-zero exit or timeout); on a clean checkout of the **head** commit it must exit 0. A test that passes on the base commit is rejected: it does not show that the change works. |
| `screenshot` | `run`, `viewports` (`[{ width, height }]`), `files` | `run` is the factory's own browser script (the runtime bundles no browser). It runs once per viewport with `OFS_VIEWPORT_WIDTH`, `OFS_VIEWPORT_HEIGHT` and `OFS_EVIDENCE_DIR` (a fresh folder per viewport). Exit code 0 is the assertion, and every file in `files` must exist in `$OFS_EVIDENCE_DIR`. Each image is hashed and stored. |
| `video` | `run`, `files`, `viewports?` | Like `screenshot`, for recordings; without `viewports` it runs once. |
| `metric` | `run`, `direction` (`lower` / `higher` is better), `bound?`, `minChange?` (at least one) | `run` exits 0 and the **last non-empty line of its output** (stdout and stderr together), trimmed, is a decimal number (`42`, `-1.5`, `3e2`). `bound`: the head value is at most (`lower`) or at least (`higher`) the bound. The base commit is always measured too, for the record (without `minChange`, a base that cannot be measured is recorded as null). `minChange`: the head value must be better than the base value by at least `minChange` in the metric's units (`0`: not worse; negative: a tolerated regression). |
| `artifact` | `path`, and `digest` (sha256) **or** `run` | The file exists in the head commit (a regular file) and has that sha256, or `run` exits 0 with `$OFS_ARTIFACT` set to its path. The file is stored. |
| `human` | `instructions?` | Never passes automatically: always `needs_human`. |

A criterion without a proof (`proof` absent or `null`) is `unproven` when the factory allows it.

Proof commands get the cleaned environment that checks get ([`config.md`](config.md#what-a-command-the-runtime-runs-sees-and-why),
decision 238): a fixed list of what a shell and the common tools need, and the names
`commands.env.pass` in the machine config lets through. On top of that they get `OFS_TASK_ID`,
`OFS_STAGE`, `OFS_PROOF_CRITERION`, `OFS_PROOF_COMMIT` and `OFS_EVIDENCE_DIR` (and the
viewport or artifact variables of their type), with `OFS_AGENT_SESSION=1` and without
`OFS_HUMAN_NON_INTERACTIVE`. The agents' model credentials (`CLAUDE_CODE_OAUTH_TOKEN`,
`ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `OPENAI_API_KEY`) are removed even when
`commands.env.pass` names one: a proof command's output is stored and shown on the sheet. A
proof that needs another variable of your shell (a browser's path, a token of its own) does not
see it until you add its name to `commands.env.pass`; `ofs doctor` prints the names a command
gets. Whatever you pass is visible to every check and proof command on the machine: read the
commands at the plan gate.

### Several repositories

A proof names its repository with `repository: owner/name`; with one repository it defaults to
that one. The proof runs in clean checkouts of that repository; its base commit is where the
task's branch started (`ofs/<task>`), its head commit the branch's tip.

## Approval

The plan is approved when a person answers the plan gate with an approving answer. The runtime
then records `proof.plan.approved` with the plan's digest.

- The gate's prompt, as `ofs run` and `ofs gates` print it, is the gate's own prompt followed by
  the whole plan: every criterion, its proof, and **every command the runtime will run**, so the
  person approves exactly what will run.
- An agent cannot ask for the plan gate mid-work (`needs_gate`); that request is refused. The
  gate opens only after the plan is recorded, in the same stage visit, so the approval is tied to
  that plan's digest.
- A new plan (for example after `revise` sends the task back to the plan stage) voids the
  earlier approval.
- Nothing an agent can call approves a plan. A **delegate's** answer does not approve one either
  (`ofs answer --as`, [`cli.md`](cli.md#who-can-answer-a-gate), 334), however the machine's
  `delegates` are declared: the evidence rests on a person having read the plan, so the plan gate
  is one of the places that keeps requiring a person. A delegate's approving answer is recorded
  like any other answer and no `proof.plan.approved` follows it, so the evidence stage still
  refuses to start. Declare the plan gate `x-ofs.answeredBy: person` to have the answer refused
  outright.

## Evidence collection

On the evidence stage, after its checks pass and after the runtime's commit, in the same step:

1. For each criterion of the approved plan, in order, the runtime creates a detached temporary
   git worktree of the head commit (and of the base commit where the proof needs it) under
   `$OFS_HOME/factories/<id>/proof/<task>/`. Untracked and ignored files of the agent's
   worktree (installed dependencies, local files) are not there; use `x-ofs.proof.setup` to
   install what proofs need.
2. It runs the proof, keeps each run's output (the last 16000 characters) and every evidence file
   in the factory's blob area (`factories/<id>/blobs/<sha256>`), and records one
   `proof.evidence.collected` event per criterion with the commit SHAs, exit codes, durations,
   output digests and blob references.
3. It removes the temporary worktrees (also on failure). A worktree left behind by a killed run
   is removed before its path is used again. `git worktree prune` is never run.

A `failed` criterion fails the stage attempt the way a failing check does: the reason and the
last output go back to the agent, and it is asked again within `maxAttempts`; then the task fails.
`unproven` and `needs_human` do not fail the stage.

**When an answer at a gate changes the task's criteria** (`ofs answer --criteria` or its single
flags, [`cli.md`](cli.md)) and the task has a proof plan, the task goes through its plan stage
again before any proof runs:

- The edge the answer chose is followed, but the runtime enters the stage that recorded the
  plan in place of the stage the edge names. `edge.chosen` holds both (`to`, and `insteadOf`
  for the stage the edge names), and `ofs log` says so. From the plan stage the task goes on
  by that stage's own edges, which is how it reached the implementing stage the first time.
- The plan stage is told that the criteria were changed (gate, answerer, time), that the last
  plan no longer stands, and to plan for the list under "Acceptance criteria" with its ids. Its
  new plan voids the earlier approval, so the plan gate opens again and a person approves the
  new plan before the evidence stage may start.
- It is an entry of the plan stage like any other: it counts towards that stage's `maxVisits`,
  and at the limit the task fails or the `visit-limit` gate opens
  ([`execution.md`](execution.md#the-gate-at-a-visit-limit)). The stage the edge names is not
  entered by that edge and gets no visit from it.
- Nothing is routed when the edge leads to the plan stage anyway.

The plan stage must be one the gate's edge can enter: a stage of the same scope as the gate's
stage. Where it is not (the gate is inside a scope and the plan was made outside it), the answer
with new criteria is **refused**, with nothing logged, and the message names the plan stage:
the old plan's proofs are never run against criteria they were not made for, and never skipped.
Answer without new criteria, or cancel the task and start one with them.

A task whose log already holds changed criteria after its plan (written by a version before
this rule) is routed the same way at its next answered gate. Until then its evidence stage is
told, above the plan, that the plan was approved before the criteria were changed, that its
proofs still run and still reject, and that the list in force is what a review judges.

Evidence requires a git worktree. An evidence stage in a task without one fails the task.

A crash during collection writes nothing: on restart the step runs again from its start (the
last check, or the stage's turn when it has no checks), finds nothing left to commit, and the
whole collection runs again. A crash after the runtime's commit but before its step is stored
loses the `workspace.committed` event (as for any stage); the evidence still names the commit it
proved.

## Agent-supplied evidence is not accepted

On a plan or evidence stage, these output keys are treated as the agent's own claims:

- top-level outputs: `x-proof-results`, `proofResults`, `proof-results`, `evidence`, `x-evidence`;
- in the `x-proof` record: `results`, `evidence`, `status`;
- in each criterion: `status`, `result`, `results`, `evidence`, `passed`, `verified`, `proven`.

They are recorded as `proof.agent_evidence.ignored` (their paths and a digest of their values, not
the values) and never change a criterion's status. They are removed from the plan before it is
validated and recorded. Statuses come only from commands the runtime ran.

## Tampering checks

**Tamper flag.** For each `test` proof, the runtime looks at the task's diff (base..head) for the
named test files: a file that **existed on the base commit and was modified or deleted** is
flagged (`proof.tamper.flagged`, and on the sheet). A **new** test file is normal for red/green and
is not flagged. A flag does not fail the stage; it asks a reviewer to look.

## Mutation check

Off by default (`x-ofs.proof.mutation: true` turns it on). For `test` and `command` proofs that
passed on the head commit:

1. The changed files are those of `git diff --name-status --no-renames base head`, minus every
   test file named in a `test` proof of the plan, sorted by path; at most 20 are tried (the rest
   are counted as skipped).
2. In one clean checkout of the head commit, each file in turn is restored to its base version
   (deleted if the task added it), the proof's command runs, and the checkout is reset.
3. A revert that makes the command fail is "killed"; one after which it still passes "survived".
4. The proof fails when files were reverted and **none** was killed: the proof does not depend on
   the change. With no changed source file, the check does not apply.

## The evidence sheet

```console
$ ofs evidence t-k3m9qa
evidence sheet of task t-k3m9qa: /path/to/.ofs/factories/proof-factory-3f9a1c2e/evidence/t-k3m9qa.html
  2 of 2 criteria proven by the runtime
  passed: c1 add(2, 3) returns 5
  passed: c2 The whole suite passes
```

The file is written under the factory's state folder (or `--out <file>`) and opened with the
platform's opener (`open`, `xdg-open`, `start`) unless `--no-open` or `OFS_NO_OPEN=1`. `--json`
prints the summary and the path. A task without a plan gets a short text summary instead, exit 0.

The sheet is generated from the task's events alone, plus the blobs they reference. It holds, in
order:

- the task id, its status, the plan's digest and who approved it at which gate;
- the request;
- a verdict ("All 3 criteria proven by the runtime.", or "2 of 3 ...");
- a table of the criteria with pass / fail / unproven / needs human / not collected; criteria an
  answer at a gate put in place of the plan's (`ofs answer --criteria`) are listed instead of
  them, as unproven, until a new plan is recorded;
- per criterion: the proof type and reason, the repository with base and head commits, each run
  (label, command, exit code, commit, output digest and the output's tail), metric values,
  mutation results, and the evidence files: images inline, videos inline up to 5 MiB (otherwise
  their digest and a note);
- the commits: base and head per repository, and every commit the runtime made;
- tamper flags;
- the review: the reviewer and the independence level from the review policy's events
  (`risk.computed`, `review.assigned`, `review.skipped`), or "No reviewer recorded.";
- evidence the agent reported and the runtime ignored;
- **what was not proven**, in plain sentences: failed, unproven and needs-human criteria, a plan
  that was not approved, a later commit than the one proven, and tamper flags;
- the commands of the approved plan.

It is one HTML file with no scripts, no network requests and no external styles, fonts or images
(a Content-Security-Policy forbids them), works in light and dark mode, and HTML-escapes every
value. It holds no time stamps; command output may hold whatever the commands printed.

A delivering stage can have the runtime publish the same sheet **on the pull request**, as the
artifact `ofs-evidence-<task>.html` (`x-ofs.deliver.artifacts.evidence`,
[`delivery.md`](delivery.md#pull-request-artifacts)): the file is rendered again from the log at
delivery time, so a reader of the pull request sees the evidence without this machine.

## Reading proofs from code

The test plan of a pull request the runtime opens is built from the same events: one checkbox line
per criterion of the approved plan, ticked only where the runtime proved it on the delivered
commit ([`delivery.md`](delivery.md#the-description)).

`proofSummary(events)` in [`src/proof/summary.ts`](../src/proof/summary.ts) is a pure function
that returns the plan, each criterion with its status and latest evidence, the tamper flags, the
commits and the "not proven" statements from a task's events. The event payloads are in
[`events.md`](events.md#proof).
