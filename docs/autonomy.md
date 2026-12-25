# The policy of a gate

A factory can say in plain language which changes need no person. `x-ofs.autonomy` on a gate names
that policy. When the gate is about to open because its stage is done, the runtime works out what
the policy would have done and records it.

**It changes nothing yet.** The only mode is `shadow`: the gate opens as it would without a
policy, a person answers it, and the task goes where that answer sends it. The assessment is there
to be compared with the answer. A mode that keeps a gate closed is not built
([`roadmap.md`](roadmap.md)).

The code is in `src/autonomy`. The executor calls it at one place, where a completion gate opens.

## What the factory author writes

On the gate:

```yaml
gates:
  ship:
    prompt: Read the review and the diff. Answer 'ship' or 'rework'.
    x-ofs:
      answers: [ship, rework]
      rework: [rework]               # the answers that ask for changes
      autonomy:
        mode: shadow                 # the default, and the only mode
        require:                     # step 1
          - checks-passed-first-run
          - criteria-proven
          - review-approved
          - no-rework
        never:                       # step 2
          - paths: ["migrations/**", ".github/**"]
          - dependencyChange: true
          - minDiffLines: 800
        judge: no-person-needed      # step 3: a scorer of the factory
        votes: 3                     # the default
```

The policy itself is the Markdown body of an ordinary scorer
([`measure.md`](measure.md#scorers)), here `scorers/no-person-needed/scorer.md`:

```markdown
---
name: No person needed
description: Says whether a change may go on without a person reading it.
scopeMode: task
labels:
  - value: no-person
    score: 1
    description: Nothing in the policy asks for a person.
  - value: person
    score: 0
    description: The policy asks for a person, or the change cannot be judged from the diff.
passingScore: 1
samplingRate: 0
model: <a cheap model the default adapter offers>
---
Send the change to a person when it touches money, permissions or the deletion of data, or when a
test was removed or made weaker. Documentation and small fixes with a new test need no person.
```

Its labels must be exactly `no-person` and `person`, and it must have a model.
`samplingRate: 0` keeps `ofs score` from scoring finished tasks with it unless it is named.

The gate must say in `x-ofs.rework` which of its answers ask for changes
([`execution.md`](execution.md#gates)): that is how a person's answer is compared with the policy.
List each answer that does not take the change as it is, one that rejects it and ends the task
too. The declaration has its own effect on the gate, with or without a policy: such an answer may
carry new criteria, and the edge after it is a kickback unless it leads to `end`. It changes
neither when the gate opens nor which edge is taken.

`ofs validate` checks that the labels, the model and `x-ofs.rework` are there
([`validation.md`](validation.md)), and refuses a policy on a gate that approves a proof plan or
proposed criteria: there is no change yet to judge.

## What decides, in order

The first step that says "a person" decides. The result is `no-person` only when none does.

### 1. `require`: facts from the log

Each is computed from the task's events. One that does not hold means `person`, and no model is
asked.

| Fact | Holds when |
| --- | --- |
| `checks-passed-first-run` | at least one check ran (`check.ran`) and none failed |
| `criteria-proven` | the proof plan is approved, every criterion is proven on the task's last commit, and no tamper flag was raised ([`proof.md`](proof.md)) |
| `review-approved` | the task had a review, the last result of every review stage it entered is an approval, and no other stage committed work after it. A review that was skipped is not an approval |
| `no-rework` | no stage was entered a second time |

### 2. `never`: changes that always need a person

Rules over the task's diff. A rule matches when **every** condition it sets holds; one matching
rule means `person`, and no model is asked. `paths`, `minDiffLines` and `testFilesChanged` mean
what they mean in `x-ofs.risk` ([`review.md`](review.md)), with that setting's `testFiles`.
`dependencyChange: true` matches when a manifest or a lock file of a common package manager
changed, `false` when none did; the list is in `src/autonomy/never.ts`.

A task with no diff to read gives `person` here, or in step 3 when the policy has no rules.

### 3. `judge`: a model reads the policy

The judge gets the policy, the request, the facts of step 1 and the complete diff against the base
commit the log records. It never gets an agent's turn, output or summary: the author's own words
are what it must not be argued by. A diff over 60 000 bytes is not cut; it means `person`, and so
does an empty one.

Each vote is a turn in a new conversation and in an empty scratch folder, on the scorer's model on
the machine's default adapter, under the factory's turn limits. The votes are asked one after
another. The first that is not a valid `no-person` decides `person`, and the rest are not asked.
An answer that is not valid, a failed turn, and a turn that was cut or did not end by itself are
no valid vote; the judge is not asked to correct one. Where the adapter may not work on the task
([execution.md](execution.md#an-agent-for-attended-work-only)), no judge is asked, and that decides
`person` too.

## What is recorded

- `autonomy.voted`, one per vote, written with the vote's turn. A run that stops between two votes
  goes on after those the log holds.
- `autonomy.assessed`, in the step that opens the gate: the gate, the mode, the result, the step
  and the rule that decided, the facts, each vote with its reason, and the policy's digest.
- `gate.evaluated` has `how: autonomy` for such a gate.

[`events.md`](events.md#the-policy-of-a-gate) has the payloads. `ofs log` prints them, and
`ofs show <task>` prints the assessment of each gate that has one (here a policy that requires
`no-rework` alone):

```console
  autonomy policy (shadow: what it would have done, the gates open all the same):
    gate g-sample (ship, open): person: step never, rule 2 (dependency file package.json changed)
      no-rework: holds (every stage was entered once)
```

The control room does not show it yet.

## The record of a policy

`ofs autonomy record` compares the assessments with what people answered.

**The label** is the answer of a person at an interactive terminal: `person` when the gate lists it
in `x-ofs.rework`, `no-person` when it is another of the gate's answers. Where the task went after
it does not count, so an approval given twice, because a later step failed in between, is an
approval both times. An answer given without an interactive terminal, from the control room's page,
or by a delegate is no label.

**A miss** is a `no-person` where the person asked for changes. Agreement and misses are reported
apart, because a policy that sends everything to a person can agree often and is useless:

| Figure | What it is |
| --- | --- |
| agreement | the share of labelled assessments where the policy and the person agree |
| miss rate | misses as a share of the labelled assessments that said `no-person` |
| thresholds | at least the scorer's `validation.minSamples` labelled assessments (20 when it sets none) and a miss rate of at most 5 %. Nothing acts on it yet |

The record is computed from the log each time. Only assessments made under the policy **as it is
now** count: editing the scorer's text, labels or model, `require`, `never`, `votes`, or the gate's
`answers` or `rework` gives the policy another digest, so the old assessments are void and a new record starts. `ofs score
agreement` is not used for a policy: it compares scores, and a vote is not one.

## Trying a policy on past tasks

`ofs autonomy replay` runs steps 1 and 2 of the policy as it is now over the gates that past tasks
opened, and prints each result and the rule that decided. It asks no model and writes nothing. The
facts are read from the log as it stood before the gate, and the diff between commits the log
names, so the same log and repository give the same answer. A gate those steps leave to the judge
is `undecided`.

With `--judge` it asks the judge again, for tasks that have ended; a task that has not stays
`undecided`. That costs the same turns as at a gate. The turns are recorded in the task's log as
judge turns, and no assessment is written, so a replay never counts in the record.

A diff needs the commits: when a task's worktree is gone, they are read from the checkout this
machine maps for the repository ([`config.md`](config.md)). When they are in neither, the result
is `person` with the rule `no-diff`. So it is for a task with several repositories when the log
does not name the head of each: its gate was not assessed when it opened, or a required fact
decided before the diff was read.

## What it is not

- **Not a boundary.** The judge reads a diff written by the agent it judges, and a diff can hold
  text addressed to the judge. The judge can also be wrong.
- **Not an independent judge.** It runs on the default adapter, so it can be of the same model
  family as the author.
- **Only committed work is judged.** A factory that does not let the runtime commit has an empty
  diff here, which means `person`.
- **A gate a worker asked for, a visit-limit gate and a gate that stayed closed are not
  assessed.** Only a gate that opens because its stage is done is.
