# Published events

What a reader outside the runtime may see of a task: four types of event, each with a versioned
shape. A plugin is the first such reader ([`design/direction.md`](design/direction.md)). The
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
| `type` | One of the four types below |
| `version` | The version of that type's shape: `1` |
| `time` | When it happened, ISO 8601 in UTC |
| `factory.id` | The factory's id |
| `factory.name` | The factory's name |
| `task.id` | The task's id |
| `task.ticket` | Optional. The ticket key the task was started with |
| `task.name` | Optional. The friendly name the task was started with |

An optional field is left out when there is nothing to say; it is never `null`.

## `task.created`, version 1

A task was created.

| Field | Meaning |
| --- | --- |
| `started.via` | Optional. The way in: `cli`, `mcp`, `control-room`, `poll` (an automation's poll trigger) or `runtime`. Left out for a task whose log does not say it |
| `started.automation` | Optional. The automation whose poll trigger started the task |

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

The task ended, or a person marked its end as resolved.

| Field | Meaning |
| --- | --- |
| `outcome` | `completed`, `failed` or `cancelled` |
| `resolved` | `true` when a person recorded that they finished the failed or cancelled task by hand ([`ofs resolve`](cli.md)), else `false` |

One task can have several of these, and **the last one holds**. `ofs resolve` publishes the end
again, with the same `outcome` and `resolved: true`. A task that is retried runs on and ends again;
the retry itself is not published.

## `gate.answered`, version 1

A gate of the task was answered.

| Field | Meaning |
| --- | --- |
| `gate` | The gate's name |
| `stage` | The stage the gate is on |
| `choice` | Optional. The answer, when it is one of the answers the gate declares. An answer in a person's own words is not published |
| `answeredBy.kind` | `person`, `delegate`, `agent` or `runtime` |
| `answeredBy.name` | Optional. The person's or the delegate's name. Left out when the log does not say it |

## What is left out

Deliberately: the text of the request and its acceptance criteria, prompts, what a model wrote, the
text of an answer, the reason of a failure or a cancel, the note of a resolution, costs and tokens,
and every path of the machine. Such text can hold anything, and what is once published is hard to
take back.

Also left out, and possible later as an optional field or a new type: who started the task, the
key of the item an automation started it for, a retry, a gate that opened, and a delivery that
failed.

## Compatibility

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
- `types` keeps only the types named. A cursor from a read with one set of types works with
  another, and stands for the same place in the log: what lies before it is not returned.
- An event of the private log that no published type comes from is passed over. A stored event that
  should be published and cannot be, because a newer runtime wrote it or its record is damaged, is
  an error that names it, so that no reader misses it unaware.

## The command

```sh
ofs events published [--factory F] [--after <cursor>] [--type <t> ...] [--limit N] [--json]
```

Prints the published events of a factory, one on each line, with the cursor at the end of the line.
It reads only, and an agent may run it. Without `--factory` the current directory decides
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
