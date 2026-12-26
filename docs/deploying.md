# Deploying

A factory can put the newest release of what it builds to work by itself, ask whether it is healthy, and go
back when it is not. It is a poll automation and command stages; nothing was added to the runtime for it.
[`examples/deploy-factory`](../examples/deploy-factory/README.md) is a whole factory that does it for a small
web application on one machine, with no account anywhere.

## For an application of yours

1. Take from the example `deploy/loop.mjs`, the automation `automations/deploys`, and the stages from
   `deploy` to `deployed` of its `factory.yaml`, into the `factory/` folder of your repository.
2. Write your commands into the `COMMAND` of the stages:

| Stage | Command | Given |
| --- | --- | --- |
| `deploy_put` | Puts `RELEASE` to work | `RELEASE`, and `FROM`: the release before it, empty when there is none |
| `deploy_health`, `deploy_back_health` | The health check: exit code 0 when `RELEASE` works | The same. After going back, `RELEASE` is the version before |
| `deploy_back` | Puts `FROM` to work again | The same as `deploy_put` |

A release is a tag such as `v1.2.3` on the remote `origin`. How it is made is another matter
([`releasing.md`](releasing.md)). The loop runs your commands and nothing of ours.

What your commands have to bear:

- **Running twice.** A stage that was cut off is run again from its start.
- **Exit codes.** 0 is done. 75 is "ask me again later", and the last line it printed is what the task's page
  shows meanwhile. Anything else is a failure, with the last line as the reason, and so is a command that
  takes longer than its stage allows (`timeoutSeconds`, less 15 seconds).

What the loop does:

- **Only the newest, one at a time.** Each look lists the newest release alone. The ones in between are passed
  over: a task looks when it starts and again right before the put command, and ends without running it when
  a newer release is there by then. So while releases come faster than one is installed, or than a person
  answers for it, none is put to work until they pause.
- **A release is tried once.** One that failed is not put to work again by itself; the next release is.
- **A failure goes back.** Then the health check is asked of the version before, and one task named
  `Repair <release>` is started with what failed. Later runs find it by its ticket, `repair-<release>`.
- **It is on the record.** Each deploy is a task. Its document `deploy.md` says which version replaced which,
  what the health check said, and whether it went back. When no version is known to work the task fails
  instead, with the same in its reason and no document.

What runs is kept in `$OFS_HOME/deploys/<factory id>.json`, from the last deploy that was healthy. A `RUNNING`
in the environment of the stage `deploy` is a command that prints it instead.

The example has two sets of these commands: two copies of the application, where people are moved once the new
one is healthy, and one copy that is restarted. The loop runs on macOS and Linux.

`ofs triggers run deploys` looks at once, also while the automation is off (`enabled: false`).

## This repository's own factory

The same loop puts each release of the runtime to work on the machine that runs the factory: the runner, the
control room, the files of the factory's checkout and a person's own `ofs` move together. **It is off** in
[the automation](../factory/automations/deploys/automation.md) until a machine was set up for it.

### Setting it up

On the machine that is to have it, in the factory's checkout, which has to be a clone of its own with nothing
uncommitted. The factory has to be read from the files of that checkout: one that was registered with
`--branch` takes its files from the branch, which a deploy does not move, so register it with `--worktree`
first ([`config.md`](config.md#where-a-factory-is-read-from)).

```sh
ofs stop
node factory/deploy/keep.mjs v0.4.0        # a release that holds these files
ln -sf ~/.ofs/releases/current/dist/cli/main.js ~/.local/bin/ofs   # once, in place of the old one
```

`keep.mjs` takes the place of `ofs start --serve` and stays in the terminal: it installs the release, starts
its control room (`--port`, by default 7419) and its runner. It starts the control room again when that ends,
and the runner when it was killed; a runner that somebody stopped stays stopped. Both have the environment it
was started with, but for the marker of a task (`OFS_TASK_ID`), so that a deploy does not change who counts
as a person: what you answer on the page is yours, also when a task's command started `keep.mjs`
([`events.md`](events.md#who-caused-an-event)). The markers of an agent's session stay, and the page of a
`keep.mjs` that an agent started answers nothing as a person. `ofs start --serve` and `ofs ui` do not leave
the task's marker out.

Ctrl-C stops the runner after its running steps, then the rest; a move it cuts off is made again by the next
start. After a restart of the machine, start it again without naming a release.

`ofs triggers run deploys` puts the newest release to work once, by hand. To have it done every five minutes,
land `enabled: true` in the automation on main and put a release that holds it to work. Written in the checkout
alone it is a change that is not committed, and holds up every move. A machine whose factory reads it without
a `keep.mjs` starts tasks that wait for one.

It goes on with the file it was started from. Start it again to have a newer one.

### What a deploy does

| Stage | What it does |
| --- | --- |
| `deploy_install` | Installs and builds the release in `$OFS_HOME/releases/<release>`, beside the one that runs, and asks its code whether it changes the form of the saved data |
| `deploy_data` | Only when it does: waits for a person's yes. Nothing was changed yet |
| `deploy_put` | Asks `keep.mjs` for the move, and waits until the new version runs. The stage goes on under that version |
| `deploy_health` | The runner that is alive is of the release, and the control room answers |

The link `$OFS_HOME/releases/current` is what changes the version. When the machine stops before it is moved,
the old version runs at the next start of `keep.mjs`; when it stops after, the new one does. Either way the
move is then made again to its end.

The checkout is put on the release's commit, on no branch (`git checkout --detach`). When it holds a change
that is not committed, a file git does not know where the release adds a file or a folder, or a commit that no
branch and no tag holds, the move waits and the task says for what. Once the link was moved it does not wait
any more, and nor does going back from a release that did not come up: such a file is then copied to `$OFS_HOME/releases/saved/checkout-<time>/` before it is
replaced. `keep.mjs` prints which and where; the stage that asked for the move says it too, but what a stage
says is cut at 300 characters. The release that ran before is kept on the disk; older ones are removed.

### Long turns

Most releases can run beside the one before them. Then the new runner takes every new step at once and the old
one ends the turns it has ([`execution.md`](execution.md), "A runner that takes over"), so no task waits for
another's turn.

Two versions with other forms of the saved data cannot do that. The runner is stopped first, and no step of
any task starts until every running one has ended. The page of the deploy says so: "restart on v0.4.0: no new
step starts until 2 running steps of v0.3.9 ended". This is limited: after 15 minutes the old version goes on
with new steps, and the restart is tried again 30 minutes later, with the same release also when a newer one
was made meanwhile. `KEEP_STOP_SECONDS` and `KEEP_AGAIN_SECONDS`
in the environment of `keep.mjs` change the two. `ofs cancel` of the deploy ends the wait within seconds, and
the old version goes on.

### The saved data

Whether a release changes the form of the data is read from its own code, the same numbers by which two runners
decide whether they can run side by side. After the yes, with the runner stopped, the state store of every
factory is copied to `$OFS_HOME/releases/saved/<from>-to-<release>-<time>/`. The very first start makes such a
copy too. Nothing removes these copies.

Going back puts the copy back, unless work of other tasks was recorded since it was made. That work would be
lost, so then the newer version runs on, the deploy fails and says so, and a person decides. The copy holds
the state stores, not the workspaces.

### What it does not do

It is for one machine, with macOS or Linux. It does not start itself with the machine.
