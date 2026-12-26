# The queue

The queue of a factory holds the work that is planned and not started: every task with its whole
request, its acceptance criteria and its documents, in the order it is to be done. A person and their
agents write it with [`ofs queue`](cli.md#the-queue), and the control room reads it.

**The queue starts nothing yet.** The runner does not read it: lanes, slots and pauses say what is
meant to happen, and `ofs run` starts a task as before. The control room has no page that changes it.

| File | What it does |
| --- | --- |
| `src/exec/queue-record.ts` | The tables in the factory's store: the fields, the changes, who is writing |
| `src/queue/model.ts` | What a queue holds, and how it is made of fields |
| `src/queue/order.ts`, `slots.ts` | The rule of the order; the sums of the slots |
| `src/queue/edits.ts`, `lanes.ts`, `drafts.ts`, `undo.ts` | What can be done with it (pure) |
| `src/queue/facts.ts`, `read-facts.ts` | What has started and landed |
| `src/queue/history.ts` | Which changes are about a task |
| `src/queue/write.ts` | The one way it is written |
| `src/queue/view.ts` | The one way it is read, for the command and the control room |
| `src/queue/import.ts`, `export.ts`, `documents.ts` | Plans kept as files, YAML, documents |
| `src/queue/plans.ts` | The queue as the tab Plans reads it |

## A task

A task has a **key**, which is the ticket its task will carry, and a title. The rest may come later:
request, criteria, documents (`.html`, `.htm`, `.md`, `.txt`, with the limits of `ofs run --attach`), the keys it waits
for (`after`), the files it expects to change, the branch it starts from and lands on, the machine that
does it (`on`), the feature it is grouped by, and a note.

A task without a request or without a criterion **needs details**: it can be planned and moved, and is never
said to be ready to start.

| State | When |
| --- | --- |
| `draft` | It is in a draft |
| `queued` | It stands in a lane or in the Backlog |
| `started` | A task of the factory carries its key as ticket and did not fail and was not cancelled |
| `landed` | A commit of the default branch has the line `Ticket: <key>`; or all pull requests an import listed for it are on that branch; or the import said it was done |
| `dropped` | It was decided against. Nothing waits for it |

`started` and `landed` are worked out at every read. The next write records them, as a change of the runtime's. When a
task that did the work fails or is cancelled, its key is queued again. A key that has started or
ended can no longer be moved or changed. An `after` may name a key the queue does not have: it is
waited for until a commit names it.

## Lanes, the pool and the Backlog

A **lane** has a name, a place among the lanes, slots and its tasks in order. A queue without lanes is one
list, the **pool**, with every slot of the tasks. The first lane takes the pool over with what is in it;
when the last lane is deleted, a pool is left. No two lanes have one name, whatever its capitals.

The **Backlog** is always there. It is no lane, has no slots, and nothing in it can start.

**One rule holds for the order: a task never stands before one it needs, and nothing in a lane needs a
task in the Backlog.** A move takes along only what would break it:

- To an earlier place or to another lane, it brings the waiting tasks it needs.
- To a later place or to the Backlog, it takes the waiting tasks that need it.
- `add` and a commit bring what is needed from the same lane and from the Backlog. What stands in another
  lane stays there and is waited for.
- When a queued task comes to need one in the Backlog (`set --after`), it goes to the Backlog too.

A change that would make tasks wait for each other in a circle is refused.

Deleting a lane puts its waiting tasks in the Backlog in their order, with what needs them. What has
started or ended is shown in the lane beside it.

## Pauses and slots

The queue, a lane and a task are paused each by itself. A task can start only when none of the three
is; resuming one leaves the others as they are.

The factory has a number of slots, 2 until it is set. Some can be kept for benchmarks, automations and
repairs, none until they are set. The rest is for tasks, never less than one, and the lanes share all
of it: setting one lane's number, or the factory's, divides what is left among the others in the ratio
they have. A new lane takes one slot from the lane with the most, or has none when that lane has only one. These
numbers are the queue's own; they do not change [`limits.parallelRuns`](config.md).

## Drafts

A **draft** is a plan that is still being written. There may be several, each with its own tasks and
order. It is in no lane, and nothing in it can start.

**While an agent writes** a draft it is marked as being edited. The mark ends two minutes after the last write
of that agent's session, or when the agent says `ofs queue draft done`. The task the session wrote last
cannot be removed by anybody else meanwhile, and the draft cannot be discarded. A discard says which
tasks elsewhere waited for one of its tasks: they no longer do.

**What is new.** What an agent added, changed or removed since the draft was last marked as seen is told
apart, with what each field said before. `restore` brings a removed task or an old text back, and `draft
seen` marks everything as seen. What a person writes is no news. A removed task stays in the draft, marked,
until the commit.

**A commit** puts the tasks at the end of a lane or at its front, in their order, and closes the draft. Tasks
that were removed are deleted then. A commit is not stopped by an agent that is still writing, by changes
nobody saw or by tasks that need details: it says so. A write to a closed draft is refused with the keys its tasks are queued under.
Undoing the commit opens the draft again, as long as none of its tasks has started.

## Changes

Every write is one change with a number. It keeps who made it (a person by name, or an agent), when, and each
field with its value before and after. Changes are never rewritten or removed. The number of the last one
is the **version** of the queue. `ofs queue history <key>` lists the changes of what a task says and of its place,
also those that put another task on the other side of it.

A write may name the version it rests on (`--from`), and an agent's must. When something was changed
since, it is refused with the list of those changes, whatever they touched. Three kinds of change refuse
nobody: a draft marked as seen, an agent that is done, and what the runtime found started or landed.

`undo` takes back a commit, a move, a removed or dropped task, a deleted lane or a discarded draft. A move only
as long as the order was not changed again. The others also when something else was changed since: the tasks
return to the lane, Backlog or draft they came from, unless they were moved elsewhere, and the order of those
that stayed in one lane is left as it now is. It is refused when a field it would give back
was changed since.

The tables are in the factory's `state.db`, beside the log of its tasks. They are not events: no task
exists yet that an event could belong to. The texts of documents are blobs of the store.

## Reading it

`ofs queue list --json` and `GET /api/factory/<id>/queue` give the same (`QueueView` in `src/queue/view.ts`),
the route with the time and the factory beside it. It has the version, the slots, the lanes or the pool, the
Backlog, the open drafts, and every task with where it stands, what it waits for and whether that has landed,
and whether it can start. The text of a document is not in it; `ofs queue show <key> --document <name>`
prints one. The live stream announces a change as `plans`.

**The tab Plans** reads the queue once a task is queued or a lane has a name, and [the branch
`plans`](ui.md#the-plan-kept-as-files) until then. A queue that has only drafts does not count, and drafts
are not in the tab. A committed draft is a plan there, by its name; tasks that came with none are in the plan "Queue".

## Bringing in plans kept as files

`ofs queue import --from-branch` reads `plans/*.yaml` and `next.yaml` of the branch `plans`, from the
checkout's copy as last fetched. Every task comes with its state. The lanes of `next.yaml` become lanes; a task in none of
them goes to the Backlog, unless a task in a lane needs it. A group's title becomes the feature of its tasks.
When one file cannot be read, nothing is imported.

`--requests <folder>` gives the task `X-<name>` the request in `<name>.md`, the criteria in
`<name>.criteria.md` and the documents in `<name>.attach/`. What cannot be used, and a name no task has, is
said and passed over.

It can be run again at any time. It adds the tasks, lanes and plans that no import brought before, and
fills a request, criteria or documents only where a task has none. It changes nothing else: a later
change in a file does not reach a task that is there, and what a person dropped, moved or renamed stays so. A task it adds
that needs one already in the Backlog goes to the Backlog too.

**What the tab Plans read as "proposed".** The tab and the files have no state of that name. The nearest
is a plan with `paused`: it is imported with each of its unfinished tasks paused. The tab shows the
plan as paused with its reason until one of them is resumed. Something that is only proposed belongs in
a draft from now on.
