# The queue

The queue of a factory holds the work that is planned: every task with its whole
request, its acceptance criteria and its documents, in the order it is to be done. A person and their
agents write it with [`ofs queue`](cli.md#the-queue). In the control room [the queue can be put in another
order and paused](ui/tasks.md#the-queue), and a draft tidied and committed [there](ui/tasks.md#the-drafts).

**The runner starts what is in it.** While `ofs start` runs, each slot that frees goes to
[the next ready task](#which-task-starts) of the lane whose turn it is. `ofs run` starts a task by hand as
before. The control room [shows the slots and changes them](ui/tasks.md#the-queue).

| File | What it does |
| --- | --- |
| `src/exec/queue-record.ts` | The tables in the factory's store: the fields, the changes, who is writing |
| `src/queue/model.ts` | What a queue holds, and how it is made of fields |
| `src/queue/order.ts`, `slots.ts` | The rule of the order; the sums of the slots |
| `src/queue/edits.ts`, `pause.ts`, `lanes.ts`, `drafts.ts`, `undo.ts` | What can be done with it (pure) |
| `src/queue/facts.ts`, `read-facts.ts` | What has started, ended and landed |
| `src/queue/rests.ts`, `moved.ts` | What the details of a task rest on, and what changed of it: [Check again](#check-again) |
| `src/queue/stop.ts`, `src/runtime/queue-limit.ts` | When starting does not help: failures in a row; an agent at its limit |
| `src/queue/choose.ts`, `load.ts` | Who gets the next free slot (pure); what runs and what is ready |
| `src/runtime/queue-desk.ts`, `give-slots.ts` | The runner's side: whose turn it is, and the start |
| `src/runtime/factory-slots.ts` | How many tasks a factory may run at once |
| `src/queue/history.ts` | Which changes are about a task |
| `src/queue/write.ts` | The one way it is written |
| `src/queue/view.ts`, `lane-views.ts` | The one way it is read, for the command and the control room |
| `src/queue/preview.ts` | What a move, a commit or the end of a lane would do, asked before it is done |
| `src/queue/import.ts`, `export.ts`, `documents.ts` | Plans kept as files, YAML, documents |
| `src/queue/plans.ts` | The queue as the tab Plans reads it |

## A task

A task has a **key**, which is the ticket its task will carry, and a title. The rest may come later:
request, criteria, documents (`.html`, `.htm`, `.md`, `.txt`, with the limits of `ofs run --attach`), the keys it waits
for (`after`), the files it expects to change, the branch it starts from and lands on, the machine that
does it (`on`), the feature it is grouped by, and a note. The machine is named by its host name, whatever
its capitals and without what follows the first dot. A task for another machine does not start on this one.

A task without a request or without a criterion **needs details**: it can be planned and moved, and does
not start.

| State | When |
| --- | --- |
| `draft` | It is in a draft |
| `queued` | It stands in a lane or in the Backlog |
| `started` | A task of the factory carries its key as ticket, whether the runner or a person started it, and did not fail and was not cancelled. One that failed and was [resolved](cli.md#resolved-by-the-runtime) counts too |
| `failed`, `cancelled` | That task did. It does not start again by itself: a person retries the task (`ofs retry`), or puts the key back in the queue (`ofs queue put-back <key>`), and then a new task is started for it. [To change it first, pause it](#changing-a-task-that-failed) |
| `landed` | A commit of the default branch has the line `Ticket: <key>`; or all pull requests an import listed for it are on that branch; or the import said it was done. A queued task that nothing of this factory did [stays queued](#check-again) instead when it has its details and would start here |
| `dropped` | It was decided against. Nothing waits for it |

All but `draft`, `queued` and `dropped` are worked out at every read. The runner and the next write record them, as a change of the
runtime's. What failed or was cancelled before its key was queued, or put back, says nothing of it. A key that
has started or landed can no longer be moved or changed. An `after` may name a key the queue does not have: it is
waited for until a commit names it.

### Changing a task that failed

A task that is put back starts at its next turn, which can be at once. So one that failed or was cancelled and
is to say something else is paused first:

1. `ofs queue pause <key>`. Its state stays `failed` or `cancelled`.
2. `ofs queue set <key> …`, and `attach` or `detach`. Without the pause these are refused, with this way in the refusal.
3. `ofs queue resume <key>` puts it back, and a new task starts with the changed text.

To move or drop it, put it back while it is paused: it then waits in the queue until it is resumed. An agent may
pause and change it. That it starts again is for a person to say, by `resume` as by `put-back`.

### Check again

What the details of a task were written on can change while it waits. The queue says so by itself: a queued task
with details is marked **check again**, each reason in a line, when since its details were saved

- a task it comes after landed, was dropped, or had its request, criteria or documents changed;
- a file or folder that its request names was changed on the branch it lands on;
- a commit on that branch has the line `Ticket: <key>` with its own key.

**The mark holds nothing up.** The task starts in its turn, and its request then ends with a section "Changed since this
was written": the commit it was written at, the same lines, and to read them before designing. The queue keeps the
request as it was written.

**One case does not start:** its own ticket is on the branch already, so the work may be done. It stays queued
and says so as the reason why it has not started, and the lane goes on with the next task. Drop it, or say that it is to be done all the same.

**Saving the details again clears the mark**, also with the same text, and so does `ofs queue set <key> --looked-at`,
which says that they were read again and still hold; in the control room it is **Looked at**. An agent may do either. What
changes later counts from then, and so does a later commit that names the ticket. The first saving of the details does not go past a
commit that names the ticket already: nobody has been told of it yet.

**How it is known.** At each saving the task keeps in `rests` the commit its branch was at, by the checkout's copy
of the remote's branch. Nothing is fetched for the mark: it knows of a landing once that copy has it. A path is a word of the request with a slash or a file
ending that was in the repository at that commit; paths in the criteria and the documents do not count. A merge counts as one commit with all it brought. When git cannot
say what changed since, because the commit is gone, that is the reason given. A saving while
the checkout has no copy of the branch keeps the commit the task had. A task without one, as each that was saved before this was kept, is marked only for the tasks it comes after and for its ticket.

The mark is worked out when the queue is read and is not stored. The runner and the control room keep what git said until the branch has another
commit or a request another text, so a page that is read starts no git. With 50 queued tasks that name six files each, a landing costs
two git reads and about 60 ms (measured on 2026-12-26 in this repository, on a Mac), whatever the number of tasks. Each other branch
that queued tasks land on costs a few more, and so does a task written at a commit that only a merge brought.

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

A whole feature that is moved up or down passes the whole feature beside it in one step, also when it has one task.
What was removed from a feature of a draft goes with it.

A change that would make tasks wait for each other in a circle is refused.

Deleting a lane puts its waiting tasks in the Backlog in their order, with what needs them. What has
started or ended is shown in the lane beside it.

## Pauses and slots

The queue, a lane and a task are paused each by itself. A task can start only when none of the three
is; resuming one leaves the others as they are. A pause starts nothing new and stops nothing that runs, and a
paused lane lends its slots. A pause is in the store, so it holds after a restart and a takeover. It is about
queued tasks: one that has started goes on, and `ofs run` starts one all the same.

**The factory's number.** A factory has a number of slots: the most of its work that runs at once. Until a
person sets it (`ofs queue slots total`) it is what the machine's config gives the factory,
[`limits.parallelRuns` or its part of `limits.factories`](config.md#what-the-limits-mean-now).

**All factories together never run more than `limits.parallelRuns`.** A factory with its own number shares with no
other, and the factories without one share what the own numbers leave: of 3, when one factory gets 1, the others have 2
together. The change says how many are left, and for whom.

- When none is left, nothing of the factories that share starts, until a number is lowered or `limits.parallelRuns` is
  raised. The change says so, `ofs start` warns of it, and `ofs queue list` gives it as the reason.
- A number that is more than the other factories' own numbers leave is refused: raise `limits.parallelRuns` first. Only one
  that is too high already may be lowered to any number.
- When `limits.parallelRuns` is lowered below the own numbers, it holds all the same: whichever factory asks first gets the slot that
  frees, and `ofs start` warns. Tasks that ran before a change are counted too.

Some slots can be kept for benchmarks, automations and
repairs, none until they are set. Setting one of these makes the factory's number its own, as it is then, with what that
means for the other factories. The rest is for tasks, never less than one, and the lanes share all
of it: setting one lane's number, or the factory's, divides what is left among the others in the ratio
they have. When the factory's number is lowered, by a person or in the config, and raised back, each lane has the slots
it had: the ratio is of the slots the lanes had when a lane was last given a number, added or deleted. A new lane takes one slot from the lane with the most, or has none when that lane has only one. A
lane with no slots runs only in slots that are lent to it. With `ofs queue lane slots <lane> <number> --with <lane>`
the difference comes from or goes to that one lane, and the others keep what they have.

**Who sets it.** Only a person sets the factory's number: `ofs queue slots total` by an agent is refused. So is
setting the slots kept for other work while the factory has no number of its own, because that would give it one. After that
they are open to agents, and those of the lanes always are.

With a higher number, ready tasks start at the runner's next look. With a lower one nothing is stopped, and nothing starts
until fewer run than it says. A task that waits for a person's answer, for a time or for a usage limit holds no slot.

## Which task starts

A queued task is **ready** when it stands in a lane, has its details, is not paused, is not marked as
done by a person, is for this machine, its [own ticket is not on its branch already](#check-again), and everything it waits for has landed. Nothing in a draft or in the Backlog is.

A free slot goes to the first of these that has something ready:

1. A repair, which is a task of an automation with [`x-ofs.poll.urgent`](execution.md#poll-triggers), and the
   next step of a task whose gate was answered or whose command asked to be run again
   ([Work that was accepted](work-pool.md#work-that-was-accepted)). Among them the one that began to wait first.
2. Benchmarks, and then tasks of other automations, that run fewer than the slots kept for them.
3. The lanes, by the rule below.
4. Tasks of automations, and then trials of benchmarks, that have no slot of their own left.

Among the lanes:

- A lane is **owed** a slot while it runs fewer tasks than it has slots and has one ready. The lane that was
  owed one the longest is first. Of those owed since the same time it is the one that uses the smallest part of its
  slots, and then the one that stands first.
- When no lane is owed one, the slot is **lent** to the ready lane that uses the smallest part of its slots. A slot kept for
  benchmarks or automations that they do not use is lent as well.
- **A slot kept for repairs is never lent.** It stays free, so that a repair starts at once. With none
  kept, a repair takes the next slot that frees.
- In a lane, a task that has started and waits for a slot goes before the queued ones. Of those the first that is
  ready starts, so one that waits holds back none behind it.

**A task that was started outside the queue** (`ofs run`, an agent's `start_task`) and carries no key of it
counts in the lane "Unplanned", which has no slots: it gets what is lent. A person who adds a lane of
that name gives it slots. This order holds once a slot is kept for other work or a task of a lane is queued or has
started and not landed. Until then tasks get their slots in the order they were created, as in a factory without a queue.

**A start** is what `ofs run` would do: the request, the criteria one by one, the documents and the
branch as the queue has them, the title as the name, and the key as the ticket. A task that is to be checked again
gets [what changed](#check-again) at the end of its request. It is done in the one
transaction that creates the task, and only if the queue still has the task as it was read. So two runners never both
start it, also during [a takeover](execution.md#a-runner-that-takes-over), and a runner that is stopped halfway
has started it or has not. The task's log has [`queue.started`](events.md#the-queue): the lane, why it was its turn, and how many slots
were in use. `ofs show` prints it.

**When it cannot be started**, such as when the factory's files have an error, the runner says so, leaves
it alone for a minute, and goes on with the others; `ofs queue list` has the reason. While git cannot
say what has landed, nothing of the queue starts.

**A runner that starts none.** A runner that was asked to stop, and one of a build from before the queue, start
nothing of it. `ofs queue list` says which of the two it is, and `ofs run` waits behind no queued task then.

**What a task waits for** has landed when the checkout's copy of the default branch has it. While a queued task waits,
the runner fetches that branch every `resolve.fetchMinutes`
([`config.md`](config.md)), and once at the moment the task it waits for ends. With `0` it fetches nothing, and
somebody has to.

## When starting does not help

The queue is meant to run while nobody looks, so it does not start one task after the other into the same wall.

**An agent at its usage limit.** While a task of the factory waits at
[an agent's usage limit](execution.md#an-agent-at-its-usage-limit), no queued task starts that would use the same agent:
the agent of any stage of the blueprint, by the machine's roles as they are now, and for a review only when every reviewer
is at a limit. Each says so in `ofs queue list`, with the time the limit ends where the agent gave one. When no task waits at
the limit, one is started, which then does. When the limit is over the waiting task goes first, and
as soon as the agent answers it the others start. Tasks that ran already when the limit was met wait as well, so with
several slots several may.

**Two in a row that fail soon.** When the last **2** tasks the queue started failed within **10 minutes** of their start,
the queue pauses itself. `ofs queue list` says that it stopped by itself, which tasks they were and why they failed, and
the runner prints it. It stays so, also for another runner, until a person or an agent runs `ofs queue resume`; what was started before
that no longer counts. What runs goes on.

- A task whose run stops with an error, and is tried again and again, counts as failed until it takes a step or a turn of
  its agent ends. So does one that [no agent may do](#nobody-attends-a-queued-task).
- While it is being tried again it does not count, since that may get past the error. If it meets an error again, it does.
- "In a row" is by the order of the starts. One that completed, came to a gate, or worked for longer than 10 minutes ends the row. One
  that was cancelled or has run for less says nothing and is passed over.
- Tasks that were started by hand do not count.

## Nobody attends a queued task

A task the queue starts counts as one [nobody attends](execution.md#an-agent-for-attended-work-only), like the task of a
schedule: the runtime starts it, at any hour, whoever wrote it into the queue. From that follows:

- **An agent that may only run attended** (Antigravity on a person's sign-in) does none of its work. The next of the
  role's `candidates` that may does it, and the task's log says who was passed over. When none is named, the task is held until
  the config names one.
- **Gates** open and wait as in any other task, and hold no slot. Once a person answers one, the task is attended from
  then on, and such an agent may do what is left of it. A delegate's answer does not count. A gate's judge on such an agent is not
  asked, and the gate goes to a person.

Work that is to be done by such an agent is started by hand, with `ofs run`.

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
Undoing the commit opens the draft again, as long as none of its tasks has started or ended. While a runner
is on, the first of them that is ready may start at once. `--dry-run` says where the tasks would sit and
what would come along, and changes nothing.

**No page writes a task.** The control room has no field for a task or its text, and its server takes none:
agents write them, with the commands above.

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
exists yet that an event could belong to. The start is one, of the task it made. The texts of documents are blobs of the store.

## Reading it

`ofs queue list --json` and `GET /api/factory/<id>/queue` give the same (`QueueView` in `src/queue/view.ts`),
the route with the time and the factory beside it. It has the version, why the queue `stopped` by itself, the slots, the lanes or the pool, the
Backlog, the open drafts, and every task with where it stands, what it waits for and whether that has landed,
whether it can start, in `ticketLanded` that it does not start because its own ticket is on its branch already, and in `checkAgain`, absent when there is nothing, why its details are to be [checked again](#check-again). Each lane has the tasks that run, how many of them are in lent slots, and the
task that is next with why it has not started. `nextFree` is the lane, or the other work, that gets the next slot
that frees. `unplanned` is there while tasks outside the queue run or wait and no lane has that name. The text of a document is not in it; `ofs queue show <key> --document <name>`
prints one, and `GET …/queue/task/<key>/document/<name>` serves one as the documents of a task are served.
`GET …/queue/commit?draft=<id>&lane=<name>&front=1` answers as `ofs queue draft commit --dry-run` does, and
`GET …/queue/steps?key=<key>` says where these tasks can be moved to: the steps top, up, down and end that would
change something, each other lane, and the Backlog, or out of it the lanes, each with what would come along.
`GET …/queue/move?key=<key>` says it of one place: `before=<key>`, `lane=<name>` with `front=1` for its front, or
`backlog=1`; `same` is true when nothing would change. `GET …/queue/delete-lane?lane=<name>` says which tasks
would go to the Backlog, and in `beside` which lane would show what has begun, `null` for the last one. The live stream announces a change as `plans`.

`GET /api/slots` lists the factories of the machine: for each its slots, whether that number is its own, how many
of them are kept for other work, how many are in use, and the version of its queue. A factory whose queue cannot be read is
named in `unreadable` instead, which is absent when there is none. `total` is how many may be in use at once: `limits.parallelRuns`,
or less when every factory has its own number and those are less together.

**The tab Plans** reads the queue once a task is queued or a lane has a name, and [the branch
`plans`](ui.md#the-plan-kept-as-files) until then. A queue that has only drafts does not count: drafts have
[a tab of their own](ui/tasks.md#the-drafts). A committed draft is a plan there, by its name; tasks that came with none are in the plan "Queue".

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
