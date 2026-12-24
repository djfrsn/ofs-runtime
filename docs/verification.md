# Verification in the OFS factory

This repository requires a clean full gate on **what lands**, including documentation and
visit-limit acceptance. A reviewer can reject a draft after a quick
checkpoint. The factory never treats a checkpoint as a pass of the full gate.

**Since 2026-12-24 this repository's own factory runs that gate at the landing, and a quick check at
the delivery** ([delivery.md](delivery.md#this-factorys-delivery-check), which also says what can stand for the
gate at a landing). Where this page speaks of
the full gate at delivery it describes the policy as it was studied, which is still the one for a
factory that does not land on its own check.

**Since decision 389 this repository's own factory also runs the whole gate after each
implementation turn**, on the implementer's installed packages, right after the checkpoint
(`npm run checkpoint && npm run check`). The gate takes about 45 s on the machine measured below.
A failure it finds after review costs another implementation visit, another review and another
delivery gate, and the old logs had 21 failed gates in 65. The rest of this page describes the
checkpoint-only policy as it was studied: its counts of full runs are one lower per implementation
submission than what this factory does now.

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
| Worker | On a new workspace install `ui` and `app`, then root. Keep dependencies for development. Reinstall the affected package after input or toolchain changes or missing, stale or damaged modules. Exercise affected paths and callers. Report focused commands. |
| Application | `npm run checkpoint` compares the worktree to the runtime's logged `OFS_TASK_BASE`, including earlier commits, staged and unstaged files, deleted names and untracked nonignored files. The script owns the path rules. |
| Factory | The implementer gets checkpoint failures in the same conversation. The reviewer reads machine evidence and the diff. The reporter cannot edit. A failed final check goes to a new implementation visit and another review. |
| Runtime | Run commands with the existing cleaned environment, timeout and cancellation rules. Persist results, rejections, repair context and visit counts. Keep project path rules out of execution code. |
| CI | Independently check every PR and every merge group, in parts that run side by side ([quality.md](quality.md#what-ci-runs)); a push to main runs the browser suite only, since the queue passed the same commit. Linux runs coverage, floor tests and UI. Windows runs its existing platform steps. npm download caches use all three lockfiles. |

Planning has no separate stage here. Reviewers consume the latest results per stage and name.
Earlier delivery results are history. Ship rework goes through the same path again.
The ship decision still controls human acceptance after delivery. A person merges.
No real-model tests were moved into CI or run in this study.

### Choosing feedback

| Paths, all relative to the task base | Checkpoint |
| --- | --- |
| Only `docs/` or `README.md` | Documentation contract tests, including links and registered diagnostics |
| Only `ui/src/` | UI production and test type checks |
| Only `app/src/` | The same for the control room's page (`app/`) |
| Only `src/` and `test/`, excluding `src/ui/` | Root type check |
| Shared server types, mixed areas, manifests, controls, no changes, missing or invalid base, unreadable diff | All three type checks |

The fallback broadens static feedback. It cannot reduce final testing. Use `npm test -- test/exec/times.test.ts`
or `npm --prefix ui test -- src/format.test.ts` for focused behavioural feedback.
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
installs UI dependencies first. In a fresh checkout the previous explicit UI install then
installed them again. With existing modules the old order could build against yesterday's UI
packages. Installing UI first fixes both, and `app/` is installed first for the same
reason. The final check uses all three lockfiles and clean installs,
even when the worker prepared the workspace. npm's download cache can survive these installs.
The UI gate builds its own output. Linux browser tests consume the validated page in
`dist/ui/app` from root preparation in the same job. Local `npm run test:browser` still builds.

A stage rejection formerly restarted both installs and the gate. Review and ship kickbacks
repeated them on each implementation visit. Three configured re-asks allow four attempts per
visit. The current policy pays for another full gate on a new delivery attempt, including a
forge retry. Before a crash the old factory could commit the installation step and resume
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
separately in the UI, review and PR. Reuse count and savings in this release are zero.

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

## Performance study

Measured on 2026-12-20, 30 logical CPUs, macOS arm64, Node 24.18.1, npm 11.16.0, Vitest 5.1.2,
local Chrome. Baseline `1e923b6`. Sequential runs in prepared checkouts, 10 root workers,
default isolation. The machine was shared. An extra baseline was aborted when even
`node -v` was killed. Later runs used a temporary, SHA-256-identical copy of that Node release.
No cause for the OS termination was established. The study used a POSIX symlink for the fake forge.
The PR retains main's subsequent independent Node copy (decision 386) and broader browser
viewport coverage. The timing comparisons below precede those upstream changes.

| Operation | Before | After |
| --- | ---: | ---: |
| Root Vitest, no coverage | 76.72 s loaded, 36.87 s quieter | 27.89, 27.42 s |
| Browser without build, 71 tests | 123.56 s | 50.96, 49.12, 52.94 s |
| Root build | 0.85 s | 1.04 s |
| `npm run check` after installation | 46.40 s | 44.29 s |
| Root Vitest with coverage inside gate | 33.88 s | 31.61 s |
| UI Vitest with coverage inside gate | 3.38 s | 3.15 s |
| Fresh explicit install pair including prepare | 6.94 s, three installs | 4.86 s, two installs |
| Clean pair with existing modules | 4.84 s | 5.20 s |

The browser reduction was 57–60%. Of 119.16 s in browser files, individual cases accounted
for 57.33 s. Fourteen files made 15 standard homes, plus a broken and a large home.
Each standard home ran three factories with repositories, databases and worktrees.
The existing server-test template now serves browser copies too. Each run builds one
small home, checkpoints SQLite and atomically publishes readiness. Each setup copies and
repaths its own databases, worktrees and ids. The one large case builds directly. Each file
retains its own server, browser and cleanup. Two files use the system clipboard and another
measures real latency. The original serial setting predates this split. Keep file execution
serial. Only the six independent axe theme/scheme cases overlap, with separate browser contexts
and screenshot names, capped at three and scaled down on small hosts. Accessibility fell from
33.05 s to 18.23 s, map from 9.95 to 2.92 s, smoke from 10.12 to 1.98 s. No wait or assertion
was relaxed. The live disconnect test still exercises real retry timing.

The quieter root comparison gives about 25% improvement. User + system CPU time fell
from 342.06 s to 277.71 s in the second runs. The first baseline overlapped two
other Vitest pools. Aggregate file time rose from 311 to 628 s and system CPU from 162 to
344 s. Vitest attributed 90% to tests, 5–6% to imports, 2–3% to transformation and 2% to setup.
First-run cache and scheduling effects were not isolated. The 40 s gap cannot be attributed
to transformation alone. Coverage in the baseline gate took 33.88 s under different load.
The slower warm files were improve/propose (13.55 s), proof/types (11.91 s), runtime/deliver-cases
(11.10 s) and proof/crash (10.89 s). The crash matrix alone took 9.49 s and the proposal
refusal case 6.40 s. Both test real boundary behaviour.

A separate launch trace of propose, types, deliver-cases and ui/large counted 1,846 Git
launches out of 2,002 direct launches. The four files started 519, 438, 397 and 648
processes respectively. In a paired run of the changed suite with only
the macOS Git selection varied, the system launcher took 35.71 s and the selected developer
tools' Git 29.24 s. The latter overlapped a focused run briefly. Tests use the selected Git
directly only when the system launcher would win. The worker cap stays. The remaining slow
files include 347 loader cases (8.89 s) and CLI subprocesses. The harness turn-limit
file took 3.91 s before and 3.78 s after. Its stalls exercise actual process supervision.
Keep real browser coverage of focus, layout, clipboard, streaming and accessibility. The
live tests took 7.04 s before and 3.34 s after fixture reuse. Put
new pure formatting and view-state permutations in component tests. Suites that manipulate HOME, process
markers and real Git state still require file isolation.

The standalone UI baseline including npm took 4.40 s. The two coverage rows above use
Vitest's own duration. The before gate used a baseline archive with a populated Git index.
An archive without an index cannot run all the controls and was excluded. Gate CPU time
(user + system) was 391.26 s before and 385.89 s after. Both gates passed with unchanged
coverage requirements and 19 existing skips. Root line coverage was 95.33% in each, UI
99.09%. Measurements span development snapshots, before the last delivery guard tests.
The small gate difference is within plausible load variation. No timing is a test assertion.

### Where verification used to run

| Activity | Previous flow | Current flow |
| --- | --- | --- |
| Request and planning | Prepare task worktree. No automatic tests. | Same |
| Implementer | Install if missing. Focused checks. Stage prompt prohibited full runs but repository instructions also asked for a final gate. | Explicit worker exception in repository instructions. Prepare once, run focused tests and explain the selection. |
| Implementation output | After each valid submission, separate clean install pair then full gate. Rejection went back to the same worker. | Scoped checkpoint on each submission. Its failures still go to that worker. |
| Review | Read checks and diff. A kickback meant paying for the entire gate again. | Read checkpoint and findings. Corrections repeat focused tests and the checkpoint. |
| Delivery | Read-only reporter, push and create or update PR. | Same reporter, clean installs and full gate before push. The pushed branch must match the checked commit. A failed check requests repair and review. |
| Ship | Accept or send back to implementation. Documents and control room bypass the human question. | Same. Every update still runs final verification. |
| External validation | CI per PR revision and push to main. | Same guarantees. Avoid the redundant UI install and second Linux CLI build. |

A read-only sample of local history found 27 tasks with a runtime check named `check`.
They recorded 65 install checks (950.6 s) and 65 gates (13,778.8 s), 21 of which failed.
Of the gates, 24 were on later visits and 16 on later attempts. The groups overlap.
These are 14,729.4 cumulative command seconds across different revisions and loads.
The sample excludes older policies with other check names. It cannot say which gates would
have caught a problem before review. The [dogfood record](dogfood.md) also describes 140
suite runs with six simultaneous tasks under an earlier prompt. The present worker policy
avoids asking agents to repeat runtime gates. Separate tasks can still saturate the host.

### Cost of seven changes

Two comparisons answer different questions. The first holds machine speed fixed within each
revision. The second measures actual waits on a shared host. Neither includes time waiting for
a model, a person or CI. An install is one npm ci invocation. A build is one root build
(including its nested UI build) or one standalone UI gate build. The counts omit builds of
fixtures inside tests. A full run includes the root and UI suites. Focused counts include
the docs checkpoint and exclude type checks. No local scenario ran the separate browser suite.

**Estimates from timed components.** Each row assumes one fresh workspace and serial commands.
The old worker's root install also prepared UI. Use the same measured 4.86 s bootstrap for
both policies to isolate the stage changes. Each old post-implementation verification costs
4.84 + 46.40 s. Each new final verification costs 5.20 + 44.29 s. Checkpoints cost 0.83 s
for docs, 0.90 s for UI, 0.47 s for runtime, 0.92 s for mixed files. Worker tests cost
0.30 s for risk, 0.42 s for UI formatting, 0.92 s for runtime timings and 3.52 + 0.42 s
for the factory and UI together. For a comparable interruption, suppose the root gate has
run for 10 s after installation on each version. Both repeat that partial work on resume.

| Change | Wait before → after (s) | Saved (s) | Installs | Builds | Focused runs | Full runs | Browser |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Documentation | 56.10 → 55.18 | 0.92 | 4 → 4 | 3 → 3 | 0 → 1 | 1 → 1 | 0 |
| Isolated risk fix | 56.40 → 55.12 | 1.28 | 4 → 4 | 3 → 3 | 1 → 1 | 1 → 1 | 0 |
| UI only | 56.52 → 55.67 | 0.85 | 4 → 4 | 3 → 3 | 1 → 1 | 1 → 1 | 0 |
| Runtime | 57.02 → 55.74 | 1.28 | 4 → 4 | 3 → 3 | 1 → 1 | 1 → 1 | 0 |
| Runtime and UI | 60.04 → 59.21 | 0.83 | 4 → 4 | 3 → 3 | 2 → 2 | 1 → 1 | 0 |
| Docs, two review kickbacks | 158.58 → 56.84 | 101.74 | 8 → 4 | 7 → 3 | 0 → 3 | 3 → 1 | 0 |
| Interrupted runtime gate | 67.02 → 70.94 | −3.92 | 4 → 6 | 3 → 4 | 1 → 1 | 1 + partial each | 0 |

The improvement is concentrated in rejected drafts, about 64% in the two-kickback model.
One-pass tasks still pay for worker setup and independent clean delivery. A restart costs
extra because installation is repeated. Finding a failure only after review may also cost
another reviewer turn. The 60–80% objective is unrealistic for ordinary one-pass changes
under a clean delivery requirement. Each PR revision additionally incurs independent Linux
and Windows jobs. Linux runs one gate and one browser suite, Windows its separate steps.
These jobs can overlap. The supplied Linux times (177 s gate, 156 s browser) are historical.
Neither platform was benchmarked here.

**Observed waits.** For six rows I ran the command sequence in separate fresh local clones.
Small representative edits (a note or a comment in the relevant module) selected the path.
These runs measure verification on a known passing tree, excluding implementation and review.
The interruption row executes the real prefix through pins, then restarts at installation.
It simulates the boundary without killing a test pool. The end-to-end resume regression
separately interrupts the executor, adds an untracked change and requires fresh review.
The kickback row is a scripted OFS task, including real commands and a local bare remote.

| Scenario | Worker setup (s) | Focused tests (s) | Checkpoints (s) | Partial delivery (s) | Clean delivery (s) | Total wait (s) | CPU (s) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Documentation | 4.52 | — | 0.72 | — | 51.22 | 56.47 | 382.0 |
| Isolated risk fix | 4.69 | 0.61 | 0.47 | — | 50.68 | 56.44 | 387.1 |
| UI only | 4.38 | 0.41 | 0.85 | — | 80.83 | 86.47 | 579.0 |
| Runtime | 8.00 | 1.37 | 0.54 | — | 49.75 | 59.65 | 386.4 |
| Runtime and UI | 4.34 | 5.37 | 1.18 | — | 49.62 | 60.51 | 384.2 |
| Docs, two review kickbacks | 5.06 | — | 1.71 | — | 59.71 | 66.47 | 456.2 |
| Interrupted runtime gate | 4.57 | 1.21 | 0.48 | 8.59 | 49.40 | 64.25 | 400.0 |

The execution counts are the after columns above. Wall time is the sum of synchronous waits
before rounding. CPU sums user and system seconds of child processes including local commits.
For the scripted task it covers the whole benchmark command including setup. Threads and child
processes run concurrently. The 80.83 s UI delivery alone spent 58.42 s in root Vitest.
Individual differences between these rows cannot be assigned to the changed paths.

In the scripted run, three real docs checkpoints took 791, 452 and 462 ms. There was exactly
one full gate. Logged checks took 61.416 s in a 67.668 s task (first to last event). Including
5.058 s of worker setup, verification took 98.2% of this artificial task. The whole process
took 70.96 s at starting load averages of 18.41, 12.65 and 9.31. A real agent takes time
to reason, so that percentage should not be projected onto live tasks.

A second replay with the final branch guard and regression tests passed at load averages
of 12.18, 12.76 and 11.10. Preparation took 4.533 s, the three checkpoints took 1.726 s
combined, and clean delivery took 53.621 s. That is **59.880 s of verification in 60.883 s**
between task events, with 63.31 s elapsed and 419.24 CPU seconds for the benchmark command.
Both runs reached the local forge only after one successful full gate.

### Reproduction

Use two trusted disposable Git checkouts, one at the baseline and one at the candidate.
Record CPU count, load, Node and npm versions, browser channel, cache state and competing
pools. Time each command with `/usr/bin/time -p` on macOS. Use separate report names per run.
Run prepared suites twice without flushing system caches. Use the original installation
order for the baseline install comparison and UI first for the candidate. Exclude the
browser build by running it explicitly.

```sh
npm ci --no-audit --no-fund --prefix ui
npm ci --no-audit --no-fund
node_modules/.bin/vitest run --reporter=default --reporter=json --outputFile.json=/tmp/root.json
npm --prefix ui test
npm run build
node_modules/.bin/vitest run --config vitest.browser.config.ts --reporter=default --reporter=json --outputFile.json=/tmp/browser.json
npm run check
OFS_SPAWN_LOG=/tmp/ofs-spawns.tsv node_modules/.bin/vitest run test/improve/propose.test.ts test/proof/types.test.ts test/runtime/deliver-cases.test.ts test/ui/large.test.ts
node scripts/spawn-report.mjs /tmp/ofs-spawns.tsv
```

Rank file times from the default reporter and case durations from JSON. For each path
sample start in a new clone, install both packages as above, then add the note or append a
comment to the named file. Use these commands after the edit.

| Scenario | Files | Focused command before checkpoint |
| --- | --- | --- |
| Docs | `docs/note.md` | None |
| Bug | `src/review/risk.ts` | `npm test -- test/review/risk.test.ts` |
| UI | `ui/src/format.ts` | `npm --prefix ui test -- src/format.test.ts` |
| Runtime and interruption | `src/exec/times.ts` | `npm test -- test/exec/times.test.ts` |
| Cross-cutting | Both UI and runtime files | `npm test -- test/runtime/own-factory.test.ts` and the UI command |

Run `OFS_TASK_BASE=$(git rev-parse HEAD) npm run checkpoint`, commit in the disposable clone,
repeat the installation pair and run `npm run check`. For the interruption sample insert an
extra pair and `npm run typecheck && npm run format:check && npm run pins` before that final pair.

On POSIX, build the committed candidate and run `npm run task-overhead -- --verify` for the
two-kickback case. This clones HEAD and runs real package scripts, with possible registry
access. Use a trusted checkout. The scripted workers and fake forge require no model or
GitHub credentials. Without `--verify` the benchmark substitutes trivial checks.

### Next experiments in priority order

1. **Limit concurrent heavy checks per machine** (runtime, medium complexity). Try a single
   shared slot for full gates with cancellation, recovery of abandoned slots and separate
   queue-time events. Compare throughput and p95 task time at one, two and six concurrent
   tasks. The observed 37–77 s range suggests tens of seconds at stake under contention.
2. **Reduce repeated repository setup** (application, medium). Trace the slow loader and
   proposal cases separately. Copy immutable seeds for equivalent setup and preserve real
   crash, Git and refusal paths. The loader file alone occupied almost nine worker seconds.
   A shorter file only helps elapsed time when it delays completion.
3. **Measure CI fixture and browser costs** (CI and application, medium). Record Chromium
   launch, large fixture and axe times on the actual runner. Trial separate workers for
   independent files while serializing clipboard and load tests. The local browser budget
   remaining is about 50 s. Check flake rates and memory before enabling sharding.
4. **Prepare dependencies from verified immutable inputs** (application and runtime, high).
   Trial materialization into a new directory with content validation, rebuilding native
   and generated outputs and falling back to clean installs. At most about five local
   seconds per pair before validation overhead. Keep independent clean CI.
5. **Evaluate narrow evidence reuse only with measured demand** (runtime, high). Count
   identical, hermetic checks first. Saving a subsecond checkpoint rarely justifies hashing
   a whole tree. Add start and interruption events for incomplete commands before estimating
   avoided time. Keep exploratory real-agent validation opt-in on separately budgeted
   scheduled runs, outside the deterministic gate.
