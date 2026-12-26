# Complaints

A coding agent often meets something that slows it down and is not its task: a test that fails one
time in five, a script that takes nine minutes, a document that names a command that is gone. It works
around it, and the next agent meets it again. A **complaint** is a short note of that kind, given with
the result of the work. The runtime groups the complaints of a factory, a small model joins those
that say one thing in other words and says which slow the work most, and a person decides which
group is worth a task.

No task starts by itself. A complaint opens no gate, sends no notification, adds no row to the Inbox
and never decides where a task goes.

| File | What it does |
| --- | --- |
| `src/exec/complaints.ts` | What the runtime asks, how it reads the answer, the events it records |
| `src/exec/events/complaint.ts` | The payloads of the events ([`events.md`](events.md#complaints)) |
| `src/exec/complaint-kinds.json`, `complaint-kinds.ts` | The list of kinds |
| `src/complaints/about.ts`, `groups.ts` | What a complaint is about, and the groups (pure) |
| `src/complaints/sort.ts`, `sort-prompt.ts` | When the complaints are sorted, what the model is told and how its answer is read (pure) |
| `src/runtime/sort-complaints.ts` | Asking the model, beside the tasks of `ofs start` |
| `src/complaints/read.ts` | The read functions, for `ofs complaints` and the control room |
| `src/complaints/request.ts` | The request of the task that fixes a group |
| `src/runtime/complaints.ts` | Dismissing a group, taking a complaint out of one and starting a fix |
| `src/exec/complaint-fixes.ts` | Whether another fix of the same group is running, for a retry and a reopening |

## What an agent is asked

At each visit, the first prompt of a stage that may change files ends with a few short lines: the agent may name
the worst two things that slowed it down, none is a good answer, and it is not to fix them or spend a
turn finding out more. A complaint is about the repository, its tests, scripts or documents, or the
factory, never about the request or a person. The last line gives the ids of [the kinds](#kinds). A review stage (`x-ofs.review`), a delivery stage
(`x-ofs.deliver`) and a stage with `x-ofs.readOnly` are not asked.

The answer stands beside the `outputs` of a `done` result:

```json
{
  "status": "done",
  "outputs": { "summary": "..." },
  "complaints": [
    {
      "what": "test/cart.test.ts fails one time in 5",
      "how": "npx vitest run test/cart.test.ts, 5 times",
      "cost": "3 runs, 10 minutes",
      "kind": "slow-or-flaky-test"
    }
  ]
}
```

A complaint has a `what`, a `how` and a `cost`, each a text that is not empty. The `kind` may be missing. The first two whole ones count. A
third, and one that lacks a part, is left out without a word to the agent: neither refuses the
result nor costs a turn. A part longer than 1,000 characters is cut.

## Kinds

| Id | A person reads | What belongs to it |
| --- | --- | --- |
| `command-refused` | Refused command | a command that does no harm was refused by a rule or a permission |
| `slow-or-flaky-test` | Slow or unreliable test | a test or a check that takes long, or fails without a cause in the change |
| `broken-tool` | Missing or broken tool | a tool or a script that is not there, does not run or does the wrong thing |
| `unclear-instructions` | Unclear instructions | an instruction or a document that is unclear, wrong, out of date or missing |
| `setup` | Setup or old build | packages, an environment or a build that is missing, stale or slow to prepare |
| `unhelpful-error` | Unhelpful error message | an error message that does not say what is wrong or what to do |
| `other` | Something else | whatever none of the others holds |

The list is the data file `src/exec/complaint-kinds.json`. A complaint without a kind, or with one that is
not in the list, is kept as "something else": it refuses no result and costs no turn. So are the
complaints from before there were kinds.

## The record

Each complaint is one event, `complaint.reported`, in the log of its task. It is written when the
result is accepted: its outputs fit the stage, and a proof plan or proposed criteria among them are
valid. The complaints of a result that is refused are not recorded.

The stage's checks run after that, so a task that fails its checks keeps its complaints. An agent
whose check failed gives its whole result again: a complaint with a `what` the task has already said
is not recorded a second time, and one visit of a stage never records more than two.

The path of the task's own folder is taken out of `what` and `how`, so a file is named as the
repository names it. Any other text is kept as the agent wrote it.

## Groups

A new complaint is put in a group by a rule at once, without a model. It is about the first of these
that it has:

1. a test file named in `what` (`test/cart.test.ts`);
2. a test named in `what`: the word `test` beside a name in quotes, or beside one word in backticks;
3. another file named in `what`;
4. a command in `what`: two or more words in backticks. The `ofs exec ... --` in front is left out, and
   numbers count as equal;
5. a file named in `how`, a test file first;
6. the first line of `what`, reduced as [`improve.md`](improve.md) reduces a reason to its class:
   lower case, with numbers, hashes, paths and quoted parts replaced.

Two complaints about the same thing are one group, unless their agents gave them two different kinds.
Upper and lower case count as equal. A complaint without a kind goes with any, and a group's kind is
the one its agents gave; each complaint keeps its own. The group's id is `c-` and eight characters,
and stays the same as complaints come in.

What the rule misses, and the sorting below mends:

- **The same problem in other words** is two groups, and so is one complaint that names the file and
  one that only describes it.
- **A file named in two ways** (`cart.test.ts` and `test/cart.test.ts`) is two groups.
- **A command without backticks**, or one that stands only in `how`, is not seen. Many complaints
  share a command such as `npm test` there.

What the rule wrongly puts together:

- **Two problems with one file or command** are one group. `ofs complaints <group>` shows each
  complaint, so a person can tell.
- **Two texts that differ only in a number, a path or a quoted part** are one group when they name no
  file, test or command.
- **A word that looks like a file** (`Node.js`) counts as one.

## Sorting

A small model then gets the new complaints and the groups there are. For each complaint it says which
group it belongs to, or that it is a new problem, with a short title. For each problem it also says how
much it slows the work (`high`, `medium` or `low`) and why, in one line. That is all its answer can
hold: it cannot delete, change, dismiss or start anything, and every complaint keeps its own words.

- **When.** In `ofs start`, beside the tasks: once new complaints wait, at most once an hour for a factory, and never
  while nothing new came in. No task waits for it and it holds no run slot; `ofs start --drain` waits for one that runs.
- **With what.** The model that writes [task titles](cli.md#a-title-written-by-a-model), in one turn
  without tools of at most three minutes. Only an agent that may do work nobody attends is asked. A second model is asked only when the
  account does not have the first or its agent refuses it. One turn is given at most 100 complaints, the oldest first, and the 200
  groups with the newest complaints; what is over waits for the next hour.
- **Kinds stay apart.** Complaints with two different kinds are never one group: when the model puts
  them together, they become a group for each kind.
- **What a complaint says is data.** The model is told so, and the shape of its answer is the guard: an
  answer that names a group or a complaint it was not given, gives one twice, or has another form is
  dropped as a whole. A complaint the answer leaves out stays where the rule put it. The worst a
  complaint can bring about is a wrong group, title or weight, and one that is put in a dismissed group brings that back
  to the list, so nothing can be hidden that way.
- **What a person decided stays.** The complaints that were in a group when it was dismissed or its fix was started are not
  moved any more, and the group keeps its id. New ones may join it. A new one brings a
  dismissed group back to the list. The next sorting may still move it to another group, and the dismissed
  one is then off the list again.
- **When it goes wrong.** The list stays as it was, with the kinds and the counts, and says why the model
  gave no answer that could be used. When none could be asked at all, the log of `ofs start` says so. The same complaints are asked about again with the next new one. While the agent is at its usage limit it is
  not asked. When the runner is stopped in the middle, the sorting is made again an hour after it began.

Each sorting is recorded in the log of the task whose complaint was the newest: `complaint.sort_started`,
then `complaint.sorted` or `complaint.sort_failed`, with the prompt, the answer and the cost
([`events.md`](events.md#complaints)). It counts in no task's cost or time and not in the spending of the
Metrics page: the list shows what all sortings cost, and of how many no cost is known, such as one whose turn broke off.

## Taking a complaint out

`ofs complaints take-out <complaint>` puts one complaint into a group of its own, where no later
sorting moves it. `ofs complaints <group>` shows the id of each. A person runs it; the event is
`complaint.taken_out`. A complaint that is alone in its group stays, and the command says so.

## The list

[`ofs complaints`](cli.md#ofs-complaints-group---factory-f---json) prints the groups of one factory:
those that slow the work most first, then those the most tasks met, then the one reported last. Groups no
model has weighed yet come after the others. Each has its title, its kind, how much it slows the work and
why, how often it was reported and in how many tasks (counted, never asked of the model), what those said
it cost, when it was first and last reported, and how its fix stands. The list ends with when it was
sorted last, by which model, what waits and what all sortings cost. `ofs complaints <group>` prints its complaints with their tasks. Both only read, and
anyone may run them.

The control room's server answers `GET /api/complaints?factory=<id>` with the same object as
`ofs complaints --json`. No page draws the groups yet.

## Dismissing a group

`ofs complaints dismiss <group> [--reason "..."]` takes a group off the list until a new complaint
of it comes in. Then it is back with all its complaints, and says when it was dismissed, by whom and
why. The dismissal is an event, `complaint.dismissed`, in the log of the task whose complaint was the
group's newest. Dismissing a group that is away already writes nothing and says so.

## Fixing a group

`ofs complaints fix <group>` starts one task, at the factory's first stage, as `ofs run --detach`
does. It waits in the queue until a runner is on. Its request says what was reported, how to see it
again, what it cost and by which tasks. It quotes the newest 20 complaints as evidence and not as
instructions, because they are the words of an agent. The task has one acceptance criterion, that what
the reports say does not happen any more, so a factory with `x-ofs.request.criteria: required` takes
it.

The event `complaint.fix_started` in the new task's log links it to the group. It is written with the
task, in one transaction that looks for a running fix first: a command stopped halfway leaves both or
neither, and two people who ask at once start one task.

| The list says | When |
| --- | --- |
| a fix is running | the task has not ended; asking again starts no second one and says so |
| a fix landed | the task's log says its change is on its target: a landing, a recorded merge, or `ofs resolve` with a commit |
| a fix is completed | the task completed and its log does not say that the change landed |
| the last fix failed, or was cancelled | the task ended that way |

After a fix that ended, a person may ask for another. While that one has not ended, `ofs retry` or
`ofs reopen` of the earlier one is refused and names it, so two fixes of a group never run at once. The list shows the fix
that was started, retried or opened again last. A fix that landed does not take the group off
the list: a person dismisses it, and a new complaint then brings it back.

Dismissing, taking out and fixing are a person's, as `ofs improve` is: see
[Who can answer a gate](cli.md#who-can-answer-a-gate). There is no delegate for them.

## Turning it off

Agents are asked unless `factory.yaml` says otherwise:

```yaml
x-ofs:
  complaints: false
```

A person can also switch it in the control room, on the row **Agents' complaints** among the loops of the
[Self-improvement page](ui/improvement.md#the-loops), which writes that line.

Then no prompt has a line about complaints, and a complaint an agent gives anyway is not recorded.
Those recorded before stay on the list. `ofs register` says whether the agents of the factory are
asked and how to change it, and `ofs complaints` says when they are not.

## Not built

- A page of the control room that shows the groups.
- A fix that starts by itself: a schedule, a nightly run, a limit.
- Issues on a forge, and a link to a metric.
