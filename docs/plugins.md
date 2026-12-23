# Plugins

A plugin adds to the runtime from outside it: a program of its own, in its own process, that the
runtime starts when there is something for it and that is gone when it has answered. The design is
[`design/plugins.md`](design/plugins.md); this document says what works today.

**This is version 0 of the interface and its first part.** A plugin can be written, installed,
enabled and checked. It is started by `ofs plugin doctor` and by nothing else: the host does not
yet deliver events, run jobs or show views ([What is not built yet](#what-is-not-built-yet)). While
the version is 0, any part of it may change.

## Trust

- Nothing of a plugin runs until a person has enabled it for a factory on this machine. A factory's
  files cannot install or enable one, and enabling writes nothing into the factory's folder.
- `install`, `link`, `enable`, `disable` and `uninstall` are a person's commands. They are refused
  inside a coding agent's session, and without an interactive terminal unless
  `OFS_HUMAN_NON_INTERACTIVE=1` is set, exactly as `ofs cancel` is
  ([`cli.md`](cli.md#who-can-answer-a-gate)). `list` and `doctor` run anywhere.
- **A plugin is not sandboxed.** It runs as you, and can read and write what you can. Its permissions
  decide what it may declare to the host; they do not hold back the operating system. Enable only
  what you would run yourself.
- No part of a task's path runs plugin code, so a plugin cannot slow, change or stop a task.

## Writing one

A plugin is a folder with a manifest, `ofs-plugin.json`, and a built entry point. The example is
[`examples/plugins/hello`](../examples/plugins/hello).

```json
{
  "id": "example.hello",
  "name": "Hello",
  "version": "0.1.0",
  "apiVersion": 0,
  "entrypoint": "./dist/index.mjs",
  "permissions": ["tasks:delivery", "jobs:sync", "ui:contribute"]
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

Every field is required and no other is accepted. A refusal names the field.

| Permission | Covers today |
| --- | --- |
| `tasks:delivery` | subscribing to events |
| `jobs:sync` | declaring jobs |
| `ui:contribute` | declaring views |
| `storage:own`, `metrics:contribute`, `improve:contribute` | nothing yet |

The entry point imports the SDK as `ofs-runtime/plugin-sdk`:

```js
import { definePlugin } from "ofs-runtime/plugin-sdk";

export default definePlugin({
  activate(ctx) {
    ctx.events.subscribe("task.ended", (event) => console.error(event.type));
    ctx.jobs.register({ id: "greet", interval: "15m", run: () => {} });
    ctx.views.register({
      id: "example.hello/greeting",
      attach: "task",
      title: "Greeting",
      components: 0,
    });
  },
});
```

- `activate` declares everything the plugin does, and may be `async`. `ctx.factory` is the factory it
  was started for (`id`, `name`) and `ctx.permissions` what was granted.
- An event type is one of `task.created`, `task.delivered`, `task.ended` and `gate.answered`. The
  list is a placeholder until the published set of events exists.
- A job has an `id` and an `interval`: a whole number of minutes, hours or days (`15m`, `6h`, `1d`).
- A view is declared with exactly four fields: `id`, which starts with the plugin's id and a `/`,
  `attach`, `title` and `components`. They mean what
  [`design/contributions.md`](design/contributions.md#a-view) says. Any other field, `summary` and
  the body included, is refused in this version.
- The functions given for events and jobs are kept and not called yet.
- Standard output belongs to the protocol. Write logs with `console.error`.

**Bundle it into one file**, the SDK included, as the example's `build.mjs` does with esbuild
(`node examples/plugins/hello/build.mjs` in this repository). Installing copies no `node_modules`
from a folder and installs no dependencies.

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
| `ofs plugin list [--json]` | Every plugin: version, digest or linked folder, permissions, and the factories it is enabled for |
| `ofs plugin enable <id> --factory <f>` | Lets the plugin run for one registered factory, on this machine, with the permissions its manifest asks for now. Running it again grants what the manifest then asks for |
| `ofs plugin disable <id> --factory <f>` | Takes that back. The plugin stays installed |
| `ofs plugin uninstall <id>` | Disables the plugin everywhere and removes the copy, or the link and not its folder. Data a plugin stored is kept; this version stores none yet |

An id is installed once: to put another version in place, uninstall the first and enable the new one
again. A manifest for another `apiVersion` is refused.

A command that is stopped halfway leaves no half-installed plugin. An `uninstall` that is stopped may
leave the plugin installed and disabled; run it again. What such a command left in
`plugins/staging` is removed by a later install, link or uninstall, once it is an hour old.

## Finding out what is wrong

`ofs plugin doctor [<id>] [--json]` starts each enabled plugin once for every factory it is enabled
for, one after the other, takes it through the three operations below and ends it:

```console
$ ofs plugin doctor
example.hello 0.1.0  installed, digest matches
  work (work-1a2b3c4d): works
    started in: 48 ms
    events: task.ended
    jobs: greet every 15m
    views: example.hello/greeting on a task
```

- `started in` is the time from starting the process to its declarations being accepted.
- A failure gives the reason and the end of the plugin's standard error. The newest failure stays on
  record and is shown as `last error` after the plugin works again, until it is disabled.
- A plugin is **not started**, and counts as failed, when the files of an installed copy have changed,
  when its manifest asks for more than was granted, or when the factory is no longer registered.
- A plugin that is not enabled is listed and not started.

Exit 0 when every enabled plugin works, 1 when one fails, 2 for an unknown id.

## The protocol

A plugin needs the SDK only for convenience: any program node can start may speak the protocol. It is
JSON-RPC 2.0 on standard input and output, one message in UTF-8 per line, without batches.

| Operation | Direction | Parameters | Result |
| --- | --- | --- | --- |
| `initialize` | host to plugin | `apiVersion`; `factory` (`id`, `name`); `permissions`, those granted; `limits` (`messageBytes`, `requestMs`, `graceMs`) | `{"apiVersion": 0}` |
| `register` | plugin to host, once, after `initialize` | `events`, a list of types; `jobs`, each with `id` and `interval`; `views`, each with `id`, `attach`, `title` and `components` | `null`, or an error that says what is wrong |
| `shutdown` | host to plugin | none | anything; the plugin then exits with code 0 |

The host starts the entry point with its own node, in the package's folder. An installed plugin must
write nothing there: that folder is the copy its digest was taken of, and a plugin whose files
changed is not started again.

The host passes on the locale, the time zone, the folder for temporary files and, on Windows, where
Windows is, as far as it has them. It passes on no credential and no variable of the runtime. What a
plugin finds beside these is added by node or the system:

- On Windows, the host's `PATH`, `HOMEDRIVE`, `HOMEPATH`, `USERPROFILE`, `USERNAME`, `USERDOMAIN` and
  `LOGONSERVER`, which node gives to every process it starts. On other systems a plugin gets no
  `PATH` and no `HOME`.
- On macOS, `__CF_USER_TEXT_ENCODING`.
- `NODE_V8_COVERAGE`, when the host runs with it.

| Limit | Value |
| --- | --- |
| Answering a request, and registering | 10 seconds each |
| Ending, once asked to | 5 seconds, then it is killed |
| One message | 1 MiB |
| Standard error that is kept | the last 8 KiB |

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
  runs/<id>/<factory id>.json          # what it registered last, the time it took, its last error
  staging/                             # a plugin being installed or removed
```

`ofs plugin uninstall` removes everything here that is the plugin's.

## What is not built yet

- Delivering events: a subscription is checked and stored, and nothing is sent.
- Running jobs, and storing what a plugin returns.
- Showing views in the control room.
- `update` and `rollback`, and installing from a registry.
- Settings and credentials for a plugin, metrics, and signals for `ofs improve`.
