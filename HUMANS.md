# For the people who work on this

`CLAUDE.md` is what a coding agent reads. This file is for the person: the few things you do by
hand, written so that you need not look them up.

## Play testing the factory

To try the application the way a user would, bring up a factory that exists only for that. It
builds nothing that matters: a small demo application, a factory for it (plan, approve, implement,
review, report), a runner and the control room, all in one folder with a home of its own. Nothing
of it mixes with the factories in `~/.ofs`, or with their numbers.

```sh
sh scripts/try.sh up                # ~/ofs-try/play, every role on the agent's cheapest model
sh scripts/try.sh up big --normal   # a second one beside it, on the models the runtime picks itself
sh scripts/try.sh list              # each one, and whether it is up
sh scripts/try.sh down              # stop it; the folder and its tasks stay
sh scripts/try.sh rm                # stop it and delete the folder
```

`up` opens the control room in your browser. Ask it for anything from New task: the point is to
use the application, not what gets built. Run it from your own terminal, not from inside a coding
agent's session: a control room started by an agent answers no gate.

| You want | Use |
| --- | --- |
| To click around and find what is broken, for cents | `up` (the cheapest model in every role) |
| To see how it really behaves, with the model that makes real changes | `up <name> --normal` |
| Another folder or a fixed port | `--dir <folder>`, `--port <n>` |
| The same from the command line | the `OFS_HOME=… ofs run …` line that `up` prints |

What to know:

- It needs `ofs` on your PATH and a sign-in for Claude Code. No code host: a task ends as commits
  on a local branch of the folder's `app/`.
- A trial factory comes back on the same port after `down` and `up`, so a bookmark keeps working.
- `rm` and `up` refuse a folder this script did not make.
- It is a script and not a command of `ofs` yet. [`docs/first-run.md`](docs/first-run.md) has the
  same in short.

When you find something, say what you did, what you saw and what you expected. A screenshot of
the page is enough for most of it.
