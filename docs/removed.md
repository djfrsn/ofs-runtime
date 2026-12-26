# What was removed

One row for each thing taken out of the runtime from 2026-12-25 on, so that it can be found and
brought back.

## Settings and commands nobody used

Each row is a commit of its own that removes only that thing. The landing makes one commit of a
task, so these commits are in the branch `kept/removals-2026-12-25` of the forge and not in the
history of `main`. To bring one back, on a branch from `main`:

```sh
git fetch origin kept/removals-2026-12-25
git revert <commit>
```

A removed setting is accepted for one version with a warning that it does nothing, and an old
spelling of a command works for one version and says what to write.

| What | When | Commit | How to bring it back |
| --- | --- | --- | --- |
| `limits.work.size`: the learned size of the work pool (`src/runtime/work-size.ts`), its trials, its text in `ofs pool` and `--learn` of the bench. The size is `limits.work.units`, or one unit a core | 2026-12-25 | `1fe8a6c37c5c31d0523f604102eaf4001c715f45` | `git revert` the commit |
| `triggers.keepDays` and `triggers.keepPolls`: a poll's record is kept 30 days, and the last 50 polls of each automation whatever their age | 2026-12-25 | `25404e138802cdddf6447ef614adfb0133b8e98c` | `git revert` the commit. For another value alone: `POLL_KEEP` in `src/exec/poll-types.ts` |
| `gateNotes.staleMinutes`: a note on a gate is stale after 30 minutes | 2026-12-25 | `5d4ce62599f3b6565424b3c59feb68e15055c867` | `git revert` the commit. For another value alone: `NOTE_STALE_MINUTES` in `src/exec/gate-note-types.ts` |
| `x-ofs.autonomy.mode`: its one value was `shadow` | 2026-12-25 | `4b846a96050f8be8f2df7ae584097b666fca52d6` | `git revert` the commit, when there is a second mode |
| `ofs doctor --no-sessions`: write `ofs doctor --offline` | 2026-12-25 | `1ca9089cab2db7c3fcb2f94d06192222ef574c8d` | `git revert` the commit |
| `ofs score --ignore-sampling`: a task a person names is always scored | 2026-12-25 | `b021dfd902611a201061726d6fac59a512f90f6b` | `git revert` the commit, and write `[--ignore-sampling]` in the heading of `ofs score` in `docs/cli.md`. `ofs score <task>` then leaves out what `samplingRate` leaves out |
| `ofs score --task <task>`: write `ofs score <task>`, with the task's id where its key is a subcommand | 2026-12-25 | `cbdc3b4c436b835e625250fa9ed1f8cab255c02a` | `git revert` the commit, and write `[task] [--task <task>]` for `<task>` in the heading of `ofs score` in `docs/cli.md` |
| `ofs take`: write `ofs note <task> --kind take --branch <name>` | 2026-12-25 | `3308a1a2b266f77e2d98b455c15e7e5f9b649e94` | `git revert` the commit |
| `ofs correct-models`: run `node scripts/correct-models.mjs <file>` in a checkout | 2026-12-25 | `91ab149d9b7d536b87b8f1094184d0f403cb2c4a` | `git revert` the commit |

## The stop on changed factory files

The rows below are parts of one mechanism, taken out by the change that replaced it, and they landed
as one commit. Reverting it brings all of them back and takes away tasks that run on their own
files. The column gives a command that prints the commit.

| What | When | Commit | How to bring it back |
| --- | --- | --- | --- |
| The stop of a task whose factory's files changed (`checkFactoryDigest`, `FactoryChangedError`, the hold `factory-changed`, the event `factory.changed`) | 2026-12-25 | `git log --diff-filter=D --oneline -- src/exec/closing.ts` | Revert the commit. By hand: compare the digest of the files with the task's before a run, in `Executor.run` |
| The walk that asked whether only closing work was left (`src/exec/closing.ts`) and the event `factory.continued` | 2026-12-25 | the same | Revert the commit; it has a use only together with the stop above |
| The second executor, built from the copy for closing work under changed files | 2026-12-25 | the same | Revert the commit. Every executor is now built from the copy |
| The refusal of a kept build that was older than the files (`StaleBuildError`) and the second read of the files before a run | 2026-12-25 | the same | Revert the commit |
| `finally.not_run`, written when an end's steps could not be run under changed files | 2026-12-25 | the same | Revert the commit. The event is still read |
| Recording a digest late for a task from before 0.2.3 (`factory.digest_recorded`) | 2026-12-25 | the same | Revert the commit. Such a task, when unfinished, is now refused, with a message that tells a person to cancel it and run the request again |
| The limits on the time of tests (`totalSeconds` and `fileSeconds` of `quality/pins/time.json`), `node quality/time.ts ask` and `lower`, and the issues that asked for a faster file or suite | 2026-12-25 | `git log --diff-filter=D --oneline -- quality/time-ask.ts` | Revert the commit. It also takes away the weekly measurement that replaced them (`factory/checking/`) |

## Page code that no page shows

Each row is a commit of its own that removes only that thing. These commits are in the branch
`kept/removals-page-code` of the forge and not in the history of `main`. To bring one back, on a
branch from `main`:

```sh
git fetch origin kept/removals-page-code
git revert <commit>
```

The last two had left `main` in one commit with other things (pull request 430). The branch first
puts them back, fitted to the code of 2026-12-25, and then removes each alone. Neither is
back: on 2026-12-26 both reverts were only tried, on a copy of `main`. They had conflicts only in
`docs/design/language.md` and `docs/ui.md`, and the page built. Paths of the page are under `app/src/`.

