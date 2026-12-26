# Plugins

A plugin adds to the runtime from outside it: a program of its own, in its own process, that the
runtime starts when there is something for it and that is gone when it has answered. The design is
[`design/plugins.md`](design/plugins.md); this document says what works today.

**This is version 0 of the interface and its first parts.** A plugin can be written, installed,
enabled and checked, it is [delivered the published events](#deliveries) it subscribed to, its
[jobs](#jobs) are run, the records it answers with are kept, its [measures](#measures) are a tab
of Metrics, and its [signals](#signals) are evidence for `ofs improve`. A person gives it
[settings](#settings) and [credentials](#credentials), and it can
[read its own records](#reading-its-own-records).
[What is not built yet](#what-is-not-built-yet) lists the rest. While the version is 0, any part of
it may change.

## Trust

- Nothing of a plugin runs until a person has enabled it for a factory on this machine. A factory's
  files cannot install or enable one, and enabling writes nothing into the factory's folder.
- `install`, `link`, `enable`, `disable`, `uninstall`, `set` and `unset` are a person's commands. They
  are refused inside a coding agent's session, and without an interactive terminal unless
  `OFS_HUMAN_NON_INTERACTIVE=1` is set, exactly as `ofs cancel` is
  ([`cli.md`](cli.md#who-can-answer-a-gate)). `list`, `doctor`, `records` and `settings` run anywhere.
- **A plugin is not sandboxed.** It runs as you, and can read and write what you can. Its permissions
  decide what it may declare to the host; they do not hold back the operating system. Enable only
  what you would run yourself.
- No part of a task's path runs plugin code, so a plugin cannot slow, change or stop a task. Events
  reach a plugin after they are committed, from the runner and beside its tasks, and what a plugin
  answers is a record the host keeps: there is no hook and no veto.

## Writing one

A plugin is a folder with a manifest, `ofs-plugin.json`, and a built entry point. The example is
[`examples/plugins/hello`](../examples/plugins/hello).

```json
{
  "id": "example.hello",
  "name": "Hello",
  "version": "0.5.0",
  "apiVersion": 0,
  "entrypoint": "./dist/index.mjs",
  "permissions": ["tasks:delivery", "storage:own", "jobs:sync", "ui:contribute", "metrics:contribute"],
  "events": [
    { "type": "task.ended", "version": 1 },
    { "type": "gate.opened", "version": 0, "experimental": true }
  ],
  "settings": [
    { "name": "greeting", "label": "Greeting", "type": "text", "default": "hello" }
  ]
}
```

| Field | Rule |
| --- | --- |
| `id` | Reverse-domain style in lower case: two or more parts of letters, digits and inner hyphens, at most 100 characters |
| `name` | What a person reads, at most 80 characters |
| `version` | A semantic version |
| `apiVersion` | The version of the interface it is written for: `0` |
| `entrypoint` | A file inside the package, relative to the manifest |
| `permissions` | A list from the table below; it may be empty |
| `events` | Optional. The published events it subscribes to ([below](#subscribing-to-events)) |
| `settings` | Optional. What a person sets for it ([Settings](#settings)) |
| `credentials` | Optional. The credentials it is handed ([Credentials](#credentials)) |

The three marked optional may be left out, every other field is required, and no more are accepted. A
refusal names the field.

| Permission | Covers today |
| --- | --- |
| `tasks:delivery` | subscribing to events |
| `storage:own` | answering a delivery or a job with observations, and [reading its own records](#reading-its-own-records) |
| `jobs:sync` | declaring [jobs](#jobs), which the runner then runs |
| `ui:contribute` | declaring views, and answering with their bodies |
| `metrics:contribute` | declaring [measures](#measures), and answering with their values |
| `improve:contribute` | answering a delivery or a job with [signals](#signals) for `ofs improve` |

### Subscribing to events

`events` names each [published event type](published-events.md) the plugin wants, with the version
of its shape. Nothing else is ever delivered: not the runtime's own log, and no type or version
the manifest does not name.

| Field | Rule |
| --- | --- |
| `type` | A published type |
| `version` | The version that type is published in now |
| `experimental` | `true` for an [experimental](published-events.md#stability) type, and only for one |

An experimental type may change or go in any release of `ofs`, with no new version and no notice.
`"experimental": true` is the plugin's author saying that they know: the subscription is refused
without it, and `install`, `enable` and `list` show it to the person who grants it.

`install`, `link` and `enable` refuse, and say which line is wrong, when a type is not published,
when its version is not the published one, when an experimental type lacks `"experimental": true`,
when a stable one has it, when a type is named twice, and when `events` is not empty and
`tasks:delivery` is not asked for. The same check runs before every start, so a plugin whose
experimental type has changed or gone in a newer `ofs` is not started and
[`doctor`](#finding-out-what-is-wrong) says why.

What a person granted by `enable` is the subscription the manifest held then. A linked plugin whose
manifest later names more is not started until it is enabled again.

The entry point imports the SDK as `ofs-runtime/plugin-sdk`:

```js
import { definePlugin } from "ofs-runtime/plugin-sdk";

export default definePlugin({
  activate(ctx) {
    ctx.events.subscribe("task.ended", (event) => ({
      record: "observation",
      id: event.id,
      task: event.task.id,
      time: event.time,
      kind: "hello.ended",
      status: event.outcome === "completed" ? "good" : "warning",
      text: `the task ${event.outcome}`,
    }));
    ctx.jobs.register({
      id: "greet",
      interval: "15m",
      run: (checkpoint) => ({
        records: [],
        checkpoint: { greeted: (checkpoint?.greeted ?? 0) + 1 },
      }),
    });
    ctx.views.register({
      id: "example.hello/greeting",
      attach: "factory",
      title: "Greeting",
      components: 0,
    });
  },
});
```

- `activate` declares everything the plugin does, and may be `async`. `ctx.factory` is the factory it
  was started for (`id`, `name`) and `ctx.permissions` what was granted.
- `ctx.settings` holds the values of its [settings](#settings) and `ctx.credentials` those of its
  [credentials](#credentials), both by name. `ctx.records.read(query)` gives a page of
  [its own records](#reading-its-own-records). Use the last two in a handler or in `run`: while
  `activate` runs no record can be read, and `ofs plugin doctor` hands over no credential.
- An event type is one the manifest's `events` name; another is refused when the plugin registers.
  The handler gets the published event and may return an observation, a list of them, or nothing
  ([What a plugin may answer](#what-a-plugin-may-answer)). It may be `async`. An event can be
  delivered again, so a handler does the same when it sees one twice.
- A job has an `id` in lower case, an `interval`, which is a whole number of minutes, hours or days
  (`15m`, `6h`, `1d`), and `run`. `run` gets the checkpoint it last returned, `null` the first time,
  and returns `{ records, checkpoint }`, both of them always. It may be `async`. [Jobs](#jobs) says
  when it is called.
- A view is declared with exactly four fields: `id`, which starts with the plugin's id and a `/`,
  `attach`, `title` and `components`. They mean what
  [`design/contributions.md`](design/contributions.md#a-view) says. Any other field, `summary` and
  the body included, is refused in this version.
- `ctx.measures.register(measure)` declares a measure; [Measures](#measures) has its fields.
- Standard output belongs to the protocol. Write logs with `console.error`.

**Bundle it into one file**, the SDK included, as the example's `build.mjs` does with esbuild
(`node examples/plugins/hello/build.mjs` in this repository). Installing copies no `node_modules`
from a folder and installs no dependencies.

### A second example: notifier

[`examples/plugins/notifier`](../examples/plugins/notifier) records which tasks wait on a person. It
shows how a plugin keeps a state, though its process ends after a delivery and remembers nothing:

- **One observation a task, with the task's id as its `id`.** Each event replaces it, so the newest
  event decides what it says and a repeated delivery adds nothing. `gate.opened`, and a `task.ended`
  that is `failed` and not resolved, say that the task waits (`wait.gate`, `wait.failed`).
  `gate.answered` and every other `task.ended` say that it does not (`wait.done`). A later wait of
  the same task takes the same record.
- **One view**, `example.notifier/waiting`, a page of its own. The example declares it and sends no
  body, so no page shows it, though the host takes one ([below](#what-a-plugin-may-answer)). While the
  deliveries to the plugin fail, its place is listed as unavailable, as that of any plugin that fails. The body
  it is meant to have, a table of what waits, oldest first, with the minutes it has waited, is made by
  a function of the example that its tests hold against the
  [contribution contract](design/contributions.md) and that nothing else calls. In its place
  `ofs plugin records example.notifier --factory <f>` lists the records, newest first and
  without how long. It stops at 50, done ones included, and then says which `--limit` shows them all,
  the longest wait among them.

It notifies nobody: the host runs no command for a plugin. Two gaps show in its records: a retry and a
reopening are not published, so such a task stays as its last end left it until its next gate or end; and it does not read
its own records, which it could, so a task that completes without ever having waited gets a
`wait.done` too. Its [README](../examples/plugins/notifier/README.md) lists what the host would have
to add.

### A third example: pull request outcomes

[`examples/plugins/pull-request-outcomes`](../examples/plugins/pull-request-outcomes) says what became
of the pull requests a factory opened: shipped, abandoned, reviewed for the first time, reverted. It
fills the tab Productivity of Metrics, adds rows to a task's timeline and gives `ofs improve` a
[signal](#signals) for each pull request that stayed abandoned. It is the one to copy for a
plugin that reads another system on a schedule, GitHub here:

- **A delivery only writes down what there is to follow.** The handler of `task.delivered` answers with
  records and asks GitHub nothing; the [job](#jobs) finds the pull requests among
  [its own records](#reading-its-own-records).
- **What is left to do is in the records, not in the checkpoint.** The `kind` of a pull request's
  observation says whether it is to be read. The checkpoint holds how far the lists of GitHub were
  read, so it stays small, and a run can end after any pull request.
- **Every id is made of the pull request, and every value of all the pull requests of its task.** A run
  that is done twice counts nothing twice.
- **What could not be read is `unknown` with the reason**, and what was known before stays.
- **It chooses which failures are its own.** A refused credential fails the job from the second run on,
  which pauses the plugin in the end, because only a person can help. An address that does not answer
  does not fail it: a machine that was offline must not need a person afterwards.
- **A [setting](#settings) for the address and a [credential](#credentials) for the token**, which is
  sent to that address and nowhere else.

Its [README](../examples/plugins/pull-request-outcomes/README.md) has each rule with its reason and what
another forge would have to supply. What it could not do with the interface is under
[What is not built yet](#what-is-not-built-yet).

## Settings

A setting is something only the person who runs the plugin knows, such as the address of the system it
reads. The manifest declares it, a person sets it for one plugin and one factory, and the plugin is
handed its value whenever it is started.

```json
"settings": [
  { "name": "site", "label": "Address of the tracker", "type": "text", "required": true },
  { "name": "pages", "label": "Pages read in one run", "type": "integer", "default": 5 },
  { "name": "order", "label": "Order", "type": "choice", "options": ["newest", "oldest"] }
]
```

| Field | Rule |
| --- | --- |
| `name` | Lower-case letters, digits and hyphens, starting with a letter, at most 64 characters; used once over `settings` and `credentials` |
| `label` | What a person reads, at most 80 characters |
| `type` | `text`, at most 4,000 characters; `integer`, a whole number; `boolean`, yes or no; `choice`, one of `options` |
| `options` | For `choice` only, and required there: 1 to 50 different texts |
| `required` | Optional. With `true` the plugin is not started while the setting has neither a value nor a default |
| `default` | Optional. The value until a person sets one. It has to fit the type |

At most 50 settings.

```sh
ofs plugin set example.tracker site https://tracker.example --factory work
ofs plugin settings example.tracker --factory work
ofs plugin unset example.tracker site --factory work
```

- **A value that does not fit is refused** when it is set, with the reason, and the value before
  stays. `yes`, `true`, `no` and `false` are taken for a `boolean`.
- **A plugin that lacks a required setting is not started**, for that factory. `ofs plugin enable`,
  `list` and `doctor` name the setting and the command that sets it, and `doctor` counts the plugin
  as failed. For the runner it is no failure: nothing is counted and nothing is paused, its events
  wait in the log, and the runner looks again within 10 seconds.
- **No restart.** Settings are read each time the plugin is started, so a changed one holds from its
  next start. Changing one does not start the plugin and makes no job due. A plugin that is
  [paused](#deliveries) for the factory is not started by the runner: `ofs plugin set` then says so,
  with the `ofs plugin enable` command that starts it again.
- **On this machine only.** They are kept under `$OFS_HOME/plugins/settings`, and nothing is written
  into the factory's folder. A setting may be set before the plugin is enabled. `disable` and
  `uninstall` keep it, for the next version, and `uninstall --purge` removes it.
- When another version of the plugin declares a setting differently and the value kept does not fit
  any more, the plugin is not started until it is set again.
- A setting is no place for a password: it is kept, and shown to whoever may run `ofs plugin settings`.
  That is what a credential is for.

## Credentials

A plugin that has to sign in somewhere declares a credential. **The runtime keeps no value of one.** A
person says where it comes from, and the host reads it there when it starts the plugin for a delivery
or a job.

```json
"credentials": [
  { "name": "token", "label": "API token", "for": "reading the issues of the site" }
]
```

`name` and `label` are as those of a setting, and `for` says what the plugin does with it, in at most
200 characters. At most 20 credentials.

```sh
ofs plugin set example.tracker token --from-env TRACKER_TOKEN --factory work
ofs plugin set example.tracker token --from-command 'gh auth token' --factory work
```

- **From a variable** of the runner's environment, which is that of `ofs start` and may not be that of
  the terminal the command is typed in; or **from a command**, which the runner runs in the machine's
  shell with its own environment, in `$OFS_HOME`, without input. The value is what it writes on its
  standard output, without the line breaks at its end. The command itself is kept and shown, so write
  no credential into it.
- **Enabling grants it.** `ofs plugin install` and `enable` say which credentials a plugin is handed
  and what for. A linked plugin whose manifest later asks for another one is not started until it is
  enabled again. A credential without a source keeps the plugin from being started, as a missing
  setting does.
- **When it is read.** Once for each start for a delivery or a job, one source after the other.
  `ofs plugin doctor` starts a plugin without its credentials and asks no source.
- **A source that fails is a failed start.** It fails when the variable is not set or empty, or the
  command writes nothing, ends with an error or takes longer than **10 seconds**; it is then ended with
  what it started. The value has to have 8 to 16,384 characters. The message names the source and
  never what it gave. It counts as a [failed job](#jobs) or [delivery](#deliveries), with the same
  waits and the same pause. When the plugin never started before, its jobs are not known by name yet,
  and the failure is shown with its deliveries.
- **The value is nowhere else.** It is handed to the plugin in the protocol, not in its environment or
  its arguments. What the plugin writes on its standard error while it holds a credential is dropped.
  A message of the plugin that holds the value, so a record, a checkpoint or a declaration, is refused
  whole and is a failure that names the credential; where the host repeats the plugin's own words, an
  error for example, `<credential token>` stands in its place. Of a value of several lines, such as a
  key, the same holds for each line of 8 characters or more by itself.
- **What this does not hold back.** The host looks for the value as it is and as JSON writes it, not
  for something made of it, such as its half or its base64. And a plugin runs as you: what it writes
  into files of its own or sends elsewhere the host does not see ([Trust](#trust)).

## Installing

```sh
ofs plugin install ./hello            # a folder, or a tarball as npm pack writes it
ofs plugin enable example.hello --factory work
ofs plugin doctor example.hello
```

| Command | What it does |
| --- | --- |
| `ofs plugin install <path>` | Copies the package into `$OFS_HOME/plugins` and records its manifest and a digest of its files. No script of the package is run. From a folder, `.git` and `node_modules` are left out; a link in it is refused. At most 10,000 files and 100 MiB. Nothing is fetched from a registry |
| `ofs plugin link <folder>` | Uses the folder itself, for development: every start reads it as it then is. It is shown as a link and has no digest |
| `ofs plugin list [--json]` | Every plugin: version, digest or linked folder, permissions, the events it subscribes to, the credentials it is handed, the factories it is enabled for, and for each what is still missing to start it and how its deliveries and its jobs stand |
| `ofs plugin set <id> <name> [<value>] --factory <f>` | Sets a [setting](#settings) to a value, or with `--from-env <variable>` or `--from-command <command>` says where a [credential](#credentials) comes from. Run again, it replaces what was set |
| `ofs plugin unset <id> <name> --factory <f>` | Takes back what was set |
| `ofs plugin settings <id> --factory <f> [--json]` | The settings and credentials a plugin declares and how each stands for a factory: the value of a setting, the source of a credential |
| `ofs plugin records --factory <f> [<id>] [--task <task>] [--limit <n>] [--json]` | The records plugins answered with for one factory, newest first ([The extension store](#the-extension-store)) |
| `ofs plugin enable <id> --factory <f>` | Lets the plugin run for one registered factory, on this machine, with the permissions, the subscription and the credentials its manifest asks for now. Running it again grants what the manifest then asks for, lets a paused plugin go on, and makes each of its jobs due |
| `ofs plugin disable <id> --factory <f>` | Takes that back. The plugin stays installed |
| `ofs plugin uninstall <id> [--purge]` | Disables the plugin everywhere and removes the copy, or the link and not its folder. The records it stored are kept, and so are how far it was delivered events, the checkpoints of its jobs and what was set for it, so installing it again goes on where it stopped. With `--purge` all of it is removed from every factory, for good; that also works for a plugin that was uninstalled before |

An id is installed once: to put another version in place, uninstall the first and enable the new one
again. A manifest for another `apiVersion` is refused.

`uninstall`, and so putting another version in place, works while the plugin runs for a delivery or
a job.
On Windows a folder cannot be moved while a process started in it runs, so there `uninstall` first
disables the plugin, which is then started no more, and tries the move again for up to 20 seconds,
until the plugin has ended. If the folder is still held then, it says so and is run once more.

A command that is stopped halfway leaves no half-installed plugin. An `uninstall` that is stopped may
leave the plugin installed and disabled; run it again. What such a command left in
`plugins/staging` is removed by a later install, link or uninstall, once it is an hour old.

## Finding out what is wrong

`ofs plugin doctor [<id>] [--json]` starts each enabled plugin once for every factory it is enabled
for, one after the other, takes it through the three operations below and ends it:

```console
$ ofs plugin doctor
example.hello 0.5.0  installed, digest matches
  subscribes to: task.ended@1, gate.opened@0 (experimental: may change or go in any release)
  work (work-1a2b3c4d): works
    started in: 48 ms
    events: task.ended, gate.opened
    jobs: greet every 15m
    views: example.hello/greeting on a factory
    measures: example.hello/greeted under Greetings, example.hello/completed under Greetings
    deliveries: 12 events delivered, the last at 2026-12-22T09:30:00.412Z answered in 3 ms
    job greet: last run at 2026-12-22T09:20:00.105Z worked, in 2 ms; due at 2026-12-22T09:35:00.105Z
    waiting to be delivered: 0 events
```

- `started in` is the time from starting the process to its declarations being accepted.
- A failure gives the reason and the end of the plugin's standard error. The newest failure stays on
  record and is shown as `last error` after the plugin works again, until it is disabled.
- A plugin is **not started**, and counts as failed, when the files of an installed copy have changed,
  when its manifest asks for more than was granted, when the factory is no longer registered, or when
  a required [setting](#settings) or the source of a [credential](#credentials) is missing. For the
  last it says what is missing and the command that sets it, with `--json` in `missing`: `kind`,
  `name`, `why` and `command` of each. `ofs plugin list` says the same.
- A plugin that is not enabled is listed and not started.
- `deliveries` says how many events it was delivered, when the last delivery was answered and how
  long the plugin took for it, and after a failure why and when the next try is. A plugin whose
  deliveries are **paused** counts as failed. `waiting to be delivered` counts the events it
  subscribed to that lie after its cursor and can be delivered, up to 1,000. Events that will be
  [skipped](#deliveries) are not in it.
- `warning: 2 events skipped that cannot be published`, under `deliveries`, says how many events were
  [left out](#deliveries), and when, which and why for the last one. It is a warning: the plugin is
  not paused and does not count as failed for it. `ofs plugin list` shows the same line.
- A line for each `job` says when it was last started, how that ended (`worked` and how long it took,
  `FAILED` and why, or that it has not ended) and when it is [due](#jobs). A time that has passed
  means that it waits for the runner. `ofs plugin list` shows the same, for the jobs the plugin
  declared when it last started; both show none once it is enabled without `jobs:sync`. With `--json` both give `jobs`, for each factory that has any: `id`,
  `interval`, `outcome` (`never`, `worked`, `failed` or `unfinished`), `startedAt`, `endedAt`, `ms`,
  `error` and `due`, each where there is one. `doctor` itself runs no job. A job that failed does not
  make the plugin count as failed until it is paused.

Exit 0 when every enabled plugin works, 1 when one fails or is paused, 2 for an unknown id.

## Deliveries

A plugin is delivered the events it subscribed to by the runner (`ofs start`), for each factory it
is enabled for. Without a runner nothing is delivered, and nothing is lost: the next runner goes on
from where the last one stopped.

- **After the commit, beside the task.** The runner looks at each factory's log between its own
  steps, twice a second. When the log has grown, and every 10 seconds when it has not (a plugin may
  have been enabled or resumed meanwhile), it reads the published events that lie after the
  plugin's cursor, starts the plugin, and hands them over with `events.deliver`. No task waits for
  that: a task's steps and a delivery share nothing but the log, which the delivery only reads. A
  task run by `ofs run` without a runner is delivered when a runner next starts.
- **No restart, ever.** The runner keeps nothing of plugins in memory: every pass reads from
  `$OFS_HOME/plugins` which plugins are enabled for the factory and what each subscribed to. So
  `enable`, `disable`, `uninstall` and an `install` of another version take effect on a running
  runner at its next pass: with the factory's next event, or within 10 seconds when its log stands
  still. A newly enabled plugin is delivered from its cursor if it has one (it was enabled before,
  and not purged), else from the first event of the log. A disabled one gets nothing after the
  delivery in flight. Another version is the program started for the next delivery.
- **A plugin runs while there is something for it.** It is started for a delivery or a job and ended
  when nothing is left, so an event pays for a process start (see [What it costs](#what-it-costs)).
- **In the order of the log.** Events come in the order of the factory's log, so those of one task
  in the order they happened, at most 50 in one `events.deliver`, the next when the last was
  answered.
- **At least once.** The host keeps a cursor for each plugin and factory. It moves when the plugin
  has answered and its records are stored, as one step. Whatever goes wrong before that (the plugin
  crashes, the runner is stopped, the machine restarts) leaves the cursor where it was, and the
  same events are delivered again. A plugin tells a repeat by the event's `id`.
- **Nothing is held back in memory, and nothing is dropped to catch up.** What waits for a plugin is
  the log itself. A plugin that was down, disabled or paused for a day or a year is caught up from its
  cursor, 50 events at a time. A plugin enabled for the first time is delivered the factory's
  events from the first.
- **A failed delivery is tried again, and then paused.** A delivery fails when the plugin cannot
  be started, does not answer within 10 seconds, ends, or answers with something that is not valid.
  The same events are tried again after 1 second, then 2, 4 and 8, and after the fifth failure in a
  row the plugin is **paused** for that factory: nothing more is delivered to it. The runner says
  so once, and `ofs plugin list` and `doctor` say so for as long as it lasts, with the reason.
  `ofs plugin enable <id> --factory <f>` lets it go on from its cursor. One plugin's failures hold
  up no other plugin: each is delivered to by itself. A failed [job](#jobs) counts the same.
- **An event that cannot be published is skipped, and the skip is recorded.** The log may hold an
  event a newer runtime wrote, or one that lacks what its published event needs. A delivery leaves
  it out, and the events before and after it are delivered as ever. This is no failure and pauses
  nothing. The step that moves the cursor past the event also counts it for that plugin and factory
  and keeps, for the last one, its id, its type in the runtime's log, its number there, the reason
  and the time it was skipped, so a repeated delivery does not count it twice. `ofs plugin list` and
  `doctor` show that as a warning, and as `delivery.skipped` with `--json`. Only events of the types
  the plugin was granted are counted. A later event of the same task that needs what the skipped one
  held, its repository for example, cannot be published either and is skipped too; the answer to a
  gate whose opening was not readable is delivered without its choice. A skipped delivery of a
  pull request still counts: the next one has the `delivery.id` and the `delivery.revision` it would
  have had without the skip. When the skipped one does not say its pull request, the later
  deliveries of that task are skipped too, because their revision is not known. A skipped event is
  not delivered later, also not after an upgrade that can read it; to be delivered the log from its
  first event, uninstall the plugin with `--purge`, which removes its records too, then install and
  enable it again. A person's own read, `ofs events published`, still
  [fails on such an event](published-events.md#reading-them).
- **A stopped runner ends the plugins it started.** What they had not answered stays due, and is
  not counted as a failure.

### What a plugin may answer

This is about the answer to a delivery. A [job](#jobs) answers with the same records.

A plugin answers `events.deliver` with `null`, `{}` or `{"records": [...]}`. Nothing else is
accepted, and no answer changes a task. A record is one of the kinds of
[the contribution contract](design/contributions.md#the-shape); **observations, views, measures
and signals** are all of them.

| Field of an observation | Rule |
| --- | --- |
| `record` | `"observation"` |
| `id` | The plugin's own name for it, 1 to 200 characters. A record with the id of an earlier one of the same plugin replaces it, which is what makes a repeated delivery harmless |
| `task` | The id of the task it is about: the task of an event of the same delivery |
| `time` | When it happened at its source, ISO 8601 in UTC |
| `kind` | A name in lower case, with dots and hyphens, at most 64 characters: `qa.returned` |
| `status` | `neutral`, `good`, `warning`, `bad` or `pending` |
| `text` | Plain text, at most 2,000 characters |
| `link` | Optional. `{"kind": "outside", "url": …}` with an `http` or `https` address, or `{"kind": "inside", "path": …}` |

At most 500 records in one answer, which is also held to the 1 MiB of a message. An observation
needs the permission `storage:own`. An answer with one record that is not valid is refused whole
and counts as a failed delivery, so the cursor never passes an answer the host did not keep.

A view's body arrives the same way: as a record, in the answer to a delivery.

| Field of a view record | Rule |
| --- | --- |
| `record` | `"view"` |
| `view` | The whole view as [its schema](design/contributions.md#the-schema) has it: `id`, `attach`, `title`, `components`, an optional `summary`, and `body`. Its `id` and `attach` are those of a view the plugin declared in `plugin.register`. It is checked as `ofs view check` checks a file |
| `task` | For a view that attaches to a task: the id of the task it is of, a task of an event of the same delivery. Not allowed on a view of a factory or a page |
| `time` | When its data was right, ISO 8601 in UTC |

It needs the permission `ui:contribute`. The host keeps one body for each view, and for a view of a
task one for each task: a later one replaces it. An empty `body` is kept and shown nowhere, which
is how a plugin takes a view back. The pages that show it never ask the plugin
([What is built](design/contributions.md#what-is-built)).

The value of a measure is the third kind of record and a signal the fourth; [Measures](#measures)
and [Signals](#signals) have their fields.

## Measures

A measure is a number of a plugin on Metrics. The plugin says once what the number is, and answers
with a value for each task. The host does the rest: the range, the period before, the days, the split
and the tasks behind it. A plugin sends no total and no code.

It declares each with `ctx.measures.register` in `activate`, with the permission
`metrics:contribute`:

```js
ctx.measures.register({
  id: "example.hello/completed",
  label: "Greeted on completion",
  about: "Of the tasks that were greeted, the share that had completed.",
  unit: "share",
  aggregate: "share",
  better: "up",
  group: "Greetings",
  splits: ["worker", "model"],
});
```

| Field | Rule |
| --- | --- |
| `id` | The plugin's id, a `/` and a name in lower case, digits and hyphens, at most 64 characters. Declared once |
| `label` | What a person reads, at most 60 characters. No two measures of one group have the same |
| `about` | One sentence of what it means, at most 300 characters |
| `unit` | `count`; `share`, of tasks; `duration`, in milliseconds; `money`, in US dollars |
| `aggregate` | How the values of tasks become one number: `sum`, `median`, or `share`, those that count out of those with a value. `share` goes with the unit `share` and with no other |
| `better` | Optional. `up` or `down`. Without it a change is shown and is neither good nor bad |
| `group` | The name of its tab, at most 40 characters |
| `splits` | Optional. Any of `worker`, `model` and `adapter`: those of the task's last stage turn, as in the runtime's own numbers |
| `stack` | Optional, for a `sum`. The title of a chart, at most 60 characters. The measures of a group that name the same chart are the parts of each day's bar in it, so they have the same unit |

At most 32 measures. A declaration that breaks a rule is refused with the field and the reason, and
the start of the plugin has failed.

A value is a record in the answer to a delivery or a job:

```js
{ record: "measure", measure: "example.hello/completed", task: event.task.id, time: event.time, value: 1 }
```

| Field | Rule |
| --- | --- |
| `record` | `"measure"` |
| `measure` | The id of a measure it declared |
| `task` | The id of the task it is of, under the same rule as an observation's |
| `time` | When it is counted, ISO 8601 in UTC: it is in the range, and on the day, that this is in |
| `value` | A finite number of at least 0. For a share 1 when the task counts and 0 when it does not |
| `unknown` | In place of `value`: why there is none yet, at most 200 characters |

- **One value for each task.** A later record of the same measure and task replaces the one before, its
  time included, so nothing counts twice.
- **A missing value is never a zero.** A task whose record says `unknown`, and a task that ended and has
  no record at all, are left out of the number, and how many stands beside it. The first is counted
  at the time of its record and the second at the time it ended. A task that still runs and has no
  record is not mentioned. A number over no task with a value is "No value", not 0.
- **The tab.** Each group is a tab of Metrics after the runtime's own, while the plugin is enabled for
  the factory and declared the group when it last started. A group belongs to one plugin; where two
  tabs would have the same name, the plugin's name is added. What is drawn on it is in
  [`ui/metrics.md`](ui/metrics.md#the-tab-of-a-plugin).
- **When the plugin fails.** The page reads what is stored and never starts or waits for the plugin. A
  paused or failing one keeps its tab, with "Stale" and the time it last answered. A disabled or
  uninstalled one has no tab; its values are kept, and
  the tab is there again once the plugin is enabled and has started.
- **A plugin bundled with an older SDK** has no measures and works as before. One that registers a
  measure is refused by a version of `ofs` that does not know them.

## Signals

A signal says that the factory's work was not good enough, seen from where the plugin looks: a pull
request that was closed without landing, work that QA returned. `ofs improve --report` counts it
beside what the runtime finds in its own log ([Signals of plugins](improve.md#signals-of-plugins)).
What counts as a problem out there is the plugin's to say; the thresholds and the report stay the
runtime's.

It is a record in the answer to a delivery or a job, and needs the permission `improve:contribute`.
Nothing is declared for it in `activate`:

```js
{
  record: "signal",
  id: "signal/github.com/acme/shop#3",
  task: "t-k3m9qa",
  time: "2026-03-03T10:00:00.000Z",
  kind: "pull-request",
  reason: "abandoned",
  text: "acme/shop#3 was closed, and a day later no landing of it had been found",
  link: { kind: "outside", url: "https://github.com/acme/shop/pull/3" },
}
```

| Field | Rule |
| --- | --- |
| `record` | `"signal"` |
| `id` | The plugin's own name for it, 1 to 200 characters. The same `id` again is the same signal: it replaces the one before and is counted once |
| `task` | The id of the task it is about, under the same rule as an observation's |
| `time` | When it happened at its source, ISO 8601 in UTC. `--since` goes by it |
| `kind` | What it is about: a name in lower case, with dots and hyphens, at most 64 characters |
| `reason` | Why it is a signal: a name of the same form. The report groups by it, so use few, and the same one for the same problem |
| `text` | What happened, in plain text, 1 to 2,000 characters. A proposal session is given it cut at 500 |
| `link` | Where the evidence is, in the form of an observation's link. Required |

- **One wrong signal refuses the whole answer**, as with every record, and so does a missing permission.
- **It is counted while the plugin is enabled** for the factory. Those of a disabled or uninstalled
  plugin are kept and not counted, and `ofs plugin uninstall <id> --purge` removes them.
- **It cannot be taken back.** Give one when it is certain. The example
  [pull request outcomes](#a-third-example-pull-request-outcomes) shows a pull request as abandoned at
  once, in rows and numbers it can replace, and waits a day before it gives the signal.
- **It adds no row to the task's timeline** and nothing to Metrics; for a row, answer with an observation
  too. `ofs plugin records` lists the signals that were kept.
- **The text reaches a model** when a person starts `ofs improve` on a pattern that holds the signal. It
  is marked there as text from outside, like a line of the log.

## Jobs

A job is work that no event asks for, such as reading another system every quarter of an hour. A
plugin with the permission `jobs:sync` registers it with an `id` and an `interval`, and the runner
(`ofs start`) asks for it with `jobs.run` when it is due, beside the tasks as a delivery is.

- **When it is due.** Once when a person enables the plugin, and then an interval after its last
  start. The runner keeps no list of the times it missed: after it was off for a day, a job runs once
  and then an interval after that. Enabling a plugin that is enabled already makes its jobs due
  again, which is also the way to run one now. The runner starts it at the first look after it is
  due; a plugin enabled meanwhile is seen within 10 seconds.
- **How it runs.** The runner starts the plugin as for a delivery, sends `jobs.run` with the job's id
  and the checkpoint the job last returned, and ends the plugin when nothing else is due. The first
  time the checkpoint is `null`.
- **What it answers.** `{"records": [...], "checkpoint": …}`, both required. The records are those
  [a delivery may answer with](#what-a-plugin-may-answer), under the same rules and the same
  permissions, but for one: `task` names any task of the factory, as there is no event it could be
  of. `records` may be empty.
- **The checkpoint** is any JSON value of at most 16 KiB (16,384 bytes, written as JSON in UTF-8). It
  is the only thing the plugin has of its last run. The host keeps it, hands it back unchanged and
  never reads into it.
- **Both or neither.** The records and the checkpoint are stored in one step. When one record is
  refused, or the checkpoint is over the limit, nothing of the answer is stored.
- **At least once.** The checkpoint moves only with an answer that was stored. A job that failed, or
  whose runner was stopped before it had answered, runs again from the checkpoint before, so it gives
  its records the same ids again and what it does outside must bear being done twice.
- **60 seconds.** A job has its own deadline, longer than the 10 seconds of a delivery. One with more
  to do returns what it has with a checkpoint that says where to go on, and goes on at its next run.
- **A failure is a failed delivery.** The plugin fails when a job misses its deadline, ends, or
  answers with something that is not valid. There is one count of failures in a row for a plugin and
  factory, and one [rule](#deliveries): the plugin waits 1, 2, 4 and 8 seconds, deliveries included,
  and the fifth failure pauses it until it is enabled again. The count starts again when a delivery
  or a job works, but not while a job of the plugin still fails: deliveries that work in between do
  not hide it.
- **One thing at a time.** For one factory a plugin has one process of the runner's: first its
  deliveries, then its jobs that are due, one after the other. A job that comes due during a delivery
  runs after it, and events that arrive during a job are delivered after it. Other plugins, and
  every task, go on meanwhile.
- **`ofs start --drain`** runs the jobs that are due and ends without waiting for a later one.

The runner knows a plugin's jobs from its last start for the factory, and starts a plugin with
`jobs:sync` that has never been started once to learn them. When the code of a linked plugin gains a
job, the runner sees it at the plugin's next start; `ofs plugin doctor <id>` is one.

A plugin bundled with the SDK of a version of `ofs` that did not run jobs answers `jobs.run` with an
error, and is paused after five of them. Bundle it again, with a `run` that returns what is asked for.

The example [`hello`](../examples/plugins/hello) has a job that counts its greetings in its
checkpoint, reads back the observations its deliveries left, and answers with the body of its view.

## Reading its own records

A plugin's process is gone after each delivery and each job, so what one of them has to know of another
is a record. While it runs for either, a plugin with the permission `storage:own` may ask the host for
the records it handed over itself, for the factory it runs for:

```js
ctx.jobs.register({
  id: "follow",
  interval: "15m",
  async run(checkpoint) {
    let cursor;
    do {
      const page = await ctx.records.read({ kind: "tracker.delivered", cursor });
      for (const record of page.records) await follow(record.task);
      cursor = page.next;
    } while (cursor !== undefined);
    return { records: [], checkpoint };
  },
});
```

This is how a job finds what it has to follow: a handler of `task.delivered` answers with an
observation, and the job reads those.

| Field of the query | Which records |
| --- | --- |
| `id` | The observation and the signal with this `id`, the view records of the view with this `id`, and the values of the measure with this `id` |
| `task` | Those about this task, by its id |
| `kind` | The observations and signals of this `kind`; views and measures have none |
| `cursor` | Those after the page that gave it as its `next` |
| `limit` | At most so many, 1 to 100. Default 100 |

- Every field is optional, and a record has to match all that are given. A record comes back as the
  plugin supplied it.
- **It never sees another plugin's records**, nor the runtime's log: a query has no field for a plugin.
- A page also ends before 512 KiB of records. `next` is there when more follow, and absent on the last
  page. The pages are in the order of the records' names and not of their time, so a record that is
  replaced meanwhile keeps its place: none that is there throughout is missed or comes twice.
- What the answer in the making will hold is not among them, nor what other events of the same delivery
  will leave.
- The time it takes counts against the deadline of the delivery or the job.

## The extension store

What plugins answer is kept by the host in `$OFS_HOME/factories/<factory id>/extension.db`, beside
the factory's task log and apart from it: no task reads it, and nothing a plugin hands over is
written into a task's events. Every record carries the id of the plugin that supplied it and the
time the host stored it. For each job the store keeps its checkpoint and its last run: when it
started and ended, how long it took and why it failed. All of it is **record**, not working data: it
is kept until a person removes it with `ofs plugin uninstall <id> --purge`.

`readRecords(factoryId, { task, plugin })` in
[`src/plugins/extension-store.ts`](../src/plugins/extension-store.ts) returns the records of a
factory, of one task or of one plugin, by their own time. It starts no plugin, which is what a page
needs: it shows what was stored also when the plugin is slow or gone. The control room reads them
through `GET /api/contributions` ([What is built](design/contributions.md#what-is-built)), and the
numbers made of the values of measures through `GET /api/plugin-measures`.

`ofs plugin records --factory <factory> [<plugin>] [--task <task>] [--limit <n>] [--json]` lists them,
newest first, 50 unless `--limit` says otherwise ([`cli.md`](cli.md)). It starts no plugin and
changes nothing, so a person or an agent may run it at any time. The records of a
plugin that was uninstalled without `--purge` are listed too, also by its id.

## What it costs

Measured once on macOS (Node 24.18.1) at a load average of about 15, so read the differences and
not the figures: the small factory of the tests, the scripted agent, a runner with a poll of 20 ms,
9 tasks for each line, each line measured twice. Nothing in the gate rests on these numbers.

| | A task, from the runner's first event to its gate (median) | `ofs start --drain`, whole (median) |
| --- | --- | --- |
| No plugin | 83 and 79 ms | 159 and 148 ms |
| The example plugin, delivered 2 events | 83 and 78 ms | 199 and 180 ms |
| A plugin that never answers, timeout set to 1 s | 67 and 78 ms | 1,054 and 1,055 ms |

- **A task**: no difference that the measurement can show. Nothing of a delivery is on its path.
- **The runner**: a look at a log that has not grown is one comparison (0.04 µs). When it has
  grown, reading what is due for one plugin and finding nothing takes 2 to 3 ms of the runner's
  process (2.9 to 3.4 ms over 300 passes at a load average of 53), at most once for each poll of a
  factory. A delivery adds a process start, 30 to 40 ms
  here, of which the example took 1 ms to answer; it runs beside the tasks.
- **`ofs start --drain`** ends when the deliveries in flight have ended, so a plugin that does not
  answer holds its end back by the timeout (10 seconds as shipped), once: a retry is not waited for.
  A job that is due and does not answer holds it back by 60 seconds.
- **Disk**: one row for each plugin and factory, one for each job, which holds its checkpoint, and one
  for each record a plugin answers with.
- **A job** costs the start of a process, as a delivery does, each time it is due. A job that is not
  due starts nothing.
- A runner on a machine without an enabled plugin loads one small module of the plugin host and
  starts nothing.
- The files of an installed plugin are checked against their digest when something is due for it,
  not at every look.


## The protocol

A plugin needs the SDK only for convenience: any program node can start may speak the protocol. It is
JSON-RPC 2.0 on standard input and output, one message in UTF-8 per line, without batches.

| Operation | Direction | Parameters | Result |
| --- | --- | --- | --- |
| `initialize` | host to plugin | `apiVersion`; `factory` (`id`, `name`); `permissions`, those granted; `limits` (`messageBytes`, `requestMs`, `graceMs`); `settings`, values by name, only when the manifest declares settings; `credentials`, values by name, only when it declares credentials and runs for a delivery or a job | `{"apiVersion": 0}` |
| `register` | plugin to host, once, after `initialize` | `events`, a list of types, each one the manifest names; `jobs`, each with `id` and `interval`; `views`, each with `id`, `attach`, `title` and `components`; `measures`, left out when there are none, each as [above](#measures) | `null`, or an error that says what is wrong |
| `events.deliver` | host to plugin, after `register` | `events`, a list of [published events](published-events.md) in the order of the log | `null`, or `records` ([above](#what-a-plugin-may-answer)) |
| `jobs.run` | host to plugin, after `register` | `job`, the id of a job it registered; `checkpoint`, what that job returned last, or `null` | `records` and `checkpoint`, both required ([above](#jobs)) |
| `records.read` | plugin to host, after `register`, while it runs for a delivery or a job | `id`, `task`, `kind`, `cursor`, `limit`, each optional ([above](#reading-its-own-records)). At most 16 may wait for their answer | `records`, and `next` when more follow |
| `shutdown` | host to plugin | none | anything; the plugin then exits with code 0 |

The host starts the entry point with its own node, in the package's folder. An installed plugin must
write nothing there: that folder is the copy its digest was taken of, and a plugin whose files
changed is not started again.

The host passes on the locale, the time zone, the folder for temporary files and, on Windows, where
Windows is, as far as it has them. It passes on no credential in the environment and no variable of the
runtime. What a plugin finds beside these is added by node or the system:

- On Windows, the host's `PATH`, `HOMEDRIVE`, `HOMEPATH`, `USERPROFILE`, `USERNAME`, `USERDOMAIN` and
  `LOGONSERVER`, which node gives to every process it starts. On other systems a plugin gets no
  `PATH` and no `HOME`.
- On macOS, `__CF_USER_TEXT_ENCODING`.
- `NODE_V8_COVERAGE`, when the host runs with it.

| Limit | Value |
| --- | --- |
| Answering a request, and registering | 10 seconds each |
| Answering `jobs.run` | 60 seconds |
| A checkpoint | 16 KiB, as JSON in UTF-8 |
| Ending, once asked to | 5 seconds, then it is killed |
| One message | 1 MiB |
| Standard error that is kept | the last 8 KiB, shown by `doctor` when a start fails |
| A source of a credential | 10 seconds, then it is ended |
| One page of records | 100 records, 512 KiB |

A plugin that ends early, misses a deadline, writes something that is no protocol message, sends one
that is too large, calls an operation the host does not have, or declares what is not valid or not
covered by its permissions has failed. The host reads nothing more from it, closes its standard
input, and kills it if it is still there when the grace period is over. A program the plugin itself
started is not killed with it.

## Where it is kept

```text
$OFS_HOME/plugins/
  installed/<id>/record.json           # the manifest, and the digest or the linked folder
  installed/<id>/package/              # the copy of an installed plugin
  enabled/<id>/<factory id>.json       # one factory it is enabled for, and the permissions granted
  settings/<id>/<factory id>/          # a file for each setting: its value; for each credential: its source
  runs/<id>/<factory id>.json          # what it registered last, the time it took, its last error
  staging/                             # a plugin being installed or removed
$OFS_HOME/factories/<factory id>/
  extension.db                         # what plugins answered, each plugin's cursor, what it skipped, its jobs
```

`ofs plugin uninstall` removes everything under `plugins/` that is the plugin's but its `settings/`, and
with `--purge` those too and its rows of every `extension.db`.

## What is not built yet

- A measure split by anything but worker, model or adapter, by repository for example, and one whose
  values can be below zero.
- A plugin that stays running between deliveries and jobs.
- Reading more from the host than its own records. A job is not told which tasks there are: it knows
  those a delivery left it a record of. A delivery is not given a job's checkpoint and cannot change it.
- Rules for which addresses a plugin may reach. A credential is not bound to a site.
- A page of the plugins of the machine, and installing one from the control room: Factory settings
  lists them, enables and disables them for its factory, and shows the command that installs one.
- `update` and `rollback`, and installing from a registry.

The example [pull request outcomes](#a-third-example-pull-request-outcomes) wanted these too, and does
without:

- A share over a window of the plugin's choice. The chart of a share looks back over seven days; the
  share of pull requests that were reverted is wanted over four weeks.
- More than one value of a measure for a task. A task that opened three pull requests has one value,
  and one day, for all of them.
- A record that is kept and not shown. What a plugin has to remember of a task is an observation, and
  so a row on its timeline.
- Taking a record back. An observation or a signal can be replaced under its `id` and not removed.
- A job that asks to run again soon. One with more to do goes on after its whole interval.
- The reason a job failed, for a plugin that holds a credential. A job that throws ends the plugin, and
  its standard error is dropped, so `doctor` says only that it ended with exit code 1.
