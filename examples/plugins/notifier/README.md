# Notifier

Keeps one record for each task that says whether the task waits on a person, from
[published events](../../../docs/published-events.md) alone. A task waits while a gate of it is open,
and after it failed until a person resolves it or it goes on.
[`docs/plugins.md`](../../../docs/plugins.md#a-second-example-notifier) says how it works.

**It notifies nobody yet**: the host has no way for a plugin to do that ([below](#what-a-notifier-still-needs-from-the-host)).

In a checkout of this repository, after `npm install`:

```sh
node examples/plugins/notifier/build.mjs
ofs plugin link examples/plugins/notifier
ofs plugin enable example.notifier --factory <factory>
ofs plugin records example.notifier --factory <factory>
```

The last command lists the records once the runner (`ofs start`) has delivered events. It lists them
newest first, the ones that are done too, and stops at 50 unless `--limit` says otherwise, so a long
wait may need a higher limit to be seen:

| Kind | Status | Meaning |
| --- | --- | --- |
| `wait.gate` | `pending` | A gate opened and waits for an answer |
| `wait.failed` | `bad` | The task failed |
| `wait.done` | `good` or `neutral` | Nothing waits: the gate was answered, the failure was resolved, or the task completed or was cancelled |

## What a notifier still needs from the host

- **A way to run that command** when a record is added. The host stores what a plugin answers and
  does nothing more with it. A plugin's process could start a program itself, but it would do so
  before its answer is stored, so a repeated delivery would notify twice.
- **A way to tell news from history.** A plugin enabled for the first time is delivered the factory's
  events from the first, and a notifier must not ring for each of them.

And to show and keep the list as it should be:

- **A place for a view's body.** The host takes the declaration of the view and no body, and no page
  shows it. `waitingView` in [`src/waits.js`](src/waits.js) makes the body from the records: what
  waits, oldest first, with the minutes it has waited. Only the tests call it.
- **A published event for a retry.** There is none, so a failed task that was retried is still
  recorded as failed until its next gate opens or it ends again.

Two things the host has since are not used here yet: a [setting](../../../docs/plugins.md#settings)
could name the command to run, and [reading its own records](../../../docs/plugins.md#reading-its-own-records)
would tell whether a task that completed had waited before. Today such a task gets a `wait.done`
record too.
