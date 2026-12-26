# Verification in the OFS factory

This repository requires a clean full gate on **what lands**, including documentation and
visit-limit acceptance. A reviewer can reject a draft after a quick
checkpoint. The factory never treats a checkpoint as a pass of the full gate.

**Since 2026-12-24 this repository's own factory runs that gate at the landing, and a quick check at
the delivery** ([delivery.md](delivery.md#this-factorys-delivery-check), which also says what can stand for the
gate at a landing). Where this page speaks of
the full gate at delivery it describes the policy as [it was studied on 2026-12-20](history/verification-2026-12-20.md), which is still
the one for a factory that does not land on its own check.

**Since decision 389 this repository's own factory also runs the whole gate after each
implementation turn**, on the implementer's installed packages, right after the checkpoint
(`npm run checkpoint && npm run check`). The gate took about 45 s on the machine of the study.
A failure it finds after review costs another implementation visit, another review and another
delivery gate, and the old logs had 21 failed gates in 65. The rest of this page describes the
checkpoint-only policy as it was studied.

## Adopting the policy

A minimal example for the two relevant leaf stages follows. The review stage routes requests
for changes back to implementation and approval to delivery. See [the working blueprint](../factory/factory.yaml)
for the full graph. Substitute your application's commands. Use a runtime with
[delivery rework](delivery.md#delivery-rework) support and validate before registering.

```yaml
implement:
  worker: implementer
  prompt: Make the change and run focused tests.
  x-ofs:
    checks:
      - name: checkpoint
        run: npm run checkpoint
  to: review
deliver:
  worker: reporter
  prompt: Describe the reviewed diff.
  x-ofs:
    checks:
      - name: check
        run: npm ci && npm run check
        timeoutSeconds: 2700
    deliver:
      rework: implement
  to: end
```

**The final check runs on what will land.** This repository's factory also sets
`x-ofs.deliver.sync: true` beside `rework` (decision 412): before the delivery check of each
attempt the runtime merges `main` into the task's branch, and the check, the clean worktree rule
and the pinned push all apply to that merge commit, not to the reviewed commit alone; when `main`
moved by the time of the push, it is merged and checked again first (decision 413). A
conflict is no failed check of the code: nothing is changed, and it goes back to `implement` with
the files and the commit to merge, and a review follows. A merge that changed files the task also
changed is checked and delivered, and the pull request's test plan leaves those files for a person. A fetch
that fails merges nothing new: the check stays on the commit it would have run on without that
fetch — the reviewed commit, or a merge the runtime made earlier in the visit — and the log says
the sync did not happen. The
checkpoint after implementation keeps comparing against `OFS_TASK_BASE`, which after a sync is
the merge base with `main`, so the scope it picks is still the task's own change
([delivery.md](delivery.md#syncing-with-the-target-branch)).

Keep preparation and dependent verification in one command if both must run after interruption.
OFS checkpoints between separate checks. Use separate checks only if resuming at the next
command remains correct. Use a single writer per workspace. A clean Git tree can still contain
ignored build outputs. Rebuild what the checks consume or use a throwaway checkout.

| Owner | Decision in this repository |
| --- | --- |
| Worker | On a new workspace install `app`, then root. Keep dependencies for development. Reinstall the affected package after input or toolchain changes or missing, stale or damaged modules. Exercise affected paths and callers. Report focused commands. |
| Application | `npm run checkpoint` compares the worktree to the runtime's logged `OFS_TASK_BASE`, including earlier commits, staged and unstaged files, deleted names and untracked nonignored files. The script owns the path rules. It first refuses a new test file that names no group ([quality.md](quality.md#a-test-file-names-its-group)). |
| Factory | The implementer gets checkpoint failures in the same conversation. The reviewer reads machine evidence and the diff. The reporter cannot edit. A failed final check goes to a new implementation visit and another review. |
| Runtime | Run commands with the existing cleaned environment, timeout and cancellation rules. Persist results, rejections, repair context and visit counts. Keep project path rules out of execution code. |
| CI | Independently check every PR and every merge group, in parts that run side by side ([quality.md](quality.md#what-ci-runs)); a push to main runs the same parts again, and the browser suite. Linux runs coverage, floor tests and the page's check. Windows runs its existing platform steps. npm download caches use both lockfiles. |

Planning has no separate stage here. Reviewers consume the latest results per stage and name.
Earlier delivery results are history. Ship rework goes through the same path again.
The ship decision still controls human acceptance after delivery. After `ship`
the runtime checks the change on main's newest commit and pushes it
([delivery.md](delivery.md#landing-on-the-factorys-own-check)).
No real-model test runs in CI.

### Choosing feedback

| Paths, all relative to the task base | Checkpoint |
| --- | --- |
| Only `docs/` or `README.md` | Documentation contract tests, including links and registered diagnostics |
| Only `app/src/` | Type checks of the control room's page and its tests (`app/`) |
| Only `src/` and `test/`, excluding `src/ui/` | Root type check |
| Shared server types, mixed areas, manifests, controls, no changes, missing or invalid base, unreadable diff | Both type checks |

The fallback broadens static feedback. It cannot reduce final testing. Use `npm test -- test/exec/times.test.ts`
or `npm --prefix app test -- src/shell/address.test.ts` for focused behavioural feedback.
Persistence, permissions, execution and cross-cutting changes need callers and integration
boundaries exercised during development. Risk rules still control reviewer escalation.
Path rules alone miss imports, schema consumers, dynamic loading, shell commands and packaged
assets. No calculated dependency subset replaces coverage, packaging, end-to-end or browser tests.
The landing has one use for such a subset, after the full gate passed on the same change and main
moved by a few commits: `npm run checkpoint:moved`
([delivery.md](delivery.md#when-the-base-moves-during-a-landing)). The forge's full checks on main
judge the commit afterwards.

### Installation, evidence and interruption

Root `npm ci` invokes `prepare`, which builds the CLI and page. When Vite is absent the build
installs the page's dependencies first. In a fresh checkout an explicit install of them after it
would install them again, and with existing modules the build could run against yesterday's
packages. Installing `app/` first fixes both. The final check uses both lockfiles and clean installs,
even when the worker prepared the workspace. npm's download cache can survive these installs.
The page's gate builds its own output. Linux browser tests consume the validated page in
`dist/app/page` from root preparation in the same job. Local `npm run test:browser` still builds.

A stage rejection formerly restarted both installs and the gate. Review and ship kickbacks
repeated them on each implementation visit. Three configured re-asks allow four attempts per
visit. The current policy pays for another full gate on a new delivery attempt, but not after an
error of the forge on a commit the gate passed on
([delivery.md](delivery.md#what-is-tried-again)). Before a crash the old factory could commit the installation step and resume
at `check` with altered dependencies. Now an interrupted final command starts from the clean
installs. The last check and completion share a durable step. A crash after a remote effect
can repeat verification on recovery. Cancellation and a lost runner do not produce a pass.
An interrupted command's partial time is absent from `check.ran`.

There is **no cross-stage pass cache**. The benefit comes from deferring work. A dependency
directory, a task id, a stage name or a commit alone cannot establish validity. An opt-in
future cache would need a trusted record outside the worktree, a complete content snapshot
(including dirty, staged, untracked and relevant ignored inputs), definitions, config, exact
argv, cwd, toolchain, platform, permitted environment dependencies, lockfiles, installed
content and generated outputs. Unknown, secret-dependent, time-dependent or non-hermetic inputs
must force execution. Require expiration, explicit invalidation, output restoration and a
distinct reuse event referencing a successful execution and explaining the match. Show it
separately in the UI, review and PR.

### Reading the evidence

`ofs show <task> --times` ranks runtime checks by cumulative duration and lists worker commands
separately. With `--json`, follow `checks[].runs[].eventId` to the log and output. Compare
visit and attempt with the preceding review, rejection, gate answer or runner restart.
The timeline shows the checked commit for guarded delivery checks. Compare the full id to
`deliver.pushed.commit`. The PR test plan uses the runtime's evidence. The delivery check
includes installation time. Agent commands can overlap. A turn that **did not return** — cut,
failed, stopped, or dead with its runner — contributes none: it has no stored transcript. A turn
that is **still running** does: it is named as running with its time so far, and the commands its
runner has recorded are in the table, the ones it has not ended counted to the moment of the
report and marked `still running`. A command the permission policy refused is in no time at all.
Do not add their durations to task wall time. A long command is cut to one line, so quote it from
`--json` or `--times --wide`.
See [CLI timing](cli.md#where-a-tasks-time-went-ofs-show-task---times).

The study behind the policy (what was measured, the cost of seven changes, how to run it again, and the
experiments it proposed next) is in
[the history](history/verification-2026-12-20.md).
