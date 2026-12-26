# First run: setting a factory up from the control room

A machine where the runtime has just been installed has no factory. `ofs ui` then shows an
empty control room that says so, with a link, **Set up a factory**, to four pages outside the
frame. They take a person from there to a first task, with the page alone. The Dashboard's **Add a
factory** leads to the same pages.

Nothing here does more than a command does. Each act is the function its command calls, and the
command is shown wherever the page cannot act.

| Step | Address | What a person does | The command it stands for |
| --- | --- | --- | --- |
| 1. Create a factory | `/setup` | types the folder that holds `factory.yaml`; sees which coding agents this machine has | `ofs register <folder>` |
| 2. Set up your factory | `/setup/<factory>/repositories` | gives each declared repository the folder of its clone | `ofs checkout <repository> <folder>` |
| 3. Meet your factory's blueprint | `/setup/<factory>/blueprint` | reads what stages, groups, transitions and gates are, beside the factory's own stages | none: it only reads |
| 4. Ready to run | `/setup/<factory>/ready` | sees the checks of this machine, runs them again, starts the runner, and goes on to a first task | `ofs doctor`, `ofs start` |

The first task is started on the factory's own New task page (`/<factory>/new-task`), which step 4
links to. With no runner alive it is queued, and the page says so.

## What a person needs

A sign-in for any one coding agent, and nothing else. The first step lists the agents the runtime
knows, each with what `GET /api/doctor` says of it: whether its program is installed, whether it
looks set up, and which one runs the workers that name no agent. That is a guess from the names of
variables and files, as on Factory settings: only `ofs doctor` opens a session to check a sign-in.
No step asks for a code host. A repository is a folder on this machine.

## A typed folder

A page in a browser cannot look into the folders of the machine its server runs on, and the server
lists none for it: the security model lets no answer carry a path of this machine. So a folder is
typed, whole, from `/` or from `~`. A relative path is refused, because the control room has no
folder a person would know it to be in.

The server resolves what was typed and answers in the words that were typed. A refusal that names
the folder names it as typed; the home is `$OFS_HOME`; any other folder of the machine in a message
is cut out ("another folder of this machine"). When the files of a factory do not validate, the
refusal lists up to twenty of the problems, each by the file's name inside the factory.

## The two acts

`POST /api/act/register` with `{ path }` and `POST /api/act/checkout` with `{ repository, path }`
are behind the same guard as every acting route ([Acting from the
page](ui.md#acting-from-the-page)): the page's own origin, the
session's token, a small JSON body. Both are **a person's alone**. A control room that was started
inside a coding agent's session, as a worker, with `--read-only` or behind an access token gets
403 with the reason and the command, and a delegate gets the same: the machine config has no entry
that lets a delegate set a machine up. On the command line an agent may run both commands; the
page is stricter because a page that anyone on the machine can open should not rewrite which
folders the runtime works in on an agent's word.

Registering again a factory whose folder is known answers `created: false` and changes nothing but
its name. A folder whose factory is registered from another source is refused with 409 and the
command, which asks before it replaces it.

Both write `$OFS_HOME/config.yaml`, as their commands do, and nothing else. The Dashboard's count
of what stops a factory is made again when that file changes, so a card says "can run" as soon as
the last checkout is given.

## Fixing what is not ready, on the Dashboard

A factory that cannot run on this machine has a line on its card, "Can't run on this machine yet",
and under it one row for each thing: a repository without a checkout takes its folder there (the
same act as step 2), and **Check again** reads the machine again. A role or an agent the machine
lacks is chosen in the machine config, which the page does not write: its button is drawn, off.

## Drawn and not built

Where the design has them, greyed, with the tooltip "Not built yet":

- **Create from scratch** (step 1): the runtime has no command that writes a new factory.
- **Find factory definitions on this machine** (step 1): the server does not search the disk.
- **Search repositories**, **Add all**, **Add a folder** and the **avatars** (step 2): the
  repositories are those `factory.yaml` declares, and a factory has no picture of its own.
- **Replay the tour** (step 3): the Blueprint page has no tour yet.
- The **model configuration** and the **Improvement** switch (step 4): both are set in files. The switch, and the
  rows **Scorers** and **Improvement** beside it, are drawn only while [experimental features](ui.md#experimental-features) are on.
- **Choose agent** (Dashboard): the page does not write roles or agents into the machine config.

The runner is started from step 4 with **Start runner**, the button the Dashboard has: a person's
act alone (`POST /api/act/runner/start`). A delegate and a control room that only reads get the
command in its place, and the command stands beside the button for everyone.

## A factory to play with

To try the application without setting anything up, one script makes a small application, a
factory for it, a runner and the control room, all in one folder with a home of its own, and
opens the page:

```sh
sh scripts/try.sh up              # ~/ofs-try/play, every role on the agent's cheapest model
sh scripts/try.sh up big --normal # another one, with the models the runtime chooses by itself
sh scripts/try.sh list            # each one, and whether it is up
sh scripts/try.sh down            # stop it; the folder and its tasks stay
sh scripts/try.sh rm              # stop it and delete the folder
```

It copies [`examples/sample-factory`](../examples/sample-factory) (plan, approve, implement,
review, report; its [two loops](improve.md#the-loops-of-a-new-factory) are off) and [`examples/demo-app`](../examples/demo-app) from the installed package, so it
needs `ofs` on the PATH and a sign-in for Claude Code. Nothing of it touches `~/.ofs`: the folder
holds its own `$OFS_HOME`, and a task ends as commits on a local branch of `app/`. The same port
is used the next time the same one comes up. It is a script and not a command of `ofs` yet.

## For those who build it

The pages are `app/src/setup/`, of the kit's `wizard.tsx` and `wizard-parts.tsx`. They are no page
of the registry, because they are drawn without the frame. Their states over a made-up server are
at `/workbench/setup?state=<id>` (`app/src/setup/seed.ts` lists them), and the parts are in the
workbench under Wizard. `test/app/act-setup.test.ts` holds the routes,
`app/src/setup/setup.test.tsx` what the pages say and send, and
`test/browser/next/first-run.test.ts` clicks from an empty home to a queued task in a real
browser, with no runner and no agent.
