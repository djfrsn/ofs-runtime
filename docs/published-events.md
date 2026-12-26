# Published events

What a reader outside the runtime may see of a task: a small set of event types, each with a
versioned shape and a [stability](#stability). A plugin is the first such reader ([`design/direction.md`](design/direction.md)). The
runtime's own [event log](events.md) stays private: its types and payloads may change with any
release, and nothing outside the runtime should read them.

A published event is **derived when it is read**. Nothing is written for it, so it adds nothing to
a task's time or to the disk, and the events of a task that ran before this version are there too.
The schemas are in [`src/published/events.ts`](../src/published/events.ts); the function that turns
a task's log into them is in [`src/published/project.ts`](../src/published/project.ts).

## Every event

| Field | Meaning |
| --- | --- |
| `id` | The event's id. The same event has the same id each time it is read, and no other event has it |
| `type` | One of the types below |
| `version` | The version of that type's shape: `1` for a stable type, `0` for an experimental one |
| `time` | When it happened, ISO 8601 in UTC |
| `factory.id` | The factory's id |
| `factory.name` | The factory's name |
| `task.id` | The task's id |
| `task.ticket` | Optional. The ticket key the task was started with |
| `task.name` | Optional. The friendly name the task was given at its start. Left out for a name the runtime derived from the request, which is text of the request |

An optional field is left out when there is nothing to say; it is never `null`.

## `task.created`, version 1

A task was created.

| Field | Meaning |
| --- | --- |
| `started.via` | Optional. The way in: `cli`, `mcp`, `control-room`, `poll` (an automation's poll trigger) or `runtime`. Left out for a task whose log does not say it |
| `started.automation` | Optional. The automation that started the task: its poll, its schedule, or somebody who ran it now |

## `task.delivered`, version 1

The runtime opened the task's pull request, or updated it.

| Field | Meaning |
| --- | --- |
| `delivery.id` | Which delivery it is: the same for every event of one task about one pull request |
| `delivery.revision` | `1` when the task first delivered that pull request, and one more for each later delivery to it, also when the head commit is the same |
| `pullRequest.url` | The pull request's address |
| `pullRequest.number` | Its number. A number alone does not name a repository |
| `repository` | The repository: `owner/name`, or `forge:owner/name` when the factory declares the forge |
| `headCommit` | The commit the pull request's branch was pushed at |
| `targetBranch` | The branch the pull request is to be merged into |

## `task.ended`, version 1

The task ended, or its end was marked as resolved.

| Field | Meaning |
| --- | --- |
| `outcome` | `completed`, `failed` or `cancelled` |
| `resolved` | `true` when the work of the failed or cancelled task is recorded as done: by a person ([`ofs resolve`](cli.md)), or by the runtime, which found it in its target branch ([`cli.md`](cli.md#resolved-by-the-runtime)); else `false` |

One task can have several of these, and **the last one holds**. A resolution publishes the end
again, with the same `outcome` and `resolved: true`. A task that is retried runs on and ends again;
the retry itself is not published.

## `gate.answered`, version 1

A gate of the task was answered.

| Field | Meaning |
| --- | --- |
| `gate` | The gate's name |
| `stage` | The stage the gate is on |
| `choice` | Optional. The answer, when it is one of the answers the gate declares. An answer in a person's own words is not published |
| `answeredBy.kind` | `person`, `delegate`, `agent` or `runtime`. `runtime` also when an approval at an earlier gate answered this one ([`execution.md`](execution.md#running-to-a-checkpoint)) |
| `answeredBy.name` | Optional. The person's or the delegate's name; for such an approval `approval at gate <gate>`. Left out when the log does not say it |

## `gate.opened`, version 0 (experimental)

A gate of the task opened. It waits for an answer, unless an approval at an earlier gate answers it in
the same step ([`execution.md`](execution.md#running-to-a-checkpoint)): `gate.answered` then follows
at once. A gate that is asked again opens again. An opening whose log does not say the stage is not
published.

| Field | Meaning |
| --- | --- |
| `gate` | The gate's name |
| `stage` | The stage the gate is on |

## `task.paused`, version 0 (experimental)

Somebody paused the task ([`ofs pause`](cli.md)) or stopped it (`ofs stop <task>`). It goes on after a
`task.resumed`; an end of the task ends the pause too. A task whose running turn was let end and then
stopped after all has two of these.

| Field | Meaning |
| --- | --- |
| `how` | `pause`: the step that ran ends and is kept. `stop`: it was ended at once and is not |

## `task.resumed`, version 0 (experimental)

A paused or stopped task was resumed. It has no field of its own.

## Stability

| Type | Version | Stability |
| --- | --- | --- |
| `task.created` | 1 | stable |
| `task.delivered` | 1 | stable |
| `task.ended` | 1 | stable |
| `gate.answered` | 1 | stable |
| `gate.opened` | 0 | experimental |
| `task.paused` | 0 | experimental |
| `task.resumed` | 0 | experimental |

- **Stable**: the version is 1 or more, and the type changes only as [Compatibility](#compatibility)
  says.
- **Experimental**: the version is 0. The type is published to learn whether its shape is right.
  **It may change or go in any release, without a new version and without notice.** A reader gets it
  only by naming it: a read that names no type returns the stable ones, and a plugin subscribes to
  it with `"experimental": true` in its manifest ([`plugins.md`](plugins.md#subscribing-to-events)).
- **Promotion** is a change to the set: the type's line in `PUBLISHED`
  ([`src/published/events.ts`](../src/published/events.ts)) becomes
  `{ version: 1, stability: "stable" }`, and its row above and its heading say the same. From then on
  its events carry version 1 and ids of their own, and a subscription to version 0 is refused with a
  message that names version 1.

## What is left out

Deliberately: the text of the request and its acceptance criteria, prompts, what a model wrote, the
text of an answer, the reason of a failure or a cancel, the note of a resolution, a pause or a resume, costs and tokens,
and every path of the machine. Such text can hold anything, and what is once published is hard to
take back.

Also left out, and possible later as an optional field or a new type: who started the task, that the queue started it (`queue.started`), the
key of the item an automation started it for, a retry, the answers a gate declares, a
delivery that failed, a new name of the task (`task.renamed`), what was found in its change after the merge (`qa.recorded`, [`ofs qa`](review.md#what-was-found-after-the-merge)) and the task of an agent that looks for it (`qa.asked`, `qa.assigned`), a mark it was given (`mark.given`, [`ofs mark`](execution.md#marks)) and what to try before one is given (`mark.try_suggested`), a correction of a past turn's model (`turn.corrected`), and what was done to a task from outside the factory (`task.intervened`,
[`ofs note`](cli.md#recording-what-was-done-from-outside)). That last one is mostly
a person's own words, and its kinds are new: what a plugin needs of it is not known yet.

## Compatibility

These hold for a stable type.

- **Within a version only optional fields are added.** No field is removed or renamed, no optional
  one is made required, and none changes its meaning or gets a new possible value. A reader
  ignores a field it does not know.
- **A change of meaning is a new version** of that type. The runtime serves the old version beside
  the new one for one release. The two are separate events with ids of their own, so a reader
  takes the version it knows.
- **A new need is a new type or a new optional field.** A reader ignores a type or a version it
  does not know.

## Reading them

`readPublished(factory, { after, types, limit })` in
[`src/published/read.ts`](../src/published/read.ts) opens the factory's store read-only and returns
at most `limit` entries, each an `event` with its `cursor`.

- The order is the order of the factory's log, across all its tasks. It never changes, and an event
  that happens later comes after every earlier one.
- To go on, give the cursor of the last event you handled as `after`. Store it once the event is
  handled: a reader that dies in between sees that event again, and knows it by its `id`.
- A cursor is opaque. It is not bound to a process and has no expiry: it holds as long as the
  factory's log does. A cursor of another factory's log is refused, never taken for a place in this
  one.
- `types` keeps only the types named; without it the stable types are returned. An experimental
  type is returned only when it is named. A cursor from a read with one set of types works with
  another, and stands for the same place in the log: what lies before it is not returned.
- An event of the private log that no published type comes from is passed over. A stored event that
  should be published and cannot be, because a newer runtime wrote it or its record is damaged, is
  an error that names it, so that no reader misses it unaware. Deliveries to plugins differ: they
  [skip such an event and record the skip](plugins.md#deliveries).

## The command

```sh
ofs events published [--factory F] [--after <cursor>] [--type <t> ...] [--limit N] [--json]
```

Prints the published events of a factory, one on each line, with the cursor at the end of the line.
It reads only, and an agent may run it. Without `--type` it prints the stable types; an
experimental type is printed when `--type` names it. Without `--factory` the current directory decides
([`cli.md`](cli.md#choosing-the-factory)). `--type` can be given several times. `--limit` is 100
when it is not given; when the command stops at the limit it says so on standard error, with the
cursor to go on from.

With `--json` each line is one JSON object with two fields, `cursor` and `event`:

```json
{"cursor":"MTo0MjplLWszbTlxYTJiN2M","event":{"id":"task.ended/1/e-k3m9qa2b7c","type":"task.ended","version":1,"time":"2026-12-22T09:30:00.000Z","factory":{"id":"demo-1a2b3c4d","name":"demo"},"task":{"id":"t-k3m9qa","ticket":"ABC-123"},"outcome":"completed","resolved":false}}
```

Exit 0 when the events were read, also when there are none; 2 for a cursor that is not of this
factory's log, a type that is not published, a limit that is not a whole number of at least 1, or an
unknown factory; 1 when the log cannot be read.