| What | When | Commit | How to bring it back |
| --- | --- | --- | --- |
| The parts for an autonomy policy that no page drew: what it said of a gate (`kit/assessment.*`), its record and its settings (`kit/policy.*`, `kit/policy-settings.tsx`), with the page's reading of them (`pages/settings/autonomy-read.ts`, `autonomy-view.tsx`, `seed-autonomy.ts`) and the shape of a read that no server answered (`src/ui/server/api/autonomy-types.ts`) | 2026-12-25 | `f909d0a115c75932613fc5d0bb593b3b63505fa4` | `git revert` the commit |
| The proof page of slice 0 (`/workbench/proof`: `app.tsx`, `chart.tsx`, `code.tsx`, `live-value.tsx`, `long-list.tsx`, `overlays.tsx`, `palette.tsx`, `styles.css`) and its tests | 2026-12-25 | `044b01528ed906f788bcdb60f9cab99ba511114e` | `git revert` the commit of the next row, which has the package cmdk, then this one, then `npm ci --prefix app` |
| `CommandList` of the kit (`kit/command-list.*`), a list to go somewhere by typing a part of its name, and the package cmdk | 2026-12-25 | `2144a947554a90cfd6fdb50110010469f7f67013` | `git revert` the commit, then `npm ci --prefix app` |

## Server routes no page asked for

They left `main` in one commit with other things (pull request 430), so it is not one to revert.

| What | When | Commit | How to bring it back |
| --- | --- | --- | --- |
| `GET /api/inbox/count`, `GET /api/factory` without an id, `GET /api/factory/<id>/triggers` with its `/<automation>`, and `GET /api/blob/<factory>/<sha>` (D-unused-2) | 2026-12-25 | `1e47e46da6c401072a16d8b42333c78eabea56a4` | By hand, from what `git show <commit> -- src/ui/server test/ui` took out: the route in its file of `src/ui/server/api/`, the type of its answer in `src/ui/server/api-types.ts`, and its test. The blob route also needs its line in `src/ui/server/routes.ts` |

## Options that never did anything

The column gives the commit in the history of `main`, or a command that prints it.

| What | When | Commit | How to bring it back |
| --- | --- | --- | --- |
| `adapters.<name>.capabilities.hooks` in the machine's config: it silenced the refusal of a worker with `hooks`, and no hook was run. The key is accepted for one version with a warning | 2026-12-25 | `git log -1 --oneline -S'caps?.hooks' -- src/harness/adapters.ts` | Revert the commit, when the runtime runs hooks |
| `ofs ui --host <address>`, from the help and the documents: `ofs ui` listens on this machine only. For a network write `ofs start --serve --host <address>` | 2026-12-25 | `25a6bed30e62fa7be71ec7bbb6ee81f95a5d05d5` | Take `.hideHelp()` from the option in `src/cli/commands/ui.ts`. The commit holds other changes too |
| `ofs ui --next`, from the help and the documents: write `ofs ui` | 2026-12-25 | `25a6bed30e62fa7be71ec7bbb6ee81f95a5d05d5` | As for `--host` |
| `ofs ui --classic`, from the help and the documents: write `ofs ui`. The page it opened was removed before, by `7b8bbc8051108229a933567d2009e8b98214c5e3` | 2026-12-25 | `25a6bed30e62fa7be71ec7bbb6ee81f95a5d05d5` | It has a use only with the page, which is in the history before that earlier commit |

## Second ways to choose the agent program

The column "Commit" gives a command that prints the commit.

| What | When | Commit | How to bring it back |
| --- | --- | --- | --- |
| `OFS_DEFAULT_HARNESS` and `OFS_USE_OPENCODE`, as ways to choose an agent program. Write the agent first in `OFS_HARNESSES`; `OFS_OPENCODE_MODEL` alone sets OpenCode up. Both old variables work for one version, and `ofs doctor` prints what to write | 2026-12-25 | `git log --diff-filter=A --oneline -- src/harness/old-variables.ts` | Revert the commit |

## Second spellings

One thing has one name. Each old name still does the same: an option for as long as nobody removes it,
without a word and outside the help; a role for one version, with a warning that says what to write.
All rows landed as one commit. The column gives a command that prints it.

| What | When | Commit | How to bring it back |
| --- | --- | --- | --- |
| `x-ofs.role` of a worker: write `x-role` | 2026-12-25 | `git log --diff-filter=A --oneline -- test/runtime/one-spelling.test.ts` | Take the case of `x-ofs.role` out of `checkOldRole` in `src/review/validate.ts` |
| The role name `worker`, as `x-role: worker` and as `roles.worker` in the machine's config: write `implementer` | 2026-12-25 | `git log --diff-filter=A --oneline -- test/runtime/one-spelling.test.ts` | Take the other case out of `checkOldRole`, and `oldNames` out of `rolesAsRead` in `src/registry/old-names.ts` |
| `ofs bench reviewers --config` and `--repeat`: write `--configuration` and `--trials` | 2026-12-25 | `git log --diff-filter=A --oneline -- test/runtime/one-spelling.test.ts` | Turn the names round in `src/cli/commands/bench-reviewers.ts` |
| `ofs clean --finished`: write `--all` | 2026-12-25 | `git log --diff-filter=A --oneline -- test/runtime/one-spelling.test.ts` | Turn the names round in `src/cli/commands/clean.ts` |
| `--reason` of `ofs cancel`, `ofs reopen`, `ofs mark`, `ofs improve dismiss`, `ofs bench accept` and `ofs bench leave-out`: write `--note` | 2026-12-25 | `git log --diff-filter=A --oneline -- test/runtime/one-spelling.test.ts` | Turn the names round in the command's file in `src/cli/commands/` |
| `ofs gate note --text`: write `--note` | 2026-12-25 | `git log --diff-filter=A --oneline -- test/runtime/one-spelling.test.ts` | Turn the names round in `src/cli/commands/gate.ts` |
