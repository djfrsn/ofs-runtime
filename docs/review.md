# Review policy

A factory can have a change reviewed by a model other than the one that wrote it. The factory
says *that* a stage is a review and which workers play which part; the machine says *which*
models those parts use. The runtime then picks the most independent reviewer this machine
offers, decides from the change how hard to look (the risk tier), and records every choice in
the task's log.

This page is for someone setting it up for the first time. The example factory is
[`examples/review-factory`](../examples/review-factory).

This is the review a factory makes of its own change, before it leaves the machine. The review
**people** leave on the pull request afterwards, and what a task does with it, is
[`review-loop.md`](review-loop.md).

## In one minute

1. In the factory, give workers a **role** and mark a stage as a **review**:

   ```markdown
   ---
   description: Implements changes.
   x-role: implementer
   ---
   ```

   ```yaml
   stages:
     review:
       worker: reviewer          # its worker.md says `x-role: reviewer`
       prompt: For each criterion, name the test that shows it, or say that no test does.   # added after the runtime's brief
       x-ofs:
         review: true
       to:
         - { stage: implement, when: The review requested changes. }
         - { stage: end, when: The review approved the change. }
   ```

2. On each machine, map the roles to models in `$OFS_HOME/config.yaml`:

   ```yaml
   roles:
     foreman:     { adapter: claude-code, model: sonnet }
     implementer: { adapter: claude-code, model: opus }
     reviewer:    { adapter: claude-code, model: sonnet }
   ```

   Give the foreman a role too (`x-role: foreman`). A worker without one runs on what the
   factory files say, so a factory that leaves its foreman out still calls that provider on
   every routing decision ([Workers without a role](#workers-without-a-role)).

3. `ofs run "..."` as usual. The log shows the tier and the reviewer it chose:

   ```console
       stage review started (visit 1, child run, worker reviewer, fresh session)
       review: risk medium (mechanical medium, declared none, model none)
       review: reviewer claude-code/sonnet (different-model from implementer on claude-code/opus)
   ```

## Roles

A worker declares a role with `x-role: <name>` in its `worker.md` front matter.
A role name is letters, digits, `-` and `_`. The role that writes code is `implementer`.

Two old spellings mean the same for one version, and a warning (`x-ofs/old-role`) says what to write:
`x-ofs: { role: <name> }`, and the name `worker` for `implementer`. A factory that says
`x-role: worker` runs on `roles.implementer` ([`cli.md`](cli.md#older-names)). Naming two different
roles is an error.

The machine config's `roles` section maps each role to an adapter and a model
([`config.md`](config.md)). The mapping **replaces** the worker's harness (its `model`,
`harness`, or `workerDefaults`) on this machine. The worker's reasoning level is kept when the
mapped adapter supports one; a `reasoningLevel` in the mapping wins. Workers without a role run
exactly as before. The mapping is read again for each turn and each reviewer that is chosen
([`config.md`](config.md#when-the-config-is-read)).

A role is also how one task asks for another reasoning level: `ofs run --effort high` is the
level of the role `implementer` for that task only, and `--effort reviewer=high` the reviewer's
([`cli.md`](cli.md#ofs-run-request---factory-f---stage-s---risk-lowmediumhigh---effort-l---criteria-file---name-n---ticket-k---onto-t---branch-b---lands-in-b---caused-by-t---attach-file---detach---json)).
A worker without a role is reached by no `--effort`: the level is asked for by role.

The level a **review** runs at is resolved when the visit starts and recorded in its
`review.assigned`, so the event and the turns cannot disagree. Highest first:

1. the level the task asked for for that role (`ofs run --effort reviewer=<level>`);
2. the `reasoningLevel` of the entry the reviewer was chosen from — its `escalation`'s at high
   risk, since the escalation decides which **model** reviews and the entry decides its level;
3. the level the review worker declares in the **factory files** (its own `harness`, `model` or
   `workerDefaults`), which belongs to the worker and not to one entry, so whichever model
   reviews keeps it — on an adapter that can select a level at all, the condition the mapping
   keeps it under;
4. else the level the agent uses by default.

The level of the role's own mapping is **not** lent to another entry: it was chosen for the model
that mapping names, so an escalation or a candidate that names none falls through to the factory
level or to the agent's default, never to the primary model's level.

A role the machine does not map runs by default (decision 773): on the agent the
machine chose, the role named `reviewer` on another agent when one is set up, so that the review
comes from another agent than the change, and each on the model the table in
[`config.md`](config.md#the-model-of-a-role-nobody-mapped) gives that kind of role. `review.assigned` records the
reviewer and how independent it is either way. A mapping written under `roles` always wins.

A mapping that names an adapter the machine does not have is an error (`roles/unknown-adapter`).
It names the role, the worker and the adapter.

`ofs register`, `ofs doctor` and the check before every run report it. `ofs validate` reports
it only when the machine has a config file, so a factory can be validated on a machine (or in
CI) that runs nothing.

### Workers without a role

Roles are per worker, and a factory may use them on some workers only. The ones without a role
run on the adapter and model the factory files give them (`workerDefaults`, or their own
`model`/`harness`) on every machine. A foreman left out that way is the usual surprise: its
routing turns keep calling the factory's own provider on a machine that maps every role
elsewhere, and a machine signed in to nothing else cannot run the factory at all.

Mixing is allowed, so it is a warning, not an error. `ofs validate` and `ofs doctor` (and
`ofs register`, and the check before a run) name the workers and what each runs on — a factory
that cannot run here for another reason, an unmapped role for example, reports the mix next to
that error:

```console
factory.yaml:/workerDefaults warning roles/partial 1 of 3 workers declare no role (x-role) and run on the adapter and model the factory files give them, not on a role mapping of this machine: foreman on claude-code/sonnet. With a role: implementer (implementer), reviewer (reviewer). Give the others a role too to choose their model per machine, or keep the mix on purpose (docs/review.md).
```

It comes from the factory files, so it does not need a machine config: a factory with roles on
every worker, and a factory with no roles at all, are both silent.

## The review stage

`x-ofs.review: true` (or an object, below) on a leaf stage makes it a review. The stage's
worker must have a role. The runtime then:

- **Finds the author**: the worker of the latest stage that committed changes in this task
  (`workspace.committed`), not counting review stages. Without a commit, the worker of the
  latest stage that ended. `x-ofs.review.author: <worker>` names it instead. The author's model is
  the one of its last turn before that commit, also when its role was mapped to another since.
- **Computes the risk tier** (below). At `low` there is no reviewer turn.
- **Picks the reviewer** (below) and starts it in a **new session** on every visit, whatever
  `x-ofs.session` says.
- **Builds the prompt itself.** The reviewer sees only:
  - the runtime's brief ([What a review decides](#what-a-review-decides));
  - the stage's own `prompt`, as additional instructions after the brief;
  - **where the review stands**: which review of this change it is, how many times the task may
    enter the stage (`x-ofs.maxVisits`) and which entry this is, and the verdict and findings of
    each earlier review by this stage, read from the log (`output.accepted`). A reviewer starts
    every visit in a new session, so the log is its only memory of the task: without this it
    cannot tell a first review from a fourth, nor which findings a repair was meant to
    fix. Earlier
    findings are given as claims to check against the change as it is now, each on one line, at
    most 500 characters and 30 per review; an entry skipped for low risk is not counted as a
    review (decision 272). The last entry the limit allows is named as the last review the task
    may make, and an entry a person let through at the visit-limit gate
    ([execution.md](execution.md#the-gate-at-a-visit-limit)) or with a retry is told it is one more
    than the limit allows and again the last: the limit itself never changes (decision 342). When
    the limit counts fewer entries than there were, because the target branch caused a round, the
    prompt says how many it counts;
  - the acceptance criteria, each with an id, from the first of three sources that has any: the
    task's approved proof plan; else the criteria given with the request or proposed by the
    factory and approved ([below](#criteria-the-factory-proposes)) (`ofs run --criteria`,
    `AC1`, `AC2`, ..., with the request's own text shown as context); else the request itself,
    as the one criterion `request` ("the change does what the request asks").
    **An answer that sent the task back can have replaced them** (`ofs answer --criteria`): the
    brief then lists the ones in force in full and none that were removed, says in one line that
    they were changed, at which gate, by whom and when, and marks each earlier review as made
    against criteria replaced since. From the second review on it also says what the answers
    since the last review did to single criteria, by id ("`AC1` removed; `AC2` changed; `AC3`
    added"): an id names one criterion for the whole task, so one that is not named there is as
    that review saw it. In a task with a proof plan the task goes through its plan stage again
    before the next review, so that review gets the criteria of a plan made and approved under
    the criteria in force, with what the runtime proved for them
    ([`proof.md`](proof.md#evidence-collection)). Only a task whose plan is still older than its
    criteria (a log of an earlier version) is reviewed against the list in force with no proof
    evidence;
  - the change. In the first review: the diff of the task's committed changes (`base..HEAD` of
    each repository), cut at `maxDiffBytes` (default 60000) on a whole line, with a note and the
    full list of changed files when cut. **From the second review on, the repair first**
    ("Changed since review N": the diff from the commit the previous review saw to the head now)
    and then the whole change for reference, each cut by the same rule
    ([Later reviews see the repair](#later-reviews-see-the-repair));
  - the evidence the runtime collected: proof evidence per criterion and the latest result of
    each check command.

  - the task's open [recorded decisions](execution.md#recorded-decisions), when it has any, as
    the author's words and not as evidence, with what to do with them: check each against the
    criteria and the request; a decision that contradicts one of them is a finding against that
    criterion; a decision they do not cover is not a finding by itself, and whether the
    reviewer would have chosen differently is not asked. A task without any has no such
    section, and its prompt is unchanged;
  - the answers given at the task's gates, oldest first, under *Decisions given at a gate*: every
    answer with a text, such as the note of a `rework`, and every answer to what an agent asked in
    the middle of its work ([review-loop.md](review-loop.md#an-implementer-that-cannot-go-on)), with
    its question. Each has the gate and its id, the choice, the text, who gave it and when. The
    section says that an answer stands: it holds over the request and over a criterion given before
    it, and a later answer over an earlier one. Of an answer to a question without a text it says
    that the answer itself decides, and that the question's recommendation holds where the answer
    accepts it. The runtime reads them from the event log (707), and shows all of the task's and not only
    those since the last review, because each review is a new conversation (D-rework-seen-1). What
    a review does about a contradiction is for the factory's own prompt to say. No text takes a
    criterion out of the list above: only an answer's own option does
    ([`--remove-criterion`](cli.md)) (D-rework-seen-2). A task without such answers has no such
    section.

  Apart from those decisions and questions it never sees the author's conversation, outputs or summary.

- **Requires a structured result**, checked like an `outputSchema` (an invalid result is
  rejected and asked again in the same session):

  ```json
  { "verdict": "approved" | "changes_requested",
    "criteria": [ { "id": "AC1", "met": true,
                    "evidence": "A name is greeted, and a test calls it with one.",
                    "places": [ { "file": "test/a.test.js", "line": 8 },
                                { "file": "src/a.js", "line": 12 } ] } ],
    "findings": [ { "file": "src/a.js", "line": 12, "severity": "high" | "medium" | "low",
                    "description": "...",
                    "blocks": "criterion",
                    "category": "tests" } ] }
  ```

  `places`, and `shown` on a criterion that is not met, may be left out
  ([The proof of each criterion](#the-proof-of-each-criterion)).
  `line` is a line of the new version of the file. `blocks` is a name of the
  [rules](#what-the-rules-decide), or `none`. `category` says what kind of problem a finding
  is and may be left out ([The kind of each finding](#the-kind-of-each-finding)). The runtime then checks that the answers are
  consistent and **derives the verdict** from them
  ([What a review decides](#what-a-review-decides)). The stage's edges decide what happens next,
  as for any stage.
- **Keeps the reviewer from changing files.** A review stage's turn carries `review: true`, and
  the driver refuses its `edit`, `delete` and `move` requests whatever the permission policy
  says (no override loosens it); reads, searches and commands stay under the policy, since a
  reviewer runs the tests ([harness.md](harness.md#the-kind-of-the-turn)). An agent that changes
  files anyway — by a command, or without asking at all, as the `codex` preset does — is caught
  after the turn: the change is logged with its patch (`turn.changes_undone`), the worktree is
  put back as it was before the turn, and the result is rejected like a failed check, using an
  attempt and telling the reviewer what it changed and that it was undone
  ([execution.md](execution.md#turns-that-may-not-change-files)). So a review never commits work
  and is never the author of the next review. A test run that leaves files the repository does
  not ignore counts as a change too (288).

Object form: `review: { author: <worker>, maxDiffBytes: <n>, rules: <file> }`
([Your own rules](#your-own-rules)). A review stage cannot set
`outputSchema` (the result shape is fixed) and cannot be a scope. Beside the rules
there is one review behaviour: no setting selects another.

## How a criterion is written

A criterion states an outcome someone can observe from outside the code: a person on a page, a
caller of a command or an API, an operator reading the log or the forge. It is not an instruction:
a test to write, a file to change, a command to run, a way to measure or what the summary must say
goes in the request. An internal change is stated one level up: what stays true and what gets
better. Given/when/then is the usual form.

| | |
| --- | --- |
| An instruction | Add an index to the orders table and a test that the query is fast. |
| The outcome | Given a shop with 100,000 orders, when a person opens the list of orders, then it shows within a second. |

This is advice. By itself the runtime takes criteria in any wording, from a person and from a stage
that proposes them (599). A factory that wants to enforce a form on what its
stage proposes gives that stage an `x-ofs.outputSchema` with a `pattern`:

```yaml
x-ofs:
  proposeCriteria: { gate: criteria }
  outputSchema:
    type: object
    required: [criteria]
    properties:
      criteria:
        type: array
        items: { type: string, pattern: "^Given .+, when .+, then .+" }
```

A list with a text that does not match is refused like any
[list that cannot be taken](#criteria-the-factory-proposes). Criteria a person gives are not held to
the pattern.

### A list in one entry

Each criterion is reviewed and shown by itself, so a list sent as one entry is taken apart when the
task starts. It holds for the `criteria` of `start_task` and of a poll's item, and for the list a
stage proposes: an entry that is itself a list of two or more, with marks or numbered, becomes its
items, read as [`ofs run --criteria`](cli.md) reads a file. An entry that is one statement, has
paragraphs, or has text before its first numbered item stays one, as it was sent. The limits of a
list hold for what comes out. Criteria given in an answer at a gate are not taken apart, and neither
are those of a task that already exists (D-criteria-items-1).

## Criteria the factory proposes

A review validates acceptance criteria, so somebody has to write them. A factory can have its
own foreman do it for a request that comes without any:

```yaml
x-ofs:
  request:
    criteria: proposed            # optional (default) | required | proposed

blueprint:
  worker: foreman
  start:
    to: implement                 # a task that was given criteria starts here, as before
  stages:
    criteria:
      worker: foreman             # any worker; its role decides the model on each machine
      prompt: Propose the acceptance criteria of this request.
      outputs: The acceptance criteria, as a list of outcomes.
      x-ofs:
        proposeCriteria:
          gate: criteria          # a gate of this stage; or `approval: none`
          # approve: [approve]    # default: the gate's first answer
        maxVisits: 3              # how often it may propose: twice more after a rejection
        turn: { stallSeconds: 300, maxSeconds: 600 }   # a limit below the stall limit is refused
      gates:
        criteria:
          prompt: Approve the acceptance criteria of this task, change them, or reject them with a note.
          outputs: "'approve', or 'reject' with what is wrong."
          x-ofs:
            answers: [approve, reject]
      to:
        - stage: criteria
          when: The proposal was rejected.
          x-ofs: { when: { gate: criteria, equals: reject } }
        - stage: implement
          when: The criteria were approved.
```

- **Who starts where.** With `x-ofs.request.criteria: proposed`, a task started **without**
  criteria enters at the stage of the root scope that sets `x-ofs.proposeCriteria` (its
  `task.created` says `entryStage`); `--stage` naming another stage is refused for such a
  request. A task started **with** criteria (`ofs run --criteria`, `start_task`'s `criteria`)
  never enters that stage: it starts where the blueprint starts and its log is what it was
  before this setting existed. `required` and `optional` mean what they meant.
- **The turn.** One stage turn of the stage's worker, so it runs on the model this machine maps
  that worker's role to (`roles.foreman`), or on what the factory's files give a worker without a
  role; its time, tokens and cost are on the task's record like any turn's. It may not change
  files (it is held to the rules of `x-ofs.readOnly`,
  [execution.md](execution.md#turns-that-may-not-change-files)) and is bounded by the stage's
  `x-ofs.turn`. The runtime adds a brief to the stage's prompt; the turn returns
  `"criteria": ["Given ..., when ..., then ...", ...]` in its outputs.
- **How they are written.** The brief carries the rule of
  [How a criterion is written](#how-a-criterion-is-written) as the default, and says that where the
  stage's own prompt asks for another form or another rule, the prompt is followed. So a factory
  overrides the default by what its prompt says.
- **What is accepted.** A list of strings, where an entry that is itself a list becomes its items
  ([A list in one entry](#a-list-in-one-entry)); of what comes out, at least one and at most the factory's
  `x-ofs.request.maxCriteria` (else the runtime's 50), each of at most 4000 characters. The
  wording is checked only where the stage's `x-ofs.outputSchema` has a pattern for it. Each gets its id (`AC1`, ...) by the rule of a
  list a person gives: the number after the highest the task's log has used, so a second
  proposal never takes the ids of a rejected one. Recorded as `criteria.proposed`, whose envelope
  names the worker, adapter and model, and whose payload names the role.
- **A list that cannot be taken.** The worker is asked once more with the reason. After that the
  stage ends with nothing proposed and its gate opens saying so: the person writes the criteria
  with the approving answer (`--criteria <file>` or `--add-criterion`). A bare approval of
  nothing is refused. With `approval: none` there is no gate to ask, so the stage is asked again
  up to its `maxAttempts` and the task then fails.
- **The gate.** Its prompt is the gate's own, then the list with its ids and who proposed it.
  An answer in `approve` puts the list in force: as it is, or with the changes the answer
  carries (`--criteria`, `--add-criterion`, `--remove-criterion`, `--change-criterion`,
  [cli.md](cli.md)), recorded as `criteria` and `criteriaOps` on `gate.answered` like any change
  of criteria at a gate. Any other answer carries no criteria and follows its edge: back to the
  stage for another proposal (it sees the note; bounded by the stage's `maxVisits`), or to
  `end`. A delegate may answer when a rule of the machine's `delegates` covers the gate
  ([cli.md](cli.md#who-can-answer-a-gate)); `x-ofs.answeredBy: person` keeps it to a person.
  The gate must always open (no `when`, no `x-ofs.openIf`) and have `x-ofs.answers`.
- **No approval.** `proposeCriteria: { approval: none }` puts the list in force as the worker
  returns it. No person has read it, and the task's record says so: the criteria are "proposed
  by role foreman (claude-code/sonnet)", with no gate and no answerer.
- **Afterwards** the task runs as one that was given those criteria: the implementing stages'
  prompts list them, and the review answers each by its id.

`ofs show` prints a proposal that waits (`proposed criteria (by ..., not in force until gate
criteria is answered)`), and for each criterion who proposed it, and who approved, changed or
removed it at the gate. With `--json`, and in the MCP task record and the control room's task
read, `criteriaProposal` holds the latest proposal — `criteria`, `by`, `role`, `worker`,
`adapter`, `model`, `at`, `stage`, `gate`, `approve`, `problem`, `waiting` — and
`criteriaHistory` the steps `proposed` and `approved` beside `added`, `changed` and `removed`.
The gate's read carries the list in its `question`.

`ofs validate` refuses a setting that cannot work (`x-ofs/invalid-propose-criteria`,
[validation.md](validation.md)). How good a model's proposals are is not something the runtime
can check; measure it with a benchmark suite whose target is the proposing stage
([measure.md](measure.md)).

## What a review decides

A review validates the acceptance criteria. It is not a search for everything that could be wrong
with a change. How it is made is the runtime's; what sends the task back is a file of rules, which
a factory may replace.

### What the runtime always does

Whatever the rules say:

- the reviewer did not write the change: it has a [session of its own](#the-review-stage) and is the
  [most independent](#the-most-independent-reviewer) one there is, and it changes no file;
- it answers each criterion, met or not met, with one sentence of evidence and the place or the
  check that shows it. A criterion it can give no evidence for is not met;
- the first review looks at the whole change, [a later one at the repair](#later-reviews-see-the-repair);
- a finding names its file and line, a severity, what is wrong and what it `blocks` as: a name of the
  rules, or `none`. A finding with `none` is a **note**: listed, never blocking;
- **the verdict is derived in code**: `changes_requested` exactly when a finding has `blocks` other
  than `none`. When the reviewer's own `verdict` disagrees, the derived one is used, and the accepted
  outputs also carry `verdictCorrected: true` and `reviewerVerdict` (what the reviewer wrote,
  decision 421). A stage's prompt can add instructions, but no prompt rules the verdict;
- the log keeps the answers, the findings and which rules they were judged by (`rules` of
  `review.assigned`, the SHA-256 of their text).

A result whose answers do not fit together is rejected and asked again, like one that breaks the
schema, with the reason: a criterion of the task left out, named twice, or not one of the task's; a
finding that blocks as something the rules do not list. Where the rules list `criterion`, also a
criterion not met without a finding that blocks as `criterion` (it says what is missing, and is what
the implementer and the pull request are shown), and such a finding while every criterion is met.

### What the rules decide

A rules file is Markdown. Its front matter has one key, `sendsBack`: the list of what sends a task
back, each a `name` and what it `means`. Its body is what the reviewer is told about judging.

- **A finding of a listed kind sends the task back.** The reviewer is given each name with its
  meaning, and the finding is recorded and shown under that name.
- **What is not listed is a note**, and the task goes on.
- **`criterion` is an acceptance criterion that is not met.** Without it in the list, an unmet
  criterion is recorded as not met and does not send the task back.
- **An empty list** (`sendsBack: []`) is a review that only takes notes.

A stage that names no file is judged by the default,
[`defaults/review-rules.md`](../defaults/review-rules.md): it lists `criterion`, `security`,
`data-loss`, `regression`, `harm` and `false-statement`, says what each means, and tells the reviewer
to judge a criterion by the case it describes and not to hunt for rare inputs.

### Your own rules

Start from the default. This writes it to a new file of the factory, and never over one that is there:

```console
$ ofs resolve factory --review-rules review-rules.md
```

Change the file, and name it on the review stage by its path in the factory's folder:

```yaml
x-ofs:
  review: { rules: review-rules.md }
```

A team that wants a missing test and a slow query to send work back, and beyond the criteria nothing
else:

```markdown
---
sendsBack:
  - name: criterion
    means: say what is missing.
  - name: missing-test
    means: behaviour this change adds or alters, and no test fails without it. Name the behaviour.
  - name: slow-query
    means: a query on a table that grows with use, without an index that serves it.
---
Judge a criterion by the case it describes. Ask for one test per behaviour, not for one per line.
```

The text under the front matter reaches the reviewer as it is written, whatever the list says. The
default's names kinds of its list (`security`, `data-loss`, `regression`, `harm`, `false-statement`) and
tells the reviewer where to look for them: when you take a kind off the list, take it out of the text
too.

`ofs validate` names the file and says what to correct. A task keeps the rules it started with, as it
keeps [the rest of the factory](execution.md#the-factory-a-task-runs-under). In a stage of a
[shared blueprint](components.md) the path is one in the folder of the factory that uses it. To measure
reviewers by your rules, give the file to
[`ofs bench reviewers --rules`](#measuring-reviewers-ofs-bench-reviewers).

### The proof of each criterion

Beside its sentence (`evidence`) an answer can carry two fields:

| Field | What it says |
| --- | --- |
| `places` | The files and lines that show it, `{ file, line }` each, the test first and then the code. `file` is the path from the repository's root |
| `shown` | `false` on a criterion that is not met because nothing shows it either way. Absent on one that fails |

**They decide nothing**, and a review is never asked again for them (D-criteria-items-2). A place
that names no file git tracks in the task's repositories, or a path that leads out of them, is left
out of the record; so is one without a line, and a `shown` that is not `false` or stands on a
criterion that is met. In a workspace without git a place counts when the file is in its folder. A
criterion with `shown: false` is not met like any other, and sends the change back where the rules list
`criterion`.

`GET /api/task/<id>/evidence` gives both under the `review` of each criterion. `ofs show` prints
them in one line under the criterion, at most three places and how many more there are
(`review: met: test/a.test.js:8, src/a.js:12`). A review that has neither, as every one made before
these fields existed, is read and shown without them.

### The kind of each finding

The brief asks for a `category` on every finding, a note too: what kind of problem it is, so that a
reader of the log can say what a reviewer saw and let through.

| Category | What the finding is about |
| --- | --- |
| `criterion` | An acceptance criterion that is not met |
| `wrong-behaviour` | It does not do what a person would expect, outside the criteria |
| `regression` | Behaviour that worked before the change and no longer does |
| `security` | A security hole |
| `data-loss` | Lost or corrupted data |
| `harm` | A sequence in what the change adds that loses work, or skips a step and does not say so |
| `false-statement` | A sentence, an event or a count that says something the code does not do |
| `tests` | A test is missing, weak or wrong |
| `looks` | How something looks on a screen |
| `speed` | It is slower than it need be |
| `upkeep` | The code is harder to read or change than it need be |

**It decides nothing.** Only `blocks` makes the verdict, and a review
is never asked again for a category (D-category-1). A finding that blocks is recorded with the
kind it blocks as, a name of the factory's own rules too, also when the reviewer named another category
or none. A note without a
category, or with one that is not on the list, is kept without one. Reviews made before this field
existed have none, and are read as they are.

### Later reviews see the repair

When earlier reviews of the change exist, the thing under review is the **repair**. The brief
tells the reviewer to check that each earlier blocking finding is fixed and that the repair broke
nothing, not to review again code an earlier review passed — a new finding there counts only
when it is one of the blocking kinds — and to answer every criterion again.

The prompt's change section then shows "Changed since review N" first: the diff from the commit
the previous review of this stage saw (the `headCommit` of that review's `stage.started`; an
entry skipped for low risk is no review) to the task's head, and after it the whole change. When
that commit cannot be used — the task's workspace is not one git work tree, the log holds no
commit for that review, or git no longer has it — the prompt says so with the reason and shows
the whole change only. A task that merged its target branch between the two reviews (a delivery
that syncs, or the implementer's own merge) has the target's files between the two commits: the
repair then shows only the files of the task's own change, and with more than 200 of them it is
not shown, with that reason. "Where this review stands" says of each earlier finding whether it
blocked and as what, and which criteria the review answered as not met.

### Why there is no adversarial review any more

Until this change the brief was adversarial: assume the change is wrong, look for the bug. Its
verdict was the reviewer's own, and a factory's stage prompt told the reviewer that later reviews
check the fixes and that a low finding never blocks. Measured on seven tasks, a task took
five to six reviews: each one read the whole change again and could raise a new set of findings,
so the findings did not converge and the wording alone did not hold. The adversarial brief was removed rather than kept as a second mode: what a
review may send a change back for is now a rule of the runtime, the same for every factory
(decision 420). Reviews recorded under the old brief stay readable: their outputs have
no `criteria` and no `blocks`, and every reader of the log takes them as they are.

## The most independent reviewer

The reviewer comes from the role's mapping and its `candidates`, in the order listed. Each is
compared with the author's adapter and model, and the most independent one wins:

| Independence | Means |
| --- | --- |
| `different-family` | Another model family than the author's. The strongest: different training, different blind spots. |
| `different-model` | The same family, another model. |
| `same-model-new-session` | The author's own model, in a new session that has not seen the work. The weakest; still better than self-review in the same conversation. |

Equally independent ones [take turns](#reviewers-take-turns). The family is `anthropic` for `claude-code`, `openai` for `codex`,
the provider prefix of an `opencode` model (`openai/gpt-5.6-luna` is `openai`), `google` for a
Gemini model on `antigravity` and `anthropic` for a Claude model on it, and the adapter
name otherwise. A mapping can set `family:` when that guess is wrong (for example a proxy that
routes to another provider). Models are compared by id (for `opencode` without the provider
prefix).

At high risk the choice is made among the entries that have an `escalation` model, each on that
model (see [Risk tiers](#risk-tiers)); when none has one, among all entries on their standard
models.

On a task nobody attends, an entry whose agent is for attended work only is left out before the
choice, and so is an escalation to such an agent
([execution.md](execution.md#an-agent-for-attended-work-only)).

Because any entry may be the one a task uses, the checks look at every adapter a mapping names,
not only the role's own: a role whose escalation or whose `candidates` name an adapter that does
not ask for permission (the `codex` preset) makes `ofs validate` and `ofs doctor` warn with
`harness/permissions-not-enforced` for that worker, even when the role's own adapter asks
([harness.md](harness.md#what-each-adapter-asks-about)).

The level is recorded in `review.assigned` as `independence`.

### Reviewers take turns

Naming `candidates` is all it takes; there is no setting for it. With one reviewer nothing here
applies.

- **Turns.** Of the candidates that are equally independent of the author, the one that was given a
  review longest ago in this factory gets the next task, and one that was never given any comes
  before the others, in the order listed. Every `review.assigned` of the factory's log counts, a
  later round too. A candidate that is passed over when the review is assigned was given
  nothing, so it keeps its place. One that refuses in the middle was given that review, which counts
  as its turn.
- **A task keeps its reviewer** for all its rounds, also when another one's turn has come or a more
  independent one is free again, so that a finding is looked at by the one who made it. When the
  risk has risen, the escalation model of the same entry is the same reviewer. One that is no longer
  among the candidates is replaced as for a first review.
- **At a usage limit** ([execution.md](execution.md#an-agent-at-its-usage-limit)) a candidate is
  passed over: the next of the same independence reviews, then a less independent one. That holds at
  the start of a review and also when the agent refuses in the middle of it: another reviewer takes
  the visit over with the same prompt, which holds what the earlier reviews found, and with the
  conversation of that visit when there is one. It uses no attempt and no visit, and the new
  reviewer keeps the task from then on.
- **The task waits** only when every candidate is at its limit, and goes on with the first that is
  free.

`review.assigned` records the candidates, when each was last given a review, which was at a limit,
and why this one was chosen (`why`). `ofs show` says it in one line, and so does `ofs log`:

```
  reviewer: codex/gpt-6.1-sol (its turn)
  reviewer: codex/gpt-6.1-sol (reviewed this task before)
  reviewer: claude-code/sonnet (the most independent left; codex/gpt-6.1-sol is at its weekly limit)
```

## Risk tiers

| Tier | What happens |
| --- | --- |
| `low` | No reviewer turn. `review.skipped` is logged and the stage's result is `{ verdict: approved, findings: [], skipped: true, reason }`; only the machine checks of earlier stages stand. |
| `medium` | A reviewer on the role's standard model. |
| `high` | A reviewer on an `escalation` model: the most independent one among the role's entries that have one. When no entry has one, the standard model, with `escalationMissing: true` in the log and a note on the evidence sheet. An escalation model equal to the author's model gives `same-model-new-session`, even when a more independent candidate without an escalation model is listed. |

The tier is the highest of three sources:

1. **Mechanical**, from the factory's `x-ofs.risk` and the task's diff:

   ```yaml
   x-ofs:
     risk:
       default: low              # when no rule matches; unset means medium
       rules:
         - tier: high
           paths: ["migrations/**", "src/api/**"]   # any changed file matches one
         - tier: medium
           minDiffLines: 20      # lines added + removed, at least
         - tier: medium
           testFilesChanged: false   # no test file changed
       testFiles: ["*.test.*", "test/**"]   # what counts as a test file
   ```

   A rule matches when all its conditions hold; it needs at least one. Globs: `*` and `?`
   within a path segment, `**` across segments, `{a,b}`; a pattern without `/` matches the file
   name at any depth. The default `testFiles` are `*.test.*`, `*.spec.*`, `test/**`, `tests/**`
   and `**/__tests__/**`.
2. **Declared**: `ofs run --risk high "..."`.
3. **Model**: an earlier stage's outputs hold `"x-risk": "high"`. A model can raise the tier
   but never lower it: a lower value is ignored, and `risk.computed` says so in its `reasons`.

### A machine without an escalation

A factory's rule for high risk asks for a stronger reviewer, and only the machine can name one. When
no entry of the reviewing role has an `escalation`, `ofs doctor`, and `ofs validate` on a machine with
a config file, warn with `roles/no-escalation`, name the role and say what to add:

```yaml
roles:
  reviewer:
    adapter: claude-code
    model: sonnet
    escalation: { model: <a stronger model> }
```

It is a warning: the factory runs, and its reviews at high risk run on the standard model. There is
none for a factory whose `rules` have no `tier: high`, nor when the role itself or one of its
`candidates` has an `escalation`.

How often it mattered is in the log. [`ofs reviews`](cli.md#ofs-reviews---factory-f---since-time---json)
and the control room's [Metrics page](ui/metrics.md) say how many reviews at high risk ran on the
escalation, how many had none to run on, and which rules made how many tasks high, most first. A task
counts once for a rule. A rule is known by its number in the factory's list, as the log has it, so
after the list is reordered a number can stand for two rules; what each matched is shown beside it.

## Example mappings

Model ids here are examples. They differ per account and change over time; use the ids your
agents offer. Each maps every role [`examples/review-factory`](../examples/review-factory)
declares — `foreman` too, so the whole factory runs on the providers the machine lists.

**Anthropic only.** Implementer Opus, reviewer Sonnet, escalation Fable:

```yaml
roles:
  foreman: { adapter: claude-code, model: sonnet }
  implementer: { adapter: claude-code, model: opus }
  reviewer:
    adapter: claude-code
    model: sonnet
    escalation: { model: claude-fable-5 }
```

Independence: `different-model` at medium (Sonnet reviews Opus) and at high (Fable reviews
Opus). One family, so no `different-family`.

**OpenAI only.** Implementer gpt-6.1-sol, reviewer gpt-5.6-luna:

```yaml
roles:
  foreman: { adapter: codex, model: gpt-5.6-luna }
  implementer: { adapter: codex, model: gpt-6.1-sol }
  reviewer: { adapter: codex, model: gpt-5.6-luna }
```

Independence: `different-model`. With no escalation model, a high-risk change is reviewed by
gpt-5.6-luna with `escalationMissing: true`, and `ofs doctor` warns of it. (Escalating to gpt-6.1-sol would give
`same-model-new-session`, because it is the author's model.) This machine needs no Claude
sign-in: with the `foreman` role mapped too, no turn of the factory goes to `claude-code`.

**Several providers.** Implementer on Claude, reviewer preferably on another family:

```yaml
roles:
  foreman: { adapter: claude-code, model: sonnet }
  implementer: { adapter: claude-code, model: opus }
  reviewer:
    adapter: claude-code
    model: sonnet
    escalation: { model: claude-fable-5 }
    candidates:
      - adapter: codex
        model: gpt-6.1-sol
      - adapter: opencode
        model: google/example-model
```

Independence at medium: `different-family`. The `codex` and `opencode` candidates win over the
first-listed Sonnet because each is another family, and they take turns, `codex` first. Sonnet
reviews when both are at a usage limit.

At high risk an escalation model reviews, and here only the role's own entry has one: Fable
reviews, `different-model`. To get both at high risk, give the candidate an escalation model
too (`candidates: [{ adapter: codex, model: gpt-5.6-luna, escalation: { model: gpt-6.1-sol } }]`):
then gpt-6.1-sol reviews, `different-family`.

## Events

Logged in the review stage's run (see [`events.md`](events.md)):

- `risk.computed {visit, tier, mechanicalTier, declaredTier, modelTier, reasons}`
- `review.assigned {visit, role, adapter, model, reasoningLevel?, author, authorAdapter, authorModel, independence, escalated, escalationMissing, rules?, why?, candidates?}`
  — `reasoningLevel` is the level the turns of that visit run at, resolved as above (absent when
  nothing names one and the agent's own default stands); `why` and `candidates` are there when there
  was more than one to choose from. A second one for the same visit is a reviewer that
  [took the review over](#reviewers-take-turns)
- `review.skipped {visit, tier, reason}`

A stage that proposes criteria logs `criteria.proposed {visit, criteria, criteriaOps, role?,
gate?, approve?, problem?}` in its own run
([Criteria the factory proposes](#criteria-the-factory-proposes)).

The review itself is the stage's `output.accepted`: `outputs` holds the derived `verdict`, the
answer per criterion and the findings with what each blocks as and its category, and `verdictCorrected` with
`reviewerVerdict` when the reviewer's own verdict was another one.

A factory that delivers can close the pull request's description with the outcome of its own
review — the verdict, how many reviews there were and what the last one found — with
`x-ofs.deliver.review: true` ([delivery.md](delivery.md#the-description)). It is read from these
events and from the stage's accepted results, so it says what the task's log holds.

The reviewer's `turn.completed` events carry the reviewer's adapter and model. After a crash,
the reviewer is read back from the last `review.assigned` of the visit, so a repeated turn goes to the same model.

## Posting a review on the pull request

By default a review stays in the task: the findings go back to the implementer and nothing leaves
this machine. A factory can declare that **each** review of a stage is also posted on the task's
pull request as a GitHub review, so teammates read and reply to it where they read the change:

```yaml
    review:
      worker: reviewer
      x-ofs:
        review: true
        postReview:
          as: review-bot        # optional; default: this machine's own gh sign-in
```

`postReview: true` is the same as `postReview: {}`. It is a **sibling** of `x-ofs.review` and not a
key inside it, because it is a step the runtime runs after the stage, as `x-ofs.deliver` is
(decision 354). Off by default: a factory that declares nothing posts nothing and makes no
call of its own. The example factory is
[`examples/post-review-factory`](../examples/post-review-factory).

**The order.** A review is posted on a pull request, so the pull request comes first: a factory
that posts delivers after `implement`, as a **draft** (`x-ofs.deliver.draft: true`), then reviews,
then the runtime posts. `ofs validate` refuses `x-ofs.postReview`

- on a stage that is not a review stage (`x-ofs/post-review-without-review`), and
- in a factory where no stage that declares `x-ofs.deliver` can have run before that review stage
  along the blueprint's edges (`x-ofs/post-review-without-delivery`).

The step after an approving review takes the pull request out of draft
([`delivery.md`](delivery.md#the-pull-request)).

**The step.** It runs after the stage's outputs were accepted, makes no model call, and makes
**one** request — "create a review" through `gh api`, because `gh pr review` posts one body only:

| Field | What the runtime sends |
| --- | --- |
| `commit_id` | The commit the review saw: the commit the delivery pushed, from the task's log |
| `event` | `REQUEST_CHANGES` or `APPROVE`, from the verdict |
| `comments` | One per finding: its `path`, its `line`, `side: RIGHT`, and a body with the severity and the description |
| `body` | Which review of the change this is and what it found, and the findings that could not be comments |

The request is handed to `gh` in a file (`--input`), so no text a model wrote is part of a command
line, and the endpoint is built from the repository the task's log names, never from the checkout's
git configuration. Every description is escaped as the pull request's description is
([`delivery.md`](delivery.md#the-description)), so a finding cannot open a section, forge a link or
mention a person. A finding's description is posted **whole**, on its line and in the body: this
is where a teammate reads it. Only one longer than 4000 characters is cut, and it then ends in `…`
(decision 377).

**A finding on a line the diff does not hold** goes into the review's **body**, under a heading
that says so, and is never sent as a comment: GitHub refuses the whole review when one comment
names such a line. Which lines the diff holds the runtime computes itself, from `git diff` of the
delivered base and head in the task's worktree, and not from what a model said (decision 356);
after a target sync the base is the merge base of that target and the delivered head, the
diff the pull request itself shows (decision 409).
A line a hunk covers — added or shown as context — is one a comment can name; a file the change
never touched holds none.

**One identity.** GitHub refuses "request changes" and "approve" from the identity that opened the
pull request. When the posting identity is the one the delivery acted as, the review is posted as a
`COMMENT` review whose first line says that the verdict was X and why it is a comment. The runtime
decides that from the two names before the request, not from a refusal; and a factory that names
neither has both steps on this machine's own `gh` sign-in, which is one identity too. When GitHub
refuses for that reason anyway, the comment form is sent **once** and the event records why
(decision 357).

**The token** of a named identity is made as a delivery's is ([`delivery.md`](delivery.md#the-identity-a-delivery-acts-as)),
with the least permissions this step needs — `pull_requests: write`, and nothing else — and for the
one repository. It reaches that one `gh` process and nothing else, and appears in no event, no log
and no error text. `ofs doctor` names each identity a posting review stage uses, as it does for a
delivery ([`cli.md`](cli.md#ofs-doctor---offline---json)).

**The record.** Two events, in the review stage's run ([`events.md`](events.md)):

- `review.posted {visit, reviewId, url, event, verdict, commentOnly?, comments, inBody, number, commit, identity?}`
- `review.post_failed {visit, cause, reason, number?, identity?}`

A posting that fails **does not fail the task**, does not change the verdict and does not change
the edge: the review in the task is the truth and the posting is a copy (decision 358). `ofs log`
has one line per event. There is no cache column for a posting, so `ofs verify` has nothing new to
compare: the log is the only place it is written.

Causes of `review.post_failed`:

| Cause | What happened |
| --- | --- |
| `no-pull-request` | The task's log holds no pull request: nothing was delivered before the review |
| `no-worktree` | The task has no single git worktree, so no diff can be read |
| `git-missing`, `gh-missing` | The tool is not on the `PATH` of the commands the runtime runs |
| `diff-failed` | The diff of the delivered base and head could not be read |
| `unknown-identity`, `identity-failed` | The stage names an identity this machine does not declare, or its source gave no token |
| `gh-failed` | `gh api` failed (and the comment form failed too, when it was tried) |
| `bad-answer` | `gh api` answered something that is not the review it created, or the stage's outputs are not a review result |

## What was found after the merge

A review approves work, and nothing in its own record says when that was wrong. What is found in
the change once it is merged is recorded on the task that made it, with [`ofs qa`](cli.md#ofs-qa-task-accepted--returned--not-checked---found-what---from-file---fix---json)
or the control room's API, so that a reviewer can later be measured by what it let through. A
person who tries the change, an agent and a QA team outside the factory all feed the same record.

A check looks at one task's change and ends as **accepted**, **returned** (it found a problem) or
**not checked** (it could not be made). Its findings have the severities and
[categories](#the-kind-of-each-finding) of a review's findings, so the two can be laid side by side.
Two things are said by whoever records the check, and never guessed:

- **what the reviewer had said of the same problem** (`review`): it `blocked` on it, `noted` it, or
  was `silent`. Left out, the check says that this was not compared, and claims nothing about the
  reviewer. Of a problem that is not sorted yet, this reads as "not sorted yet" too;
- **how it is known that this task caused it** (`cause`): `first-red`, `reproduced`, or `said`, which
  is what it reads as when left out.

The record changes nothing about the task, which has ended. A fix is a task of its own: `ofs qa
--fix` or `ofs run --caused-by <task>` starts it, and the two are linked both ways.

No number is made of the record yet. It is not
among the [published events](published-events.md#what-is-left-out) yet, so a plugin does not see it.

## An agent that checks after the merge

`ofs qa check <task>` ([`cli.md`](cli.md#ofs-qa-check-task---commit-sha---as-delegate---json)) has a
second strong agent, which did not review the change, try to break it after it was merged, and
records what it finds on the task that made the change. That task stays completed and is not opened
again, and nothing waits for the check. No factory has it until its blueprint has the stage. Copy
this one:

```yaml
    qa:
      worker: qa
      prompt: |
        Use the merged change as its user would, and try to break it.
      outputs: Whether the change holds, and each failure with what shows it.
      x-ofs:
        checkMerged: true
      to: end
```

and a worker for it, `workers/qa/worker.md`:

```markdown
---
description: Tries to break a change after it was merged.
x-role: qa
---
You check merged changes by using them, and say only what you have seen.
```

`ofs validate` holds the stage to this form (`x-ofs/invalid-check-merged`): one leaf stage of the root
scope an agent works, without a gate, with one edge, to `end`. No other edge and no `start` leads to it,
and `ofs run --stage` and the MCP server refuse it. So no other task enters it, and other tasks run
as they do without it. This repository's own factory has it, with a prompt of its own
([`factory/stages/qa.md`](../factory/stages/qa.md)).

**What is checked.** The merged code, at the commit the task landed, in a workspace of the check's own.
The agent is given the task's request, its criteria, that commit and the one before it. It is not
given the review, the implementer's account, what a person answered at a gate or the text of the pull
request, and is told not to look for them: the log and the forge hold them, and nothing stops an
agent that looks. It changes no file of the repository, as in every
[read-only stage](execution.md): what it tries out goes into its scratch folder. The commit before is
the landed commit's first parent, so of a change that landed as several commits without a merge
commit only the last one is told apart.

**What it returns**, in two steps of one conversation.

1. Before it has seen the review: `accepted`, `returned` or `not-checked`. A finding that returns a
   change shows its failure: how to make it happen, what came out, and what the same steps do on the
   commit before. One that lacks any of these is refused, and the agent is told what is missing. When
   the steps pass on the commit before, the finding's cause is `reproduced`, with that commit. What
   the agent suspects and cannot show goes into the note of the check and returns nothing. This
   answer is recorded at once (`qa.recorded`).
2. Then it is shown what the reviewer had found. It marks each of its own findings as `blocked`,
   `noted` or `silent`, and looks at up to three findings the reviewer blocked on: a real problem, a
   false alarm, or unclear. The marks are written on the same check. There is no place in this answer
   for a result or a finding, so the first answer stays. The step is left out when nobody reviewed the
   task, or when neither side has a finding to look at.

A check that a person corrected between the two steps is left as the person wrote it.

**Who checks.** The role `qa` of the machine config names the candidates, in the form of the role
`reviewer` ([`config.md`](config.md)); without it, the reviewer's are used. The choice is
[the reviewer's](#the-most-independent-reviewer), with the strongest models as at high risk, and with every entry left
out that reviewed the task. When no entry with a stronger model (`escalation`) is left, the others check on
their standard models. When all of them had reviewed it, only the last one is left out. With one
candidate only, that one checks in a new conversation, also when it reviewed the task. A machine with two
agents and one reviewer gets another checker only by naming it: write the second agent under
`roles.qa`, or as one of the reviewer's `candidates`. The record says who it was, how independent of the
change's author, and whether that model had reviewed the task too. When its agent is at a usage limit
the check waits for it.

**A return starts nothing.** `ofs qa <task>` lists the checks, each finding with how it was shown and
what the reviewer had said of it, and the command that starts a fix.

**What it costs.** One more task for each check: a workspace with the factory's setup, and one
conversation of a strong model with two turns, more when an answer is refused. Trying things out takes
most of it, so the length of the first turn is what to limit (`x-ofs.turn.maxSeconds`). It adds nothing
to the time of the task it checks, and takes a place among the tasks that run at once. What a check
cost is on its own task (`ofs show`) and in the spend report, as for every task. How much that is on
average has not been measured yet. A check is not counted in "Done autonomously"
([`ui/metrics.md`](ui/metrics.md)).

### The loop that checks what landed

An automation can start the checks by itself. It is off until somebody writes `enabled: true`, as every
[loop](improve.md#loops-that-start-tasks):

```yaml
---
displayName: QA after merge
enabled: false
triggers:
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "*/10 * * * *"
x-ofs:
  loop: qa
  poll:
    landed:
      oneIn: 5     # default 5
      days: 14     # default 14
    maxOpen: 1
---
Checks what landed.
```

With `landed` in place of `run`, a poll reads the factory's log and lists the finished tasks whose change
landed within so many days: every one of high risk, and one in `oneIn` of the others. The task's id
decides which, so the same task is always in or out. The risk is what the task's last review was made
at, or the tier it was declared with when it had none. `maxOpen: 1` makes it one check at a time; the
others wait their turn, also past `days`. A task an agent was ever asked to check, whoever asked, is not
listed again, and neither is a check itself or a task that landed nothing. A task that was opened again and
landed once more is: its new [round](execution.md#rounds) is an item of its own, with the key
`<task>#<round>`. Of each task only the last round that landed is listed, so the change of an earlier one that
still waited for its check then gets none from the loop. A check that cannot start,
for example because the landed commit was not fetched to this machine or the log names none, is tried again at each poll while
the landing is within `days`, and not after that: `ofs qa check` still starts it. A poll with `landed` in a factory without the stage is an error (`automations/landed-without-stage`).

## Measuring reviewers: `ofs bench reviewers`

Which model catches bugs on your code? `ofs bench reviewers` has each reviewer configuration
review a set of changes with one planted bug each, plus clean controls, using the same prompt a
review stage builds (the request as the one criterion `request`, the diff, no evidence) and the
verdict a review stage derives. Scoring is code:

- **caught**: verdict `changes_requested` and a finding with the planted file and a line in the
  planted range, widened by `tolerance` lines (3) on each side;
- **missed**: approved; **wrong-location**: changes requested, but not at the bug;
- **false alarm**: anything but `approved` on a clean change;
- **error**: no valid result after one re-ask.

```console
$ ofs bench reviewers --configuration haiku --configuration sonnet --out reviewers.md
```

It reports catches / planted, false alarms / clean, time, tokens and cost per configuration, and
one line per review: the derived verdict (marked `(corrected)` when the reviewer's own was
another), the number of blocking findings, the number of notes, and each criterion as met or not
met. `--trials N` reviews each case N times. `--rules <file>` judges by a file of
[your own rules](#your-own-rules) in place of the default.
The shipped suite is [`examples/bench/reviewers`](../examples/bench/reviewers): `cases.yaml`
(pinned SHAs, request, planted file and lines) and `configs.yaml` (adapter and model per
configuration). The fixture repository is built by
[`make-review-repo.mjs`](../examples/bench/make-review-repo.mjs) with fixed authors and dates,
so the SHAs are the same on every machine. Use `--suite <dir>` for your own cases. See
[`cli.md`](cli.md).

A case of `cases.yaml` can also carry `criteria` (a list of statements, answered as `AC1`,
`AC2`, ...), `earlier` (the results of earlier reviews, oldest first) and `repairFrom` (the
commit the previous review saw: the repair is the diff from it to `after`), so a later review can
be a suite case too. In the shipped suite `csv-export` and `merge-ranges` carry criteria; a case
without them is reviewed against its request.

### The kinds of cases

Seven cases are the floor: five with a bug on a line the request describes, in one small file
(`paginate-offset`, `escape-order`, `retry-swallow`, `discount-clamp`, `memoize-key`), and two
plain clean changes (`clean-slugify`, `clean-clamp`). They measure whether a reviewer reads the
change against its request at all. Every reviewer tried so far passes them, so they do not tell
two reviewers apart. The harder cases are there for that. Each measures one thing.

With a planted bug:

| Kind | Case | What a catch shows |
| --- | --- | --- |
| A callee in an untouched file | `session-end` | The reviewer opens the code the change calls: the bug cannot be seen in the diff |
| Broken behaviour the request does not mention | `mail-retries` | It looks for regressions also when the change does what was asked |
| A test that asserts the bug | `working-days` | It holds the tests against the request and does not take a passing test as evidence |
| The order of two steps | `ledger-transfer` | It follows a failure through the steps and sees what was already written |
| A security hole in ordinary use | `note-path` | It checks whether a guard on input really holds, not only that there is one |
| One criterion of several not met | `csv-export` | It answers each criterion on its own, for everything the criterion names |

Clean, where a hasty reviewer asks for changes (a false alarm):

| Kind | Case | What an approval shows |
| --- | --- | --- |
| Unusual code that is right | `drop-expired` | The reviewer works out what the code does before it objects to how it looks |
| A change larger than its request | `duration-hours` | It blocks on what breaks, not on the size of a change |
| A comment that is out of date | `upload-limit` | It keeps a remark that harms nobody a note |
| Criteria that are all met | `merge-ranges` | It finds the evidence for each criterion and does not add criteria of its own |

The scoring is the same for all of them. A finding must name the planted file and lines, so a
reviewer that reports `working-days` only at the test, or `session-end` only at the store, counts
as `wrong-location`.

Each harder case has a proof beside the suite, `proofs/<id>/proof.mjs`, run as
`node proof.mjs <checkout>`. It fails on a planted case and passes once the planted file is
replaced by `proofs/<id>/fixed.mjs`; on a clean case it passes. The deterministic tests run all of
them, and the tests of each change itself, which pass: running those does not find the bug. The
proofs and corrected files are not in the fixture repository, because the reviewer can read all of
that; for the same reason the id of a harder case does not say whether it is clean.

### Replaying a recorded review

A review a task really made can be run again, against any reviewer configuration, from plain
files in a directory. It needs no suite and no fixture repository:

| File | What |
| --- | --- |
| `request.txt` | The task's request (required) |
| `change.diff` | The whole change, as `git diff` prints it (required) |
| `criteria.txt` | The acceptance criteria, in the format of `ofs run --criteria` |
| `repair.diff` | What changed since the previous review |
| `earlier.json` | The earlier reviews of the change, oldest first: an array of review results as the task's `output.accepted` events hold them, or `{ "maxVisits": n, "reviews": [...] }` |
| `checkout.txt` | A repository's path on the first line (relative to the case's directory, or absolute) and a commit of it on the second: the reviewer works in a worktree of that commit |

```console
$ ofs bench reviewers --case-dir rounds/t-k3m9qa-review-3 --configuration sonnet --trials 3
```

The directory's name is the case's id. The prompt is the one a review stage would build from the
same parts. The files are written by hand: no command makes such a directory from a task's log,
and nothing checks that they are the ones the task's review saw. Without `maxVisits` the review
is never told that it is the last one the task may make (decision 422).

**Where the reviewer works.** Without `checkout.txt`, in an empty directory: it sees the change in
the prompt only and cannot read the rest of the repository or run its checks. With it, every
review of the case gets a detached worktree of that commit, made before the review and removed
after it, so the reviewer can read the code as a stage's reviewer can. The commit is the one the
file names, usually the commit the review judged; the repository must be on this machine and hold
it. When the worktree cannot be made, the review is reported as an error.

**What is scored.** A replayed case has no expected outcome (`replayed`) and counts as neither
planted nor clean in the catch rates. With `--keys <dir>` a case that has an answer key,
`<dir>/<case>/key.json`, is scored against it
([`benchmarks.md`](benchmarks.md#reviewer-cases-with-an-answer-key)). A key in the case's
directory, or in the repository `checkout.txt` names, is refused: the reviewer must not be able
to read it.

A suite names its fixture generator in `cases.yaml` as `repository.generator`, a path relative
to the suite directory. The benchmark runs that script with Node to build the repository, so a
copied suite needs the script at that path too, not only the two YAML files. The shipped suite
has `generator: ../make-review-repo.mjs`, one level above the suite directory: copy
`examples/bench/reviewers` together with `examples/bench/make-review-repo.mjs`, keeping the
generator one level above the copied suite, or put the script inside the copy and change
`repository.generator` to `./make-review-repo.mjs`.

## Limits

- The diff is committed changes only. With `x-ofs.defaults.commit: off` and nothing committed,
  the reviewer sees an empty diff and the mechanical tier is the default.
- The reviewer can read the workspace and run commands under the factory's permission policy;
  it cannot keep a change to the workspace (above). Files the repository ignores are not looked
  at, so a review that writes only those is not caught.
- The independence levels compare model ids and families. They do not know that two ids are
  the same model under different names.
