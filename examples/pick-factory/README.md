# pick-factory: from a long-lived branch into a pull request

For a team that tries changes together on a long-lived branch, and then takes some of them to the
default branch. The request names tasks or commits, and the branch:

```sh
ofs run "Take t-k3m9qa and 1a2b3c4 from epic/gifts" --factory pick-factory
```

The runtime makes a branch from the default one, picks the changes in the order they have on the long-lived
branch, runs your check, and opens one pull request that names each change. **Nothing is merged.**

- A task is found by the line `ofs-task: <id>` that [`branch-factory`](../branch-factory) writes into its
  commit. Any other commit is named by its id. One pull request takes at most 12.
- At a conflict an agent mends the files that conflict, and is told to keep what the change does. A change to
  any other file, or a conflict left as it was, is sent back to it. The commit and the pull request say which
  change needed mending. No other agent reviews the mend: look at it in the pull request.
- A change whose content the default branch has already is left out, and the pull request says so. A commit
  that is itself in the default branch's history is refused.
- When the check fails, the task fails and nothing is pushed. Often a change is missing that a picked one
  needs: start a new task that names it too.

## Set it up

1. Copy this folder to the root of your repository, as `pick-factory/`, and commit it **to the default
   branch**: a task runs `pick.mjs` from its own worktree.
2. In `factory.yaml` replace `example` and `demo-app` with your repository, and `base: main` when your
   default branch has another name.
3. `ofs register pick-factory --checkout <owner>/<name>=<path of your clone>`, with `gh` signed in.

## Your check

It is one line, the `command` of the stage `check` in `factory.yaml`: the install, the tests, then the
pages. Write your own commands there; nothing else names them.

## A check on another service

If another service runs your tests, the command starts them there and looks again later: exit code 75 asks
the runtime to run it again, and the task holds no place meanwhile. Put this in place of `run` in the stage
`check`. `your-tests` stands for your own command: `start` sends the commit to the service, since nothing is
pushed yet, and prints the id of the run; `status` ends with 0 when it passed, 75 while it runs, and anything
else when it failed.

```yaml
run:
  shell: sh
  command: |
    run="$OFS_SCRATCH/tests-$(git rev-parse HEAD)"
    [ -s "$run" ] || your-tests start > "$run" || { rm -f "$run"; exit 1; }
    your-tests status "$(cat "$run")"
    code=$?
    [ "$code" = 75 ] || rm -f "$run"
    exit "$code"
  rerun: true
  exitCodes: { 0: success, 75: retry }
  retry: { intervalSeconds: 60, timeoutSeconds: 7200 }
```

## Try it

Land two small changes on a branch with `branch-factory`, or commit them by hand, and start a task that
names both.
