# Complaints

A coding agent often meets something that slows it down and is not its task: a test that fails one
time in five, a script that takes nine minutes, a document that names a command that is gone. It works
around it, and the next agent meets it again. A **complaint** is a short note of that kind, given with
the result of the work. The runtime groups the complaints of a factory, and a person decides which
group is worth a task.

Nothing starts by itself. A complaint opens no gate, sends no notification, adds no row to the Inbox
and never decides where a task goes.

| File | What it does |
| --- | --- |
| `src/exec/complaints.ts` | What the runtime asks, how it reads the answer, the events it records |
| `src/exec/events/complaint.ts` | The payloads of the events ([`events.md`](events.md#complaints)) |
| `src/complaints/about.ts`, `groups.ts` | What a complaint is about, and the groups (pure) |
| `src/complaints/read.ts` | The read functions, for `ofs complaints` and the control room |
| `src/complaints/request.ts` | The request of the task that fixes a group |
| `src/runtime/complaints.ts` | Dismissing a group and starting its fix |
| `src/exec/complaint-fixes.ts` | Whether another fix of the same group is running, for a retry |

## What an agent is asked

At each visit, the first prompt of a stage that may change files ends with two short paragraphs: the agent may name
the worst two things that slowed it down, none is a good answer, and it is not to fix them or spend a
turn finding out more. A complaint is about the repository, its tests, scripts or documents, or the
factory, never about the request or a person. A review stage (`x-ofs.review`), a delivery stage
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
      "cost": "3 runs, 10 minutes"
    }
  ]
}
```

A complaint has all three parts, each a text that is not empty. The first two whole ones count. A
third, and one that lacks a part, is left out without a word to the agent: neither refuses the
result nor costs a turn. A part longer than 1,000 characters is cut.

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

No model groups anything. A complaint is about the first of these that it has:

1. a test file named in `what` (`test/cart.test.ts`);
2. a test named in `what`: the word `test` beside a name in quotes, or beside one word in backticks;
3. another file named in `what`;
4. a command in `what`: two or more words in backticks. The `ofs exec ... --` in front is left out, and
   numbers count as equal;
5. a file named in `how`, a test file first;
6. the first line of `what`, reduced as [`improve.md`](improve.md) reduces a reason to its class:
   lower case, with numbers, hashes, paths and quoted parts replaced.

Two complaints about the same thing are one group, whatever else they say. Upper and lower case count
as equal. The group's id (`c-` and eight characters) is made from what it is about, so it stays the
same as complaints come in.

What this misses:

- **The same problem in other words** is two groups, and so is one complaint that names the file and
  one that only describes it.
- **A file named in two ways** (`cart.test.ts` and `test/cart.test.ts`) is two groups.
- **A command without backticks**, or one that stands only in `how`, is not seen. Many complaints
  share a command such as `npm test` there.

What it wrongly puts together:

- **Two problems with one file or command** are one group. `ofs complaints <group>` shows each
  complaint, so a person can tell.
- **Two texts that differ only in a number, a path or a quoted part** are one group when they name no
  file, test or command.
- **A word that looks like a file** (`Node.js`) counts as one.

## The list

[`ofs complaints`](cli.md#ofs-complaints-group---factory-f---json) prints the groups of one factory:
the most reported first, then the one reported last. Each has what it is about, how often it was
reported and in how many tasks, what those said it cost, when it was first and last reported, and how
its fix stands. `ofs complaints <group>` prints its complaints with their tasks. Both only read, and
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

After a fix that ended, a person may ask for another. While that one has not ended, `ofs retry` of the
earlier one is refused and names it, so two fixes of a group never run at once. The list shows the fix
that was started or retried last. A fix that landed does not take the group off
the list: a person dismisses it, and a new complaint then brings it back.

Dismissing and fixing are a person's, as `ofs improve` is: see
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
- Anything that starts by itself: a schedule, a nightly run, a limit.
- Issues on a forge, a model that groups, and a link to a metric.
