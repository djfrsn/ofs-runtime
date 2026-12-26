# branch-factory: land on a long-lived branch

For a team that merges a long project into a branch of its own, deploys that and tries it. A task is
implemented, reviewed, and landed on the branch it was started from:

```sh
ofs run "Add the gift message to the order form" --factory branch-factory --branch epic/gifts
```

The landing puts the change on the branch's newest commit, runs your check on the two together, and
pushes one commit when it passes. Changes that wait at that moment share the run, up to `LAND_BATCH`,
and each still gets its own commit. No person is asked before a landing; the review decides. A task
started without `--branch` fails before any agent works. The default branch gets a commit only when
somebody names it with `--branch`.

To take changes from the branch into pull requests, use [`pick-factory`](../pick-factory).

## Set it up

1. Copy this folder to the root of your repository, as `branch-factory/`.
2. Copy two files of this repository, as they are, to `branch-factory/land/`:
   [`factory/land/direct.mjs`](../../factory/land/direct.mjs) and
   [`factory/land/waiting.mjs`](../../factory/land/waiting.mjs).
3. In `factory.yaml` replace `example` and `demo-app` with your repository.
4. Commit it **to the long-lived branch**: a task runs the landing from its own worktree.
5. `ofs register branch-factory --checkout <owner>/<name>=<path of your clone>`

The machine's git sign-in has to be allowed to push to the branch. No forge is asked for anything.

## Your check

It is one line, `LAND_CHECK` in `factory.yaml`: the tests, then the pages. Write your own commands
there; nothing else names them. It runs in a new checkout, so keep the install in front. When it takes
longer than 30 minutes, raise `LAND_CHECK_TIMEOUT_SECONDS`, and `timeoutSeconds` with it.

When the check fails, the change goes back to the implementer with the end of the output. After four
rounds a person is asked.

If another service tests your pages, add this stage and write `service` for `land` in the edge of
`review`. It starts one run and looks again each minute; `your-tests` is your own command, as
[`pick-factory`](../pick-factory/README.md#a-check-on-another-service) describes it. It tests the task's
own commit, before the landing puts it on the branch's newest one, so keep in `LAND_CHECK` what can run here.

```yaml
service:
  worker: foreman
  prompt: The runtime runs a command that has another service test the change, and waits for it.
  outputs: '{ "result": "passed" or "failed", "run": "the id of the run" }'
  x-ofs:
    run:
      shell: sh
      command: |
        file="$OFS_SCRATCH/tests-$(git rev-parse HEAD)"
        [ -s "$file" ] || your-tests start > "$file" || { rm -f "$file"; exit 1; }
        run=$(cat "$file")
        your-tests status "$run"
        case $? in 0) result=passed ;; 75) exit 75 ;; *) result=failed ;; esac
        printf '{"result":"%s","run":"%s"}' "$result" "$run" > "$OFS_OUTPUTS_FILE"
        rm -f "$file"
      rerun: true
      exitCodes: { 0: success, 75: retry }
      retry: { intervalSeconds: 60, timeoutSeconds: 7200 }
  to:
    - stage: implement
      when: The service's tests failed.
      x-ofs: { when: { output: result, equals: failed } }
    - stage: land
      when: The service's tests passed.
      x-ofs: { when: { output: result, equals: passed } }
```

## Try it

Make a branch on a repository you may push to, set the factory up there, start two small tasks with
`--branch`, and look at `git log origin/<branch>`: one commit for each, whose last lines name its task.
[`docs/delivery.md`](../../docs/delivery.md#landing-on-the-factorys-own-check) says what the landing
guarantees and has its other settings.
