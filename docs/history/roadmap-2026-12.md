# The roadmap as it stood on 2026-12-25

> **History.** The whole roadmap before the parts that are built left it, copied on 2026-12-25 so
> that every item and decision it numbers (E1, O3, patch 0.2.5) can still be read. Most of the patches below are
> built: [`status.md`](../status.md) says in which version. What is not built is in
> [`roadmap.md`](../roadmap.md), under the same names. "Open", "left" and "not built" below are the
> words of the day they were written.

This is a proposal; the owner decides. The owner has decided the order of versions: the work of
[issue 1](https://github.com/gigabrain-os/ofs-runtime/issues/1) ships first, in patch releases of 0.2
(0.2.2 onward), and 0.3 then holds what remains of what was built. The split into patches and
slices below is a proposal. Three things that are not in the issue are proposed as patches too:
what happens when tasks meet on the same files (0.2.6, among the issue's patches), follow-ups, a
thread a person writes into (0.2.10 and 0.2.11), and a policy that says when no person is needed
(0.2.12 and 0.2.13).

Code locations refer to `v0.2.1` (commit `0159d3e`) and name a file and a symbol, not a line,
because the source was reformatted after that tag (see "In flight").
[`status.md`](../status.md) says what each version holds and what was run for it.

## What remains

One list of everything known to be missing, weak or unverified. Each item says where it comes
from. "Code" means the gap was confirmed by reading the code at `v0.2.1`, at the location given;
the other items are taken from the document named.
Control-room items say whether they concern the **server** (routes, numbers; kept) or the **page**
(to be rebuilt, see "In flight").

### Enforcement: where the code does less than the documents say

- **E1. Base commit: done for proofs, the review diff, the risk tier and `stage.started`; other
  manifest fields are still open.** The runtime logs each repository's base, folder and branch in
  a `workspace.prepared` event when it first prepares the workspace, before any agent turn
  (`src/exec/workspace-record.ts`). Proof collection, the review diff, the risk tier and
  `stage.started` take the base from the log; the evidence sheet already read it from the proof
  events. `.ofs-workspace.json` must agree: a missing, unreadable or disagreeing file is an error
  that names the task folder, not "no repositories" (decisions 235, 236). A task
  started by an older version takes the base of its first `stage.started`; one with several
  repositories is refused (237). The runtime's commit now uses the worktrees `prepare`
  returned, not the manifest's folders, and a logged worktree that is gone is an error for the
  review diff. What is still open: the agent controls its worktree's HEAD and git config (`git
  replace`, a moved branch, a changed `.git` file), which decides the head commit and what git
  shows as the diff; a manifest error in a review stage stops the run but does not fail the task,
  so every later `run` stops the same way; `ofs clean` uses the manifest's `checkout` and
  `branch`; the task listings (`ofs status`, the page's API, the "see the result" hint) still
  show the manifest's base; and an agent that can write the state store can change the log
  itself. Source: code.
- **E2. Done in 0.2.2.** A check declared on a stage that holds nested stages was silently
  skipped: only a leaf stage reaches the checks step, and a wrapper stage ends with its gates.
  `ofs validate` now refuses it (`x-ofs/checks-on-scope-stage`, `src/resolve/check.ts`). The
  other two settings on the same path were already refused on a nested scope before this change
  (`x-ofs.review` as `x-ofs/invalid-review`, `x-ofs.evidence` and `x-ofs.proofPlan` as
  `proof/invalid-evidence-stage` and `proof/invalid-plan-gate`). Nothing is open. Source: code.
- **E3. Done.** A check and an `openIf` command (0.2.2), a proof command and the checks of a
  benchmark task get a cleaned environment: a fixed list of what a shell and the common tools
  need (`src/exec/command-env.ts`), the names the machine config passes through
  (`commands.env.pass`), and what the runtime sets for the command itself. A proof command also
  never gets the agents' four model credentials, even when `commands.env.pass` names one
  (decision 238). `ofs bench` used to hand the runtime's whole environment to a trial as
  the "extra" environment, which wins over the rule; it now hands the rule instead (239). `ofs doctor`
  prints the names. Not under the rule, on purpose: the runtime's own `git` commands (worktrees,
  checkouts, fetching components), a reviewer benchmark's fixture generator, the program that
  opens the evidence sheet or the control room, the runner that the MCP server starts,
  and agent processes (`src/harness/env.ts`). None of them is a command a factory or an agent
  writes. Source: code.
- **E4. The rules that keep agents away from the human-only commands and the state folder match
  spellings only.** They are regular expressions over the command text and a check of the paths a
  request names (`src/harness/permissions.ts` and `src/harness/permissions-state.ts`, in a default
  policy that allows any command not denied). What the default policy now denies (decisions
  240 to 242): `ofs cancel`, `ofs retry` and the forms of `ofs improve` that change
  state, as a command word, through `npx`, `npm exec`, `node …/cli/main.js` and with quotes
  around the words (and text that is not a command but holds `ofs retry`, as a known
  over-refusal); text that reads `$OFS_HOME`, or sets, reads or clears
  `OFS_HUMAN_NON_INTERACTIVE` or `OFS_AGENT_SESSION` (setting `OFS_HOME=` to a scratch home stays
  allowed; to the real home it is caught by the path rule) (so `env -u OFS_AGENT_SESSION npm run check` is denied now); `$HOME/.ofs`
  and the home's layout written relative to it; and a file tool or a command that names an
  absolute path inside `$OFS_HOME` or `~/.ofs` other than the session's folder (the task's
  workspace lives inside the home). The tests
  (`test/harness/permissions-state.test.ts`) list each covered spelling, and the ones that are
  not covered as documented gaps: a script file, a variable, an `eval`, a word split by quotes
  (`ofs can""cel`), a line continuation, a glob (`~/.of?/`), `cd ~ && ls .ofs`, `find / -name
  state.db`, a relative path out of the workspace (`cat ../.ofs-workspace.json`, which E1 is
  about), and an `ofs improve` whose other text holds ` --report`. Without a terminal, a
  process that sets `OFS_HUMAN_NON_INTERACTIVE=1` and removes the agent markers is still accepted
  (`src/cli/shared.ts`); the policy now refuses an agent's command that names the variable, not a
  script that sets it. Codex and OpenCode send no permission request, so none of this applies to
  them. The README says the guard is not a security boundary. Sources: code; README "Known
  limits"; [`dogfood.md`](../dogfood.md) "Open".
- **E5. A task leaves a gate on the strength of a table row.** Closed as far as a tool that runs
  as the user's OS user can close it (decision 254). `ofs verify <task>` reports a gate row
  that says `answered`, or holds an answer, with no `gate.answered` event for it, and the other
  differences between the rows and the log. The executor now runs the same comparison for the
  gate before a task leaves it (`stepWait` calls `reopenUnverifiedGate`,
  `src/exec/gate-check.ts`, which uses `verifyGateAnswer` of `src/exec/verify.ts`): a row with no
  event for this opening of the gate, a row whose answer is not the event's, or a log that does
  not rebuild keeps the task where it is. The gate is opened
  again (`gate.reopened`), `ofs show`, `ofs tasks` and the control room's API say why, and a
  person recovers with `ofs answer` ([`execution.md`](../execution.md#a-gates-answer-comes-from-the-log)).
  Not stopped: a process of the same OS user that appends a `gate.answered` event to the log
  itself, and a task row whose position or status is written past the gate (`ofs verify` reports
  it). Source: code.
- **E6. A task can be steered past its controls.** The repository's own `ship` gate decides with
  `origin/HEAD` read in the agent's worktree (`factory/factory.yaml`, the `openIf` of `ship`),
  which the agent can change. The MCP tool `start_task` takes a `stage` and starts the task there,
  after the checks and the review if it names a later stage (`src/mcp/tools.ts`; `entryStage` in
  `src/exec/executor.ts`). Source: code.
- **E7. A task's rules can change while it runs.** Detected now (decisions 256 to
  259). A runner keeps a build of a factory while the factory has a task in flight, and each
  run reads the files again and runs on a build of them (`src/runtime/runtime.ts`, `use`; decision
  260), so a kept build never stops a task; every new process (a resume after a gate, a
  crash) reads the files again. `task.created` now records a
  digest of the resolved factory (`src/exec/factory-digest.ts`), and a run that finds the factory's
  files with another digest does not continue the task: it logs `factory.changed` once per new digest
  and stops until a person runs `ofs accept <task>` or `ofs accept --all`
  ([`execution.md`](../execution.md#the-factory-a-task-runs-under)). A task created before has its
  digest recorded late by its first run. Not covered: files the factory only names by path
  (check scripts, hooks, skills), and a process of the same OS user that appends
  `factory.accepted` to the log itself. Source: code.
- **E8. Smaller.** The tamper flag covers `test` proofs only and does not fail the stage
  (decision 48; the README says "flagged", which is true). A reviewer runs in the author's worktree
  (`src/exec/executor.ts`, the turn's `cwd`); whether it can read the author's own agent transcript
  files was not checked. The risk tests do not cover a model tier below a declared tier
  (`test/review/risk.test.ts`): the code was not seen to be wrong there, only untested. A malformed
  `%` in a blob address gives 500 (`src/ui/server/api/blobs.ts`, `decodeURIComponent`). Source:
  code.
- **E9. Permissions depend on the agent asking.** Codex and OpenCode sent no permission request in
  any run, so only their own sandbox limited them. The `codex` preset now says so
  (`permissionRequests: false`), so `ofs validate` and `ofs doctor` warn with
  `harness/permissions-not-enforced` for every worker that can run on it, a role's review
  candidates included (289); the OpenCode preset still declares `true`, which no run has
  shown. Sources: README "Known limits"; status M4b.
- **E10. The agent's CLI saves a large tool output outside the task workspace, and the policy then
  denies the agent's own read of it.** Allowing it widens a permission, which is the owner's
  decision. Source: [`dogfood.md`](../dogfood.md) "Open".

### Cost accounting

- **C1. A turn cut at the turn limit is in no number.** It reports no cost and no tokens, and the
  "not reported" count leaves it out, because that count is of turns that returned. In the dogfood
  record six such turns, about three hours of the implementer's work, are missing from 295.92 USD.
  Every cost sum is a lower bound and does not say so. Source: [`dogfood.md`](../dogfood.md) "Open".
- **C2. A turn's limits are a factory setting, not a machine one.** A turn is no longer cut for
  being long: it is cut after `x-ofs.turn.stallSeconds` of silence (default 1800), and at
  `x-ofs.turn.maxSeconds` when a factory sets one, per stage or per factory
  (`src/harness/turn-watch.ts`). What is still open: `$OFS_HOME/config.yaml` cannot change
  either limit, so a machine whose agents are slower (or whose owner wants a tighter one) needs
  an edit to the factory, which is shared in git; and no number in the Numbers view yet says how
  often turns were cut (see C1). Source: code.
- **C3. Codex reports no cost.** All 28 review turns of the dogfood record are "not reported".
  Source: [`dogfood.md`](../dogfood.md).
- **C4. Review rounds are expensive.** An adversarial reviewer finds one to three new things each
  round, and each round is a full implementer pass. Eased by a prompt change, not solved. Source:
  [`dogfood.md`](../dogfood.md) "Open". Needs a design.

### First use on another machine

- **F1. Sign-in is checked, but only against a mock agent.** `ofs doctor` now opens one session
  per adapter a registered factory or a role mapping would use, with no prompt, and reports
  "signed in and usable" with the number of models, or the agent's own error (`--no-sessions`
  skips it; decisions 229, 230). The gateway defect is fixed: `ANTHROPIC_BASE_URL` and
  `ANTHROPIC_AUTH_TOKEN` are kept or removed together (decision 228), and
  [`harness.md`](../harness.md) "Signing in" lists each case with its exact config. What is still
  open: the real runs were still not made. Every real run used the machine's existing Claude Code
  sign-in; a setup token, an API key (`stripEnv: false`) and a gateway are each marked "not run",
  and the sign-in check itself is tested on the mock agent only — what a real agent answers when
  nobody is signed in to it has not been seen. Sources: status "Not run"; code.
- **F2. A checkout mapping is replaced with a word.** `ofs checkout` and
  `ofs register --checkout` now warn when they replace a mapping that points elsewhere and a
  registered factory declares that repository, naming the factory and both folders, and replace
  it anyway (decision 231). What is still open: nothing refuses the replacement, and a run that
  is in flight on the old folder is not noticed. Source: code.
- **F3. Where the state lives is printed.** `ofs doctor` says which `$OFS_HOME` it read and
  whether the variable or the default chose it, as its first line, and the README names
  `OFS_HOME` where it first mentions what the runtime writes (decision 232). What is still open:
  no command moves an existing home, and a factory registered under one `OFS_HOME` is invisible
  under another. Source: code; README.
- **F4. Moving an example onto one's own repository has no guide.** And a benchmark task whose
  `startingRepoRefs` names a repository the factory does not declare passes validation
  (`src/measure/suite.ts` checks the form only); the trial then fails at setup if that repository
  has no checkout (`src/measure/trial-workspace.ts`). Source: code.
- **F5. `npm link`, the main install path in the README, was never run.** The README also offers
  `node dist/cli/main.js` and `npx`; the plugin needs `ofs` on `PATH`. Source: status "Not run".
- **F6. The README and `docs/cli.md` are not checked against the code.** Four statements were
  found wrong while this list was made and were corrected with it: a gate in the README's factory
  example had no `outputs`, which the vendored schema requires; "Your checkout is never touched"
  (its `.git` gains the task branch and a worktree entry); "Everything it writes is under
  `$OFS_HOME`"; and "a gate with a human answer" for runs whose gate was answered by test code.
  No test validates the README's examples, so the next such error will also be found by a reader.
  Source: code and documents.
- **F7. `permission.decided` records no path** (`src/exec/events/turn.ts`: tool, kind, command), so the
  log cannot show that a read was inside the workspace; the tool's title sometimes holds it
  (decision 166). Source: code.
- **F8. Small.** `ofs bench` exits 1 for an unknown factory (`src/cli/commands/bench.ts`,
  `withFactory`), where the exit-code table of `docs/cli.md` says 2. [`ui.md`](../ui.md) lists none
  of the server's data routes (only the sheet's). A renamed factory is refused until it is
  registered again (`src/runtime/runtime.ts`, `build`); whether the old state folder stays behind
  was not checked. Source: code.
- **F9. Windows runs the deterministic tests; no real-model run was made on Linux or Windows.**
  CI runs the deterministic gate on Linux and on `windows-latest` (the `test-windows` job of
  `.github/workflows/ci.yml`): type check, format check, lint pins, tests, the gate's floor,
  build, and the page's own check and build. The coverage floor and the browser tests run on
  Linux only. The first Windows run failed 84 tests in 40 of 89 files. The last one
  (run 50467631547) passes 1374 tests of 1384 in 132 files of 133; 10 are skipped:
  - 3 skipped on every machine: the Warp compatibility suite (2, needs a clone) and one rule
    fixture marked `skip`.
  - 7 skipped on Windows: `chmod` cannot take read access away (`test/ui/page.test.ts`, the
    unreadable outputs file in `test/exec/command-stage.test.ts`,
    `test/exec/command-outputs-file.test.ts`); the 2 tests of the commands `ofs improve` prints
    (`test/improve/propose.test.ts`, below); and 2 that need a shell this machine lacks, while
    the runner has all five (`test/exec/command-stage.test.ts`,
    `test/runtime/command-factory.test.ts`).

  What was fixed: the decisions 252 and 253; stores closed before a temp home is
  removed; one path separator in comparisons; `file:` sources read with `node:url`; the quality
  scripts starting their tools through node and reading CRLF output; command stages started in
  each named shell (`-EncodedCommand` for PowerShell, verbatim `/d /s /c` for `cmd`, Git for
  Windows' `sh` and `bash`, never WSL's: [`execution.md`](../execution.md)); a timed-out check or
  command stopped with `taskkill /t /f`; the tests' check and proof commands written as `node -e`
  so that `cmd.exe` runs them as `sh` does. Each of the five shells runs in
  `test/exec/command-shells.test.ts` on the runner, a timeout included.

  Open:
  - (1) Checks, `openIf` and proof commands run through the machine's shell, `cmd.exe` on
    Windows: a factory whose checks are written for `sh` does not run there. They have no
    `shell` setting yet.
  - (2) Stopping a process tree. `taskkill /pid <pid> /t /f` walks the parent-process tree and
    misses a process whose parent already exited; a job object with kill-on-close would catch
    every descendant but needs native code or a helper program. An agent has such a program
    (`src/harness/agent-watch-windows.ts`); a check or a command has not.
  - (3) The commands `ofs improve` prints for a person to paste are quoted for a POSIX shell
    (`shellQuote` in `src/improve/propose.ts`): a path with a backslash gets single quotes,
    which `cmd.exe` does not strip and PowerShell reads without the `'\''` escape. Whose shell
    they are for is open.
  - (4) Line endings. Git for Windows' system configuration sets `core.autocrlf=true`, and the
    runtime's own git calls do not pin it, so on such a machine the clean checkout a proof runs
    in holds CRLF where the commit holds LF: an artifact proof's sha256 then differs from the
    one computed elsewhere, and `ofs improve`'s worktree differs from the committed factory. The
    tests pin it in their throwaway home (253); the runtime needs a choice (pin
    `core.autocrlf=false` in its checkouts, or digest the committed blob).
  - (5) One form for a path: `realPath` returns the long form git prints (252), while
    `src/exec/home.ts`, `src/harness/permissions.ts`, `src/harness/models.ts` and the `ui`
    server still use the JavaScript `realpathSync`, which keeps an 8.3 short name; no test fails
    on it.
  - (6) No real-model run, no control room in a browser, and no person has used the runtime on
    Windows. Sources: README; status; the job's logs.
- **F10. Shared components:** withdrawn releases and a lock file are not implemented. Sources:
  decision 28; README.

### Control room

- **U1. An owner away from the machine can neither see the page nor answer a gate.** The page is
  loopback-only and read-only by design; answers need a terminal on the machine. In the dogfood
  record this led to every gate being answered by an agent. The owner's direction: the page is
  reached from other devices as a hosted page, with the control room on the machine exposed
  through a Cloudflare tunnel. Not designed yet: who may open that address (the tunnel must sit
  behind a sign-in of its own before anything is exposed), what the page shows to such a visitor,
  and how an answer given there is told apart from one an agent on the machine could send. Until
  that design exists the page stays loopback-only. Source: [`dogfood.md`](../dogfood.md) "Open"; the
  owner.
- **U2. The map lists the reviewer candidates in tie-break order** and does not say which one a
  given author gets. Page. Source: [`dogfood.md`](../dogfood.md) "Open".
- **U3. What the page could not show:** several reviews of one task side by side; that a task has
  finished, to someone not looking (a notification is outside this version). Page. Source:
  [`dogfood.md`](../dogfood.md).
- **U4. Planned for M6b and not found:** a small map of the path a task took, on the task page
  (not on the task page, [`ui/task.md`](../ui/task.md)). Page. Source: the milestone's plan;
  code.
- **U5. A browser-test fixture folder stays under `/tmp`** when a run is killed. Tests. Source:
  [`dogfood.md`](../dogfood.md) "Open".
- **U6. CI is invisible in the control room.** `main` was red for 93 minutes and nobody saw it.
  `ofs doctor` now says whether the default branch's checks are green ([`cli.md`](../cli.md)). Left: a
  person has to run it; the control room does not show it. Server and page. Source:
  [`dogfood.md`](../dogfood.md).
- **U7. A task's documents: built; it still does not reach another device.** Built: a document (a
  spec, a design, a mock-up) is a self-contained HTML page, Markdown or plain text that belongs to
  a task. The person who starts the task attaches one (`ofs run --attach <file>`, the MCP tool
  `start_task` with `documents`), or a leaf stage declares `x-ofs.documents` and the runtime reads
  the files when the stage completes, with its commit. The text is a blob of the factory's store
  and one `document.attached` event holds the name, title, kind, size, digest, version and who
  attached it; attaching a name again adds a version and nothing is deleted. Every stage's first
  prompt in a session carries the documents as text — HTML as a reader sees it — marked as material
  of the task, cut at 60,000 characters with a note of what was cut. `ofs show` lists them,
  `ofs document <task> <name>` writes one out. The task page of the control room lists them and
  shows the chosen one from its own address, under its own policy (`sandbox` with no allowances,
  `default-src 'none'`), in a frame that cannot reach the page — the way the evidence sheet is
  ([`ui.md`](../ui.md)). Left: the page cannot write, so nobody attaches a document from the control
  room (0.3-b); earlier versions are listed by `ofs show` and read by `ofs document`, but the page
  shows only the newest; a document still does not reach an owner on another device (U1). Server
  and page. Source: the owner.

### Factory work

- **D1. Tasks that run at the same time and touch the same files conflict at merge.** The factory
  has no notion of it. The owner's design is patch 0.2.6: tasks run freely, each merges the target
  branch into its own before it goes on, and a conflict goes back to its implementer and then
  through the review. Source: [`dogfood.md`](../dogfood.md) "Open".
- **D2. A task that fails at the visit limit with good work on its branch** has no path but a
  person's merge or `ofs retry`. Source: [`dogfood.md`](../dogfood.md) "Open". **One cause is
  fixed on `main`** (decision 272): a reviewer was never told which review it was nor what the
  earlier ones found, so a factory's rule for late reviews could not be followed; three tasks
  failed that way. A replay of the fourth review of `t-xhk6kn` with the new prompt, on two
  codex models, approved with its findings listed both times ([`dogfood.md`](../dogfood.md)).
  **Decided by the owner (2026-12-19):** which findings send a change back is not a rule of
  the runtime. It is the factory's choice, written in its review prompt; this repository's
  factory sends back high and medium findings (P0 to P2) and lists low ones for the person who
  merges; on the last review the task may make, only a high finding goes back, so that the loop
  ends with the work delivered. Still open: findings listed with an approval reach nobody when the change
  skips the gate (this factory's `ship` gate does not open for a change to the documents or the
  control room only).
- **D3. The foreman's reason for an edge said a gate was approved that never opened.** Wording of
  a routing reason. Source: [`dogfood.md`](../dogfood.md) "Open".
- **D4. The improvement loop's judgement is weak.** The evidence it gives the agent is a class and
  a count, and the one real proposal wrote a broader rule than the log supports. This
  repository's factory has no benchmark suite, so no proposal can be measured. A squash or rebase
  merge of a proposal is not seen (decision 157). Sources: [`dogfood.md`](../dogfood.md);
  [`improve.md`](../improve.md).
- **D5. Every scorer is unvalidated:** none has an agreement record against a person's labels.
  Sources: README; status M6.

### Never run

- **V1. A person answering a gate**, in any version: the proof plan gate and all seven gates of the
  dogfood record included. Only the owner can close this. Source: status.
- **V2. Agents and runs:** session resume and reasoning levels on Codex and OpenCode; any other ACP
  agent; a task with no Claude model at all; the catch-rate benchmark on OpenCode reviewers, and on
  Sonnet for the two remaining cases; a high-risk review on a machine with no escalation model;
  screenshot and video proofs and the mutation check on a real model; the M4 to M6 real runs on
  0.2.x code. Source: status.
- **V3. Installation:** the plugin from the marketplace; `npm link`; a run with
  `CLAUDE_CODE_OAUTH_TOKEN`. Source: status.
- **V4. The control room:** in Firefox or Safari; on Linux or Windows outside CI; on a home with
  several factories holding real tasks; the first-time walk on the fixed page; use of the page by
  its owner. The plan was to leave two or three tasks waiting at gates for the owner; none was.
  The twenty fixes of the dogfood record were checked by tests and a look, not each by hand.
  Sources: status; [`dogfood.md`](../dogfood.md).
- **V5. The improvement loop:** a proposal benchmarked, merged and its effect measured; `ofs
  improve` typed by a person; a proposal for the second candidate (the review loop). Sources:
  status; [`dogfood.md`](../dogfood.md).
- **V6. Retry and cancel on real work:** no dogfood task was retried or cancelled. Source:
  [`dogfood.md`](../dogfood.md).

### Not built, by design

Runners or containers, network policy, hooks, secret injection, automations that fire, pull
requests and push, more than one stage at a time per task. A factory that declares the first four
is rejected. Source: README "Known limits". Automations and pull requests are part of the 0.2.x
work below; the rest is under "Not planned".

## In flight

`v0.2.2` holds, on top of `v0.2.1` (what was run for it is in [`status.md`](../status.md)):

- A strict quality gate ([`quality.md`](../quality.md)): Biome formats the whole repository, lint and
  compiler findings are pinned per file and may only fall, and the tests have a coverage floor.
  Every patch below has to meet it with nothing pinned for its new code.
- The control room's page rebuilt from the `ui/` package (React, Tailwind, Vite) on a kit of
  shared parts that a theme can restyle. `ofs ui` served it until the page of `app/` took its place,
  and it is deleted since; the page of `v0.2.1` is too (decision 233). The owner plans to redesign its views, so items marked **page** above wait for
  that; items marked **server** do not.
- A cleanup of the runtime's code that the gate made possible.
- No limit on the wall time of a turn; a turn is cut when the agent is silent for too long
  (`x-ofs.turn.stallSeconds`).
- Of patch 0.2.2 below: the cleaned environment of commands the runtime runs (E3, decision O1)
  and the refusal of a check on a stage that holds nested stages (E2); command stages and edges
  decided by output, run once for real with `examples/command-factory`. Each of the five shells
  runs in the deterministic tests on the Windows job (F9); no real-model run was made there.
- `ofs verify` (it reports a task whose rows differ from its log) and the first-use checks of
  `ofs doctor` (F1 to F3).

`v0.2.3` holds, on top of `v0.2.2`:

- Patch 0.2.3 below: a command stage that asks to be run again later (a wait), and
  `x-ofs.finally` steps at every end of a task.
- E5: a task leaves a gate only when its log holds the answer; a gate row written by hand opens
  the gate again (decision 254).
- E7: a task records the digest of the factory it runs under, and a run that finds the factory's
  files changed stops it until a person runs `ofs accept` (decisions 256 to 260).
- U7: documents attached to a task (decisions 261 to 271).
- A turn that may not change files cannot: permissions by the kind of the turn, and a check of
  the worktree after it (decisions 283 to 288).
- A review is told which review it is and what the earlier ones found (decision 272).

`v0.2.4` holds, on top of `v0.2.3`:

- Patch 0.2.4 below, built as three tasks: the runtime pushes a task's branch and opens or
  updates its pull request (decisions 290 to 299), writes the description (decisions 300 to
  306), and delivers a task started on top of another one as a stacked pull request (decisions
  307 to 319). Each part was run once for real on a scratch repository.
- Of E6, the entry rule of a delivering stage. The other half, this repository's `ship` gate
  deciding against the base from the log, is not built.
- The codex preset says that it does not ask for permission, and `ofs validate` warns
  (decision 289).

## Proposed 0.2.x: commands the factory declares and the runtime runs

[Issue 1](https://github.com/gigabrain-os/ofs-runtime/issues/1) asks for a factory that runs a team's
delivery from a ticket to a pull request, with every touch of an outside system done by a command
the factory declares and the runtime runs. Its eight parts, in short:

1. **Poll triggers:** a command on a schedule lists items; each new item starts one task.
2. **Wait stages:** a command run on an interval until it succeeds, with a timeout.
3. **Command stages:** a stage whose work is a command, with its own shell, folder and timeout, an
   outputs file that becomes the stage's outputs, a map from exit codes to success, failure or
   "retry later", and `finally` stages that run however the task ends.
4. **Pull request delivery by the runtime:** push the task branch and open the pull request with
   `gh`, stacked on another branch if the plan says so, update and force-push with lease.
5. **Answering gates in the control room**, unlocked by a PIN.
6. **A pull request review loop**, with edges decided by a stage's output instead of by a model.
7. **A validation level chosen by the plan** (local only, or a test environment too), routed on.
8. **Run to a checkpoint:** each approval says how far the task runs before it stops again; gates
   marked pre-approvable are answered by that approval.

### Facts that shape the plan

**The issue's examples are not all valid OFS v0.2.0.** The vendored schemas
(`schemas/ofs-0.2.0/factory.schema.json`) allow extra keys only as `x-…`:

- An edge's `when` must be a string; `when: { output: …, equals: … }` is invalid. An edge item may
  carry `x-` keys, so a condition the runtime evaluates can sit in the edge's `x-ofs`, next to a
  `when` sentence for other tools.
- A stage that does not use `extends` must have a `worker` and either a `prompt` or nested
  `stages`. The issue's command-only and wait-only stages have neither, and its `deliver` stage
  has no `prompt`. A command stage must still name a worker and a prompt, and say in `x-ofs` that
  the runtime runs a command instead of a turn.
- A gate must have `prompt` and `outputs`; the issue's `fix_approval` has neither.
- A `finally` block beside `stages` is invalid. It can be `x-ofs.finally` on the blueprint.
- The spec has its own automations (`automations/<name>/automation.md`, with a `schedule`
  provider, `cron_fired` and a cron or `@every` expression), which this runtime validates and
  never fires. A poll trigger can be such an automation with its command in `x-ofs`, or a new
  `x-ofs.triggers` list. That is a choice for the owner.

**Existing code to build on, or to keep apart from.** Commands are started with
`spawn(command, { shell: true })` (`src/exec/commands.ts`), so the shell is `/bin/sh` or
`cmd.exe` and cannot be chosen per step. The executor already has a phase named `wait`: it is the
wait for a gate answer (`stepWait`), and a wait stage needs another name. A task can already stop
after a named stage (`stopAfter` in `src/exec/executor.ts`), which checkpoints can grow from. An
edge list with one conditional edge is already followed by code with no model call (decision 17);
every other edge is chosen by the foreman worker.

**Windows.** The issue's examples are PowerShell with `D:\` paths, and this runtime has never run
on Windows. A command stage with a PowerShell shell that has only been tested on macOS and Linux
would ship untested where it is meant to be used. So a Windows job for the deterministic tests is
pulled into the first patch (item F9), before anything else of the issue is built on it.

**Decisions the owner makes before code:**

- **O1. The environment of commands the runtime runs** (checks, `openIf`, proofs, and the new
  command, wait and trigger steps). The issue asks for the user's environment and sign-ins; item
  E3 says check output that holds a credential goes to the log and into the agent's next prompt.
  Two ways out: the user's full environment for declared command steps, whose output is then not
  given to an agent; or a cleaned environment with a pass-through list in the machine config.
  Needed before 0.2.2.
- **O2. The `x-ofs` shape** of each new field, given the schema facts above.
- **O3. What the runtime may push. Decided (decision 234):** the branch name comes from a
  template the factory sets, with `ofs/<task>` as the default; the runtime pushes only to the
  task's own branch; a force push is always with lease and always stops at a gate that cannot be
  pre-approved.
- **O4. Answering from the page:** the PIN, the lock, the session. A PIN on a loopback-only page
  lets a person at the machine answer in the browser; it does not reach an owner on another
  device (item U1 stays open). Needed before 0.3-b.
- **O5. Pre-approved gates:** how an answer given by a run-to target is recorded, so the log and
  the control room never show it as a person's answer to that gate. Needed before 0.3-a.
  Built as 1029.
- **O15. The GitHub identities a factory acts as** (see 0.2.5). Decided for this repository:
  the owner's account opens the pull requests and a GitHub App on the owner's account posts the
  reviews. **Decided (2026-12-19):** the shape of the setting as 0.2.5 proposed it, built as
  decisions 324 to 330. The owner created the App and installed it on this repository and on
  the scratch repository; no run under it has been made yet.

### The patches

Each patch can be built, tested and tagged on its own. The order: what a task does (commands,
edges), then how long it can wait, then what it delivers, then the review loop built from those;
then what happens when two tasks meet on the same files (0.2.6, not part of the issue), which
has to hold before tasks start by themselves; then how tasks start by themselves, once a task
can run unattended to a pull request; then how a person steers (checkpoints) and, last, where
they answer (the page), because that reverses a security property of the control room and needs
the rebuilt page and the checkpoint answers.

Each patch also names the items of "What remains" it cannot be safe or correct without. Those
items are pulled into the patch; the rest stays in 0.3.

#### 0.2.2: command stages and edges decided by output

- **Built.** A leaf stage with `x-ofs.run` runs a command instead of an agent turn: shell (`sh`,
  `bash`, `pwsh`, `powershell`, `cmd`, started with the command as one argument), folder, timeout,
  exit codes mapped to success or failure, and an outputs file whose JSON object becomes the
  stage's outputs (standard output and error go to the log as a blob only). Values of the task
  reach the command as environment variables, never as text in it (decision 243); a crash while a
  command ran fails the task rather than running it again (decision 244). An edge carries a
  condition on a stage's output (`equals`, `in`) in its `x-ofs`, and the runtime follows such a
  list with no model call (decision 245), saying in `edge.chosen` which condition held
  (decision 246). Each combination that is refused, and each mistake in a condition, has its own
  diagnostic code with an invalid fixture. `examples/command-factory` uses both, end to end in the
  tests. Issue parts 3 (without retry and `finally`) and the edge condition of part 6.
- **Pulled forward.** E3 with decision O1 (done): the command stage inherits the cleaned
  environment of decision 221, `commands.env.pass` included, and takes no embedder extra on top
  of it (decision 248). E2 (done in this patch's first part): a check, and now a command, on a
  stage with nested stages is rejected at validate.
- **Left.** On Windows a check, `openIf` or proof command runs through `cmd.exe`, and a process
  whose parent already exited outlives a timeout (F9 (1), (2)). No real-model run on Windows.
- **Eval.** Done: a check on a stage with nested stages is rejected; a check command does not see a
  variable outside the agreed environment; outputs come from the file and never from standard
  output; each exit-code mapping, an unlisted code, a timeout, bad outputs and a missing `env`
  reference; the crash rule and the retry after it; a conditional edge taken with no agent turn in
  the log. On the Windows job (run 50467631547): each of `sh`, `bash`, `pwsh`, `powershell`
  and `cmd` writes the outputs file in its own syntax, returns a native program's exit code and
  its own, and is stopped with the program it started at a 1 s timeout (25 tests); 1374 of 1384
  tests pass there, 10 skipped (F9).
- **Size.** Large for a patch: a new kind of stage in the executor. The Windows job took 14
  fix commits and 5 to the job itself.
- **Depends on.** O1; O2. Not at the same time as the runtime cleanup (see "In flight").

#### 0.2.3: waits, retries and `finally`

- **Built.** The exit-code map of `x-ofs.run` gains `retry` and the key `default`, and a stage
  that uses `retry` carries `x-ofs.run.retry` (`intervalSeconds`, and `maxRuns` or
  `timeoutSeconds`, or both): a wait is `exitCodes: { 0: success, default: retry }`, the command
  on an interval until it succeeds. The task is then `waiting_retry`, holds no run slot, and
  resumes at the due time its log records (`command.retry_scheduled`), which `ofs start` picks up
  when it has come and `ofs run` and `ofs resume` wait for in the foreground; a due time in the
  past runs the command once. The limit reached fails the task with the limit, the runs, the time
  and the last exit code, and `ofs retry` starts the command again with fresh limits. Only the
  successful run's outputs are the stage's. `x-ofs.finally` on the blueprint runs its steps once
  at every end of the task (`completed`, `failed`, `cancelled`), in order, after the end's event
  and before the run slot is released; a step that fails is logged, the next one still runs, and
  nothing of the task's status, result or reason changes. `ofs cancel` of a task no process holds
  runs the steps itself. Each new diagnostic has its own code and invalid fixture;
  `examples/wait-factory` uses both, end to end in the tests with a fake clock. Issue part 2 and
  the rest of part 3.
- **Pulled forward, and built first.** E7: a wait can last days, and the factory files must not
  change under a task in that time; `task.created` records a digest of the resolved factory, and
  a run that finds another digest stops the task until `ofs accept` (decisions 256 to 260).
- **Eval.** Done, with a fake clock: a wait met on the third run; the outputs of the successful
  run only; a process restarted mid-wait resumes at the recorded due time; a due time in the past
  runs once; `maxRuns` and `timeoutSeconds` each reached; no run slot held while waiting (a second
  task runs with `parallelRuns: 1`); cancel during a wait; the crash rule; `finally` after
  completed, failed and cancelled, in order; a failing step does not stop the next one and does
  not change the result; `finally` again after `ofs retry`; a waiting task verifies clean and a
  tampered due time is reported; a factory file edited during a task is flagged (E7).
- **Size.** Large for a patch: the runtime needed a wait that survives a restart, which it did
  not have.
- **Depends on.** 0.2.2.

#### 0.2.4: delivery by the runtime

Built as three tasks, because two requests of this size failed at the visit limit: (1) the push
and the pull request with a plain description, and the entry rule of E6; (2) the description of
decision 251; (3) stacks. The other half of E6, this repository's `ship` gate deciding against
the base from the log, is in none of them and is still open.

**All three parts are in `v0.2.4`** (decisions 290 to 319; [`delivery.md`](../delivery.md)),
and each was run once for real on 2026-12-19, on a private scratch repository with the
implementer on `gpt-6.1-terra` and the reviewer on Sonnet: the runtime pushed the task's branch
and opened the pull request, the remote's `main` did not move, and the second run's description
held the summary, the ticket line, the approach with one key function linked to its line at the
delivered commit, a test plan of one ticked check, and the review section. Not run for real: an
update of an open pull request, a remote that moved, a restart mid-delivery, a proof plan's
criteria in the test plan, a key function that does not check out. Seen in that run and open:
the review section gave the last review's findings and the number of reviews, not what the
earlier reviews found; part 3 changed that (decision 312).

Part 3 (stacks) was run once for real the same day, with the same models: one task opened its
pull request against `main`, a second task started with `ofs run --onto <the first>` was prepared
from the first one's branch, its pull request was opened against that branch with only its own
two files in the diff, its description said which pull request it is stacked on, and
`gh stack link` with the two logged URLs made the stack (GitHub reports the second pull request
as position 2 of a stack of 2). No other branch of the remote moved.
Run for real after the tag, the same day: a chain of three (GitHub shows one stack of three), an
update of an open pull request (same number, new commit, description rewritten), and a parent
closed before its child is delivered (an ordinary pull request against `main`, no stack). A
fourth case failed and is fixed on `main`: a child already in a stack, delivered again after its
parent's pull request closed, failed its task because GitHub does not let the target branch of a
stacked pull request be changed (decision 320). Seen in the same runs and open: a scope worker on
`gpt-6.1-terra` ignored a gate's answer twice when it chose the edge. Not run for real: a parent
merged before the child is delivered, the fix of decision 320, the extension missing, a failing
`gh stack link`. Added at the merge: agents are denied every
`gh stack` subcommand, because the extension pushes a branch it is given by name (decision 318).

- **Changes.** A delivery step in `x-ofs` pushes the task branch and opens or updates a pull
  request with `gh`, from the stage's outputs (title, body, files to attach). `ofs run` and
  `start_task` take the task a new task is started on top of (`--onto <task>`, decision 307), for
  stacked pull requests.
- **Stacks (the owner's direction; decision 250).** A pull request opened on another task's
  branch is put into a GitHub stack with `gh stack`, the extension `github/gh-stack`, which is
  not part of `gh`. The runtime uses one command of it, `gh stack link`, after its own push and
  its own `gh pr create --base <parent>`, and gives it the pull requests' URLs, bottom to top
  (the same command adds to a stack that exists; the runtime does not give a stack's number,
  decision 311). A URL is always read as a pull request;
  a bare number that matches no pull request is read as a branch name, and a branch name makes
  the extension push that branch and open a pull request by itself, so the runtime gives it
  neither. The runtime never runs `gh stack submit`, `sync`, `push` or `rebase`: they push every
  branch of the stack, and `sync` rebases them and force-pushes, which is against the push rules
  (decision 234: only the task's own branch, a force push only with lease and at a gate) and
  against patch 0.2.6 (a task takes in its target by a merge; nothing is force-pushed once a
  pull request exists). `ofs doctor` checks for the extension when a registered factory uses
  stacks, and a delivery that needs it and does not find it stops with the command that installs
  it. Without stacks nothing needs the extension. Force push only with lease, only to
  the task's branch, only after a gate. The agents' policy keeps denying `git push`. The README's
  "no pull requests" limit is rewritten. Issue part 4.
- **The pull request's description (the owner's direction; decision 251).** The runtime writes
  it, in this order, and the same form on every update:
  - **Summary.** What changed and why, from the delivering stage's outputs.
  - **The ticket,** as one line with the tracker's name and the ticket's key as a link, for
    example `Jira: [OFS-13](https://…/browse/OFS-13)`. The factory names its tracker and the
    address a key is turned into (`x-ofs.tracker: { name, url }` with the key's place marked);
    the key belongs to the task: `ofs run --ticket <key>`, the same field of `start_task`, and
    later the item a trigger started the task from (0.2.7). A task without a ticket has no such
    line. The key is checked against a pattern before it is put into an address.
  - **Approach.** Written for a developer who opens the pull request and has to understand it
    quickly: a few short points in the order the change is best read (where to start, what
    calls what), what was decided on the way and why, and what was left out on purpose. Plain
    sentences, no retelling of the diff file by file. The delivering stage's prompt says this
    and its output schema limits the length, so an essay is refused and asked again.
  - **Key functions,** with the approach: the handful of functions, types or files that carry
    the change, each with its path, its name and one line on what it does and why it matters
    here. The agent names them; the runtime checks each one (the file is part of the delivered
    commit and holds that name) and writes it as a link to that file and line at the delivered
    commit. An entry that does not check out fails the stage's attempt with a message the agent
    can act on, so the list a reader clicks through is never wrong.
  - **Test plan.** The steps that were taken to validate the change, as a checkbox list, and it
    is the proof: the runtime builds it from its own record and not from what an agent says. One
    line for each check the runtime ran on the delivered commit (the command and its result) and
    one for each criterion of the approved proof plan with how it was proven (the command, the
    test that failed before the change and passes after it, the screenshot, the metric). A box is
    ticked only where the log holds a passing result for the delivered commit. A criterion that
    is unproven, failed or left for a person keeps an empty box and says which of the three it
    is, so whoever merges sees what is still theirs to check. A factory without a proof plan gets
    the lines of its checks only.
  - **Review, optional and last.** A factory can ask for a closing section with the outcome of
    its own review: the verdict, the number of rounds, what was found and what was fixed. Off by
    default.
  The agent supplies the summary, the approach and the key functions as outputs with a schema; the
  runtime escapes it, so text of an agent cannot close a section or forge a ticked box, and adds
  nothing else an agent wrote. `docs/delivery.md` shows one whole description as an example.
- **Pulled forward.** A push rests on things an agent must not be able to forge. E1: the base
  commit is read from the log, and a missing or broken manifest is an error. E5: a task continues
  past a gate only when the log holds its `gate.answered` (done, decision 254). E6: `start_task` cannot enter at or
  after a delivery stage, and the `ship` gate of this repository's factory decides against the
  base from the log. Part of E4: deny agent commands that name `$OFS_HOME` or its state store.
- **Eval.** Tests that fail today: a rewritten manifest does not change the base a red/green proof
  uses; a gate marked answered in the table but not in the log does not let the task continue;
  `start_task` at a delivery stage is refused. New tests with a fake `gh` and a local bare
  remote: only the allowed branch is pushed; a moved remote refuses a force push; a stacked
  delivery calls `gh stack link` with URLs only and no other `gh stack` command. One real run on
  a scratch repository that opens a pull request, and one that opens two and links them. For the
  description: the sections and their order; a ticket line only when the task has a key; a key
  that does not fit the pattern is refused; a key function that is not in the delivered commit
  fails the attempt, and a good one is a link to its line; an approach over the limit is
  refused; a box is ticked only for a passing result in the log
  on the delivered commit; agent text holding a heading or a ticked box does not become one; the
  review section only when the factory asks for it, and last.
- **Size.** Large for a patch: the first time the runtime writes to a remote.
- **Depends on.** 0.2.2 (outputs); O3.

#### 0.2.5: the review loop and the validation level

**All five parts are in `v0.2.5`.** Each of the four GitHub features ran once for real against a scratch
repository on 2026-12-20 ([status.md](../status.md) says what ran and what did not); one defect was
found and fixed (decision 377).

1. Named identities (decisions 324 to 330).
2. This repository's factory delivers a pull request, and its `ship` gate decides against the
   base from the task's log, which closes the open half of E6 (decisions 351 to 353).
3. A factory's review posted on the pull request, under its own identity when one is named
   (`x-ofs.postReview`, decisions 354 to 358).
4. The review loop from people, as `examples/review-loop-factory`, with a read-only stage setting
   (`x-ofs.readOnly`, decisions 364 to 368).
5. Pull request artifacts (decisions 345 to 350).

Also in the tag: a cancel that stops the work in flight (decisions 378 and 379), found in the
run recorded in [dogfood.md](../dogfood.md).

Built beside it, on `main`, because real runs asked for them:

- **An edge decided by a gate's answer** (`x-ofs.when: { gate }`, decisions 321 to 323). A scope
  worker had ignored a person's answer at a gate in two of three real tasks; this repository's
  `ship` gate now sends `rework` back in code.
- **Delegates for gate answers** (`ofs answer --as`, decisions 331 to 334): an agent that
  answers a gate for a person does it under a name the person declared, and the log says
  `by: delegate`. Every dogfood gate before this was entered by the foreman agent and logged as
  a person's.
- **A pull request in a stack keeps its target branch** (decision 320), found in a real run.

- **`ofs resolve <task>`** (decisions 335 and 336): a person marks a failed or cancelled task
  whose work was taken by hand. The task stays failed and reads "failed (resolved)"; numbers
  keep counting it as failed and say how many are resolved. Command line only.
- **A gate at a stage's visit limit** (`x-ofs.atVisitLimit`, decisions 337 to 342): the task
  asks a person (accept, again, stop) in place of failing. This repository's `implement` stage
  uses it. Not yet reached in a real task.
- **An estimated cost for turns that report tokens and no cost** (decisions 359 to 363): a price
  table keyed by model id, with defaults from the providers' price pages and the machine config
  over them. A reported cost and an estimate are never added into one figure.
- **TypeScript 7.1** (decisions 343 and 344).

- **CLI startup time** (decisions 371 to 374): a command's code loads when the command runs and
  the CLI is one bundled file.
- **Fewer processes per run of the test suite** (decisions 369, 370, 375, 376): 13,646 were
  counted and about 9,400 are left; what is left is the runtime's own work per task.

After the tag, in work or saved on branches:

- **The test suite's wall time** (decision 380): on one macOS machine a whole run took 155 s and
  takes 31 s, because the tests' fake `gh` was a fresh copy of `node` per test and the system
  assesses every new program, one at a time. Not faster on CI's Linux job.
- **Where a task's time went** (key `X-turn-times`, decisions 381 to 385): tool calls
  carry their times, `turn.completed` the turn's duration and its tool time, and
  `ofs show <task> --times` prints the split per stage visit and the commands that took the most
  time. Run on the mock and the scripted agent only, not on a real agent's log yet.
- A queue for heavy checks; ticket keys wherever a task is shown; a note on a gate that it is
  being verified; the reasoning effort of every turn in the log, and an effort per run.

Later, not started: tests that wait for an event and take a clock in place of wall-clock
deadlines, and a fast tier of tests an agent runs while it works; a benchmark of reviewer models
on diffs with known defects.

The control room's part of `resolve` is being designed separately.

- **Changes.** An example factory and the tests for issue parts 6 and 7: a wait on the pull
  request's review state, a fix plan approved at a gate, edges on `validation` and on the review
  state, an update push to the same pull request. Little new runtime code if 0.2.2 to 0.2.4 hold.
- **The factory's own review, on the pull request: optional.** Confirmed by the owner: the
  default stays as it is today, the findings stay in the task and the runtime gives them back to
  the implementer; a factory can declare that each review is also posted on the pull request as
  a GitHub review; and a review can be posted under an identity that is not the user's own
  sign-in, because a factory used by a team acts as a tool of the team and not as one person.
  The parts below marked "proposed" were confirmed by the owner on 2026-12-19, except pull
  request artifacts, which stay the part most likely to change.
  - Two modes, as a setting in `x-ofs` on the review stage: the review stays in the task (the
    default, and all that exists today), or each review is posted ("request changes" with one
    comment per finding on its file and line, or an approval). A third mode, posting only the
    last review as a record, was considered and dropped.
  - In both modes a factory can have the outcome of its review written into the pull request's
    description, as an optional last section (see 0.2.4, decision 251). That record needs no
    second identity.
  - What exists: the reviewer's output already holds a verdict and findings with `file`, `line`
    (in the new version of the file), `severity` and `description` (`src/review/prompt.ts`). That
    is the shape of GitHub's "create a review" call (`event`, and `comments` with `path`, `line`,
    `side: RIGHT`, `body`). `gh pr review` posts one body only, so the comments go through
    `gh api`.
  - Order: nothing changes for the default. A factory that posts its reviews needs the pull
    request before the review: it delivers a draft pull request after `implement`, then reviews,
    then posts.
  - The posting is a step the runtime runs, not a script each factory copies: a finding on a
    line that is not in the diff makes GitHub refuse the whole review, so the runtime has to
    place such a finding in the review's body, and that belongs in tested code.
  - Named GitHub identities (confirmed, and built: decisions 324 to 330). A step that posts
    a review or opens a pull request names the identity it acts as; the factory holds the name
    only. The machine config says where the token of each name comes from: the user's own `gh`
    sign-in (the default, and all that exists today), an environment variable, a command that
    prints a token, or a GitHub App (app id, installation id, path of the key file), for which
    the runtime makes a short-lived installation token. The token goes to that one command as
    its `GH_TOKEN` and is never logged, stored, or given to an agent or to another command.
    - The "command that prints a token" source is built first: the runtime hands a value through
      and reads no key. The App source follows in the same patch, since the first factory to
      post reviews uses an App. It is the first time the runtime reads a credential itself: the
      key is read only to sign the request for an installation token, the token is asked for
      with the least permissions the step needs and for one repository, and neither the key nor
      the token is logged, stored or passed to anything but the one command.
    - GitHub refuses "request changes" and "approve" from the identity that opened the pull
      request. A factory that opens a pull request and reviews it therefore needs two
      identities; with one, its review is posted as a comment review whose first line says so. A
      factory that only reviews needs one.
    - `ofs doctor` names each identity a registered factory uses and whether its source answers,
      without printing a token.
  - This repository's own factory is the first to use it (the owner's direction). Its tasks end
    on a branch today, so it first has to deliver a pull request (0.2.4). Then the owner's
    account opens the pull requests and a GitHub App posts the reviews, so "request changes" and
    "approve" work. The owner creates the App on their own account and installs it on this
    repository and on the scratch repository: pull requests read and write, contents read, no
    webhook; the key file stays outside every repository, and the machine config holds the App's
    id, the installation's id and the path of the key file.
  - Pull request artifacts, an opt-in of the factory (the owner asked for it; GitHub's feature
    is a public preview, so this is the part of the patch most likely to change). GitHub can
    hold Markdown or HTML documents on a pull request, each tied to a commit, in an Artifacts
    tab. A factory that turns it on has the runtime publish, after delivery and again after
    every update push, the documents it already makes: the evidence sheet (one self-contained
    HTML file per task), the review rendered the same way (verdict and findings), and the
    documents attached to the task (U7). Publishing a name again replaces it, so each has one
    fixed name.
    - Done with `gh pr-artifact publish <pull request URL> <file>` of the extension
      `github/gh-pr-artifact`, by the runtime and under the identity the step names; its README
      says a publish is one request and works with an installation token. Like `gh stack` it is
      an extension: `ofs doctor` checks for it when a factory uses it, and a failed publish is
      recorded and reported and does not fail the delivery, because the pull request is the
      delivery and a preview may be off for the repository or the account.
    - An artifact is a document and not a review, so the rule against reviewing one's own pull
      request should not apply: a factory with one identity would get its whole review on the
      pull request this way. A person's own sign-in can publish to a pull request it opened: tried.
    - Tried by hand on 2026-12-19, on a draft pull request of the private scratch repository,
      under a person's `gh` sign-in and with no extension: `PUT
      /repos/{owner}/{repo}/pulls/{number}/artifacts/{name}` with `type` (`embedded_html` or
      `generic` for Markdown), `body` and optionally `commit_oid`. The first publish of a name
      answers 201 and a later one 200 with the same artifact number; without `commit_oid` the
      artifact is tied to no commit, so the runtime always sends the delivered commit. A body of
      4 MiB was accepted and one of 16 MiB refused ("body exceeds the size limit", 422), so an
      evidence sheet with large embedded images can be refused: the runtime checks the size
      first and says so. Since the call is one request with a known shape, the runtime can make
      it with `gh api` and need no extension; decide that when it is built.
    - Still open: how GitHub shows the HTML (whether a script in it runs), the permission a
      GitHub App needs and whether an installation token is accepted (the extension's README
      says it is), and GitHub Enterprise Server. A person sees the tab only after turning the
      preview on for their own account.
  - A factory that only reviews pull requests is an item of its own, after 0.2.7: a task for
    each open pull request (a poll trigger), a reviewer stage, the posting step, no `implement`
    stage.
- **Pulled forward.** Nothing.
- **Eval.** The loop end to end with the fake agent and a fake `gh`: changes requested, fixed,
  pushed, approved; no stage after the plan gate re-decides the validation level. For the
  factory's own review: a factory that declares nothing
  posts nothing; the call the runtime makes for a verdict with findings; a finding outside the diff
  moved to the body; the comment review on one's own pull request; the token of a named
  identity reaches the one command that acts as it and appears in no event and no log. One real
  run on a scratch repository with a review that requests changes.
- **Size.** Medium: the posting step, the changed order for a factory that posts, and named
  identities are new runtime code.
- **Depends on.** 0.2.2, 0.2.3, 0.2.4; O15 for a real run under an identity other than the
  user's.

#### 0.2.6: tasks that meet on the same files

**State on 2026-12-21: built; the merge queue part is not yet switched on.** Built as `x-ofs.deliver.sync`
(key `X-deliver-sync`, decisions 409 to 413; [`delivery.md`](../delivery.md#syncing-with-the-target-branch)):
before the delivery checks the runtime fetches the target and merges it into the task's branch
without touching the worktree; a clean merge is checked and pushed; a conflict goes back to the
implementer with the files named and is reviewed again; nothing is force-pushed. A later review
is shown the repair without the target's files (decision 423). O13 and O14 are decided
(decisions 424 and 425). The part that lands a task's pull request through the forge's merge queue is a
script a factory runs in a command stage ([`delivery.md`](../delivery.md#landing), 892,
830 to 835), **switched on** for this repository's factory on 2026-12-23; it has not
run against the real queue yet. The real run with two tasks that met is in [`dogfood.md`](../dogfood.md), batches 3 to 5: a clean
merge by the runtime and a conflict resolved after a `rework`; the runtime's own conflict path
has had no real run.

This patch is not part of issue 1. It is the owner's design for item D1.

- **The design.** Tasks are not queued and declare no areas of the repository. They run freely,
  and a conflict is allowed to happen and is resolved when it does. The owner expects conflicts
  to be rare because of how tasks are planned.
- **Changes.**
  - **Update before going on.** When a task has finished its work, the runtime fetches the target
    branch, merges it into the task branch, and runs the stage's checks again. It is a merge, not
    a rebase: nothing is force-pushed once a pull request exists, and a reviewer can be shown the
    resolution alone.
  - **A clean merge.** The task goes on. Checks that fail after it go back to the implementer
    with their output, as a failed check does today.
  - **A conflict.** The task goes back to its implementer, in the implementer's own
    conversation, with the conflicting files named. The runtime commits the resolved merge.
  - **A resolution is reviewed.** It goes through the reviewer like any other change, even when
    the work was approved before, because a resolution can silently drop the other task's
    change. The reviewer is shown the resolution, not the whole diff again.
  - **The merge queue is the last guard.** The forge's merge queue decides what lands. When it
    rejects a task's pull request, the runtime sends the task back to the same implementer, as
    for a conflict. This part reads the pull request's state, so it needs 0.2.4 and a wait step
    of 0.2.3; the update-and-resolve step needs neither.
  - **The target branch is a setting,** never assumed to be `main`. The default is the
    repository's default branch, which is what a task branch is cut from today (`origin/HEAD`;
    `src/registry/worktrees.ts`). A factory can name another branch for a repository. A task that
    was given a base branch (the stacked pull requests of 0.2.4) uses that one.
- **What is new for the runtime.** It does not fetch today: a task branch starts from the tip the
  checkout already has. A fetch updates the remote-tracking branches in the checkout's `.git`,
  which the README's sentence about the user's checkout has to say. The base the review diff, the
  proofs and the risk tier use moves to the merged target commit and is logged with it (item E1,
  closed in 0.2.4).
- **Pulled forward.** D1. Nothing else.
- **Eval.** With a local bare remote and the scripted agent: two tasks change the same lines; the
  second gets the conflict with the files named, in its own conversation; its resolution reaches
  the reviewer although the work was approved; a resolution that drops the other task's change is
  what the reviewer's diff shows. A target that moved without a conflict gives a clean merge and
  a second run of the checks; checks that fail then go back with their output. A factory that
  names `develop` merges `develop`. No push is forced. With a fake `gh`: a pull request the queue
  rejected sends the task back. One real run with two tasks on this repository's factory.
- **Size.** Large for a patch: a step between a task's work and its delivery, and a second way
  into the review.
- **Depends on.** 0.2.4 (the base from the log; the pull request for the queue part); 0.2.3 for
  the wait on the queue; O13, O14.
- **Decisions the owner makes before code.**
  - **O13. When the update runs.** Proposed: once, after the last stage that changes files and
    before the review, and again before delivery when the target moved in between; and when the
    queue rejects.
  - **O14. The setting's shape.** Proposed: `x-ofs.targetBranch` on a repository of the factory,
    and nothing in the machine config.

#### 0.2.7: poll triggers

**Built, 2026-12-21** (keys `0.2.7-1` and `0.2.7-2`, decisions 428 to 436, 438 and 439;
[`execution.md`](../execution.md)). O2 is decided: a poll trigger is an automation with a schedule
trigger and `x-ofs.poll`. `ofs start` runs each one when its cron is due; every new item starts
one queued task, once ever by its key; a failed poll starts nothing. `ofs triggers` and the
control room's factory page list them; `ofs triggers --failed` exits with 1 for a monitor; a
poll's record is kept 30 days and at least the last 50 per automation. C1 was not pulled
forward. One trigger has polled for real on this repository's factory, on 2026-12-21 ([`dogfood.md`](../dogfood.md)).

- **Changes.** `ofs start` runs each trigger on its schedule; each new item (by its key, once
  ever) starts a task; every poll and every start is in the log; a failed poll starts nothing. The
  README's "automations are never fired" changes. The control room lists the triggers (page).
  Issue part 1.
- **Pulled forward.** None is required. C1 is recommended: triggers start paid work with no one
  watching, which is where cost that no number holds goes unseen.
- **Eval.** With a fake clock: an item seen twice starts one task; a failed poll is logged and
  retried at the next interval; the parallel limit holds.
- **Size.** Medium to large for a patch: a scheduler, which can share the timer of 0.2.3.
- **Depends on.** 0.2.3; O2 (automation or `x-ofs.triggers`).

#### 0.3-a: run to a checkpoint

**Moved, 2026-12-22.** This patch and the next were planned as 0.2.8 and 0.2.9. The owner put both
after the move to the rebuilt control room: answering gates would otherwise be built twice, once
on the page the rebuild replaces. They are named 0.3-a and 0.3-b here; the tag `v0.2.8` holds other
work ([`status.md`](../status.md)).

- **Built**, except the rest of E4 named below: [`execution.md`](../execution.md#running-to-a-checkpoint),
  decisions 1029 to 1036.
- **Changes.** The factory names checkpoints; each approval says how far the task runs (next
  stage, a checkpoint, the pull request); pre-approvable gates on the way are answered by that
  approval and recorded as such; `iterate` at a checkpoint goes back to its stage with a note.
  `ofs answer … --to <checkpoint>`; `get_task` shows the target. Issue part 8.
- **Pulled forward.** E5, if 0.2.4 did not already: one approval now answers several gates. The
  rest of E4: a rule for `ofs cancel` and `ofs retry`, and tests of the disguised forms.
- **Eval.** A gate without the flag always stops the task; a failed check still stops or loops; a
  route that skips a checkpoint stops at the next one; a pre-approved answer is never shown as a
  person's.
- **Size.** Large for a patch: it changes what a gate answer means.
- **Depends on.** 0.2.4; O5.

#### 0.3-b: answering gates in the control room

- **Changes.** Approve, revise and reject (and the checkpoint answers of 0.3-a) on the inbox and
  the task page, behind a PIN set in the terminal and stored as a slow hash; a lock after a period
  of no activity; answers recorded with `channel: ui`. Issue part 5.
- **This reverses the control room's read-only structure.** Its tests now assert that the server
  answers GET only (`test/ui/improve.test.ts`, `test/ui/inbox.test.ts`), that it imports nothing
  of the human channel (`test/ui/imports.test.ts`), and that it opens stores read-only
  (`test/ui/readonly.test.ts`); [`ui.md`](../ui.md) ("Security model"), the README and decision 82
  say the same. Those tests and documents are rewritten for the one write path, not left
  standing beside a new route.
- **Pulled forward.** E4 for `$OFS_HOME`: the PIN's hash lives there, and an agent that runs as
  the same user can read it and, for a short PIN, try every value offline, or write the store
  directly. E5, if not already done.
- **Eval.** An answer without an unlocked session is refused; wrong PINs are rate-limited; a
  request from an agent's shell with no session is refused; the answer in the log matches one
  typed at the terminal except for its channel. The browser tests run on the rebuilt page.
- **Size.** Medium to large for a patch, and a security change.
- **Depends on.** The rebuilt page; 0.3-a; O4. It does not close U1.

### Overlaps with "What remains"

- Answering from the page (part 5) and U1: the page serves the person at the machine; an owner on
  another device still cannot answer. U1 stays in 0.3 as a design question.
- Delivery (part 4) replaces the README's "no pull requests; `git push` denied". `git push` stays
  denied to agents; only the runtime pushes.
- Triggers (part 1) replace "automations are validated but never fired", for schedules only.
  Webhooks stay unfired.
- Edges decided by output (part 6) narrow, but do not end, the foreman's choice of edges: an edge
  with a sentence as its condition is still the foreman's to pick.

## Proposed 0.2.10 and 0.2.11: follow-ups, a thread a person writes into

This is not part of issue 1. The owner asked for it after reading a proposal for messages between
agents ([`design/agent-messaging.md`](agent-messaging.md)), which is not planned. What the
owner wants from that proposal is narrower: to reply to any agent run and steer it, and to be the
one a stuck agent reaches. Built of it: `ofs say`, its delivery between turns and after a turn, and
the thread in `ofs show` ([`execution.md`](../execution.md#a-persons-message-to-a-running-task)). The
Task page sends one and shows where each stands ([`ui/task.md`](../ui/task.md#a-message-to-a-worker)).
Not built: `--interrupt`, the `blocked` result, taking a message back, and all of 0.2.11.

### What it is

- **Every conversation of a task has a thread.** A conversation is one worker's session in one
  task. Its thread holds the runtime's prompts and the agent's replies, which the log already has,
  and now a person's messages.
- **A person writes into the thread.** The message becomes a prompt in that conversation. It is a
  prompt like any other, so it works the same on every adapter.
- **Agents do not stop to ask.** The stage prompt tells a worker to decide, to go on, and to name
  each assumption in its outputs. A worker that cannot go on says so with a result of its own,
  and the task waits for a person with the agent's words shown. The person answers in the thread.
  No agent answers for the person, and no foreman turn sits in between: the runtime shows it.

### What happens today

- A person's words reach an agent as the answer to a gate, or with `ofs say` while the task runs.
- A turn that ends with a question and no result is rejected and asked again, at most
  `x-ofs.maxAttempts` times; then the task fails ([`execution.md`](../execution.md), "A leaf stage").
- A worker can ask a person only where its stage declares a gate (`needs_gate`), once per visit.
- A completed task takes nothing more. A failed one takes `ofs retry --note` at a terminal, from
  the step that failed (item D2).
- The page is read-only. 0.3-b adds its first write path.
- All three adapters advertise an extension that puts a message into a running turn. This runtime
  never calls it, and what it does when no turn is running differs per adapter
  ([`design/agent-messaging.md`](agent-messaging.md), "How a message can reach an agent").

### The two patches

#### 0.2.10: a thread for a task in flight

- **Changes.**
  - A person's message is an event, `message.sent`: the task, the conversation, the exact words,
    who, the channel, and whether a terminal was attached. It goes through the human channel, as a
    gate answer does (`src/runtime/human.ts`), so an agent cannot send one. At a terminal:
    `ofs say <task> [--to <worker>] "..."`. On the page: a box under the thread, inside the
    unlocked session of 0.3-b.
  - **Delivery between turns.** The message is the next prompt of that conversation, or is put in
    front of the runtime's own next prompt when there is one (check output, review findings).
  - **Delivery during a turn.** By default the message waits for the turn to end. The runtime
    then asks one more turn in the same stage visit with the person's words, before it accepts the
    stage's result. With `--interrupt`, or the button, the runtime cancels the running turn
    (`session/cancel`, as a cut turn does) and sends the message as the next prompt. An
    interrupted turn is not a cut and uses up no attempt. The steering extension is not used: it
    is not part of the protocol and the adapters differ. (Since 2026-12-24 it is, and the message
    reaches a running turn: `1058`.)
  - **A worker that cannot go on.** A new result, `{ "status": "blocked", "reason": "..." }`. The
    task waits (a new status beside `waiting_gate`), the inbox shows the reason, and the next
    message in the thread continues the same conversation. It uses up no attempt. The standard
    part of every stage prompt (`src/exec/prompts.ts`) says when it may be used: not for a choice
    the worker can make itself.
  - **The control room.** A list of runs, in flight and ended, with the ones that wait for a
    person first; the thread on the task page. The server routes are new; the views belong to the
    rebuilt page.
- **Pulled forward.** As 0.3-b: the part of E4 about `$OFS_HOME`, and E5.
- **Eval.** Tests with the scripted agent: a message between turns is in the next prompt, word for
  word; a message during a turn causes one more turn before the stage's result is accepted; an
  interrupt cancels the turn and counts as neither a cut nor an attempt; a `blocked` result makes
  the task wait and a message continues it; a message from an agent's shell is refused; after a
  crash a message that was logged and not yet delivered is delivered once. Browser tests of the
  thread and the list. One real run in which a person steers a running task.
- **Size.** Large for a patch.
- **Depends on.** 0.3-b (the write path and its session); the rebuilt page; O10, O11.

#### 0.2.11: a follow-up to a run that has ended

- **Changes.** A message to a completed or failed task reopens it (`task.reopened`): a new visit
  of the stage that conversation belongs to, in the same worktree and on the same branch, with
  the person's words as the prompt. The stage then goes through its checks and the stages after
  it as on any visit, so a follow-up cannot go around the review or a gate. The conversation is
  loaded again, or opened new with the earlier turns replayed, as after a restart
  ([`harness.md`](../harness.md)). When 0.2.4 has opened a pull request for the task, the reopened
  task updates that pull request. A task whose worktree was removed (`ofs clean`) or whose branch
  is gone is refused with the reason.
- **What it closes.** D2: a task that failed with good work on its branch can be told what to do,
  instead of being retried from the failed step.
- **Eval.** Tests: a follow-up to a completed task runs the checks and the review again; one to a
  failed task continues from the stage named; a cleaned task is refused. Real runs, because none
  was ever made: loading an ended conversation on Codex and on OpenCode (loading is verified for
  Claude Code only).
- **Size.** Medium to large.
- **Depends on.** 0.2.10; O12.

### What it does not do, said plainly

- **It does not reach an owner on another device.** The page is loopback-only (item U1). A person
  at the machine can write; the owner of this repository, who works remotely, still cannot. U1
  stays open, and this feature is worth much less to that owner until it is closed.
- **No agent sends a message to another agent,** and the foreman does not answer a worker's
  question. If questions turn out to be frequent, a foreman turn that tries to answer first is
  design A of the proposal.
- **Nothing tells a person who is not looking** that a run waits for them (item U3).

**Why here.** It shares the write path of 0.3-b and needs the rebuilt page, so it follows 0.3-b
directly. It comes before the policy below because the owner asked for it first.

**Decisions the owner makes before code:**

- **O10. A message during a turn:** wait for the turn to end, or interrupt it. Proposed: wait by
  default, with an interrupt on request.
- **O11. The `blocked` result:** whether a worker may use it, and how often in one visit.
  Proposed: yes, once per visit; a second one fails the stage as an unusable answer does today.
- **O12. What a reopened task must pass again.** Proposed: everything from that stage on, checks,
  review and gates included.

## Proposed 0.2.12 and 0.2.13: a policy that says when no person is needed

This is not part of issue 1. The owner asked for it and agreed to the design below; where it sits
is a proposal. 0.2.12, the policy in shadow mode, is built ([`autonomy.md`](../autonomy.md)) except
for what its entry below names as left; 0.2.13 is not. None of the figures is measured.

Today the risk tier decides only how hard the reviewer looks ([`review.md`](../review.md), "Risk
tiers"). Whether a person is asked is a shell command on the gate (`x-ofs.openIf`), written by
hand for each factory. This feature lets a factory say in plain language which changes may go on
without a person. A cheap model reads that policy for each task. Its judgement is measured
against a person's answers before it is allowed to decide anything.

### What decides, in order

At a gate that would open when its stage completes:

1. **Preconditions, read from the log.** Facts the runtime already records. A fact that does not
   hold means a person. No model is asked.
2. **An "always a person" list.** Rules over the diff, in the form of the `x-ofs.risk` rules. A
   match means a person. No model is asked.
3. **A judge.** A model reads the factory's policy, the request, the diff and the facts of step 1,
   and answers `no-person` or `person`. It is asked several times, each in a new conversation. One
   `person` means a person. So does an answer that is not valid, a failed or cut turn, and a diff
   above a size limit.

The gate stays closed only when all three say so. Steps 1 and 2 can only add a person; the judge
cannot overrule them.

### What the factory author writes

On the gate:

```yaml
gates:
  ship:
    prompt: Read the note, the review and the diff. Answer 'ship' or 'rework'.
    outputs: "'ship', or 'rework' with notes."
    x-ofs:
      answers: [ship, rework]
      rework: [rework]              # says which answer asks for changes: the label needs it
      autonomy:
        mode: shadow                # the default: record only. enforce: may keep the gate closed
        require:                    # step 1
          - checks-passed-first-run
          - criteria-proven
          - review-approved
          - no-rework
        never:                      # step 2
          - paths: ["migrations/**", ".github/**", "factory/**", "src/auth/**"]
          - dependencyChange: true
          - minDiffLines: 800
        judge: no-person-needed     # step 3: a scorer of the factory
        votes: 3
```

The policy is the Markdown body of an ordinary OFS scorer, `scorers/no-person-needed/scorer.md`:

```markdown
---
name: No person needed
description: Says whether a change may go on without a person reading it.
scopeMode: task
labels:
  - value: no-person
    score: 1
    description: Nothing in the policy asks for a person.
  - value: person
    score: 0
    description: The policy asks for a person, or the change cannot be judged from the diff.
passingScore: 1
samplingRate: 0
model: <a cheap model the machine offers>
---
Send the change to a person when it touches money, permissions or the deletion of data, when the
request left a choice open that the change then made, or when a test was removed or made weaker.
Documentation and small fixes that come with a new test need no person.
```

Both files are valid OFS v0.2.0: a gate and a scorer may carry `x-` keys, and the scorer uses
only fields of the vendored schema (checked against `schemas/ofs-0.2.0/`). The names of the
`require` facts and the shape of `x-ofs.autonomy` are a proposal (decision O6).

### What it is built from

- **The judge is the scorer judge that exists** (`src/measure/judge.ts`,
  [`measure.md`](../measure.md)). It is a turn on an agent adapter, not a call to a model API; the
  runtime has no API client. It already runs in a new conversation per judgement, in an empty
  scratch folder, and must end with one of the scorer's labels.
- **A scorer is already "unvalidated until validated".** `ofs score agreement` compares its labels
  with a person's and stores the record; editing the rubric changes its digest and makes the
  record void. So a policy that was edited falls back to shadow by itself.
- **The "always a person" list uses the rule matcher of the risk tier** (`src/review/risk.ts`,
  `src/review/glob.ts`): `paths`, `minDiffLines`, `testFilesChanged`.
- **A gate that stays closed is what `openIf` already does.** The executor logs `gate.evaluated`
  with `open: false` (`src/exec/executor.ts`, `stepGates`) and the task goes on. No
  `gate.answered` is written, so nothing in the log looks like a person's answer, and decision O5
  is not involved.

### What is new

- A scorer judged at a gate, while the task runs. Today only a completed or failed task is scored.
- Its evidence: the request, the diff against the base commit in the log, and the facts of step 1.
  Not the agents' turns or summaries, which today's judge evidence holds
  (`src/measure/evidence.ts`): the author's own words are what this judge must not be argued by.
  A diff above the limit is not cut in the middle; it means a person.
- Several votes, each a separate conversation, and the rule that they must all agree.
- The `require` facts, each computed from events: checks (`check.ran`), proofs
  (`proof.evidence.collected`, `proof.tamper.flagged`), the review (`review.assigned`,
  `review.skipped`, the review stage's verdict and findings), and visits of a stage.
- A `dependencyChange` condition. `x-ofs.risk` has no such condition today.
- An event, `autonomy.assessed`: the gate, the mode, the result, which step decided, the facts,
  each vote with its reason, and the digest of the policy. `gate.evaluated` gains `how: autonomy`.
- `ofs autonomy replay`: runs steps 1 and 2 over past tasks from the log, at no model cost, and
  prints what each task's result would be and which rule decided. With `--judge` it asks the judge
  again.
- A threshold on misses, not on agreement alone. A miss is a `no-person` where the person then
  asked for changes. A policy that sends everything to a person agrees often and is useless, and
  one that misses rarely but on the wrong change is worse; the two figures are reported apart.

### What it does not do, said plainly

- **It is not a boundary.** The judge reads a diff written by the agent it judges, and a diff can
  hold text addressed to the judge. Steps 1 and 2 read no text, and the judge can be wrong. That
  is why it starts in shadow mode, and why the hard stop for a merge belongs in the forge's branch
  protection, not here.
- **The runtime cannot take tools away from the judge** on an adapter that does not ask for
  permission (item E9). The empty scratch folder is what limits it.
- **The judge runs on the scorer's model on the default adapter.** A judge from another model
  family than the author's is not possible until a scorer can take a role mapping (decision O9).
- **A gate that a worker asked for always opens.** Only a gate checked at stage completion can
  stay closed.
- **A plan gate is not covered.** The first version decides from a diff, and a plan has none. A
  factory with proofs still asks a person to approve the plan. In a factory with one completion
  gate, as this repository's, a task can run from the request to the end with no person.
- **Nothing is predicted at intake.** The decision is made at the gate, from what the task did.
  Telling a person at the start which gates a task is likely to skip is left for later.
- **The runtime never merges.** See 0.2.13 and decision O8.

### The two patches

#### 0.2.12: the policy in shadow mode

- **State.** Built: the assessment at the gate, its events, the label and the record
  (`ofs autonomy record`), `ofs autonomy replay` and `ofs show`. Left: the real run on this
  repository's factory with the cost of the three judge turns, the assessment in the control
  room's task and Measure views, an answer from the page as a label, and the outcome of a pull
  request as a second source of labels.
- **Changes.** Everything under "What is new", with `mode: shadow` only. The gate opens as today.
  `autonomy.assessed` records what the policy would have done. When the gate is answered, the
  answer is the label: an answer entered at a terminal by a person (`interactive: true`), or from
  the page once 0.3-b exists. An answer entered without a terminal, as every answer in
  [`dogfood.md`](../dogfood.md) was, is not a label. Once 0.2.4 exists, the outcome of the pull
  request can be a second source of labels (merged as it was, changes asked for, reverted); that
  is a command the owner runs, not a watcher. The control room's task view shows the assessment
  beside the gate, and the Measure view shows the policy's record like any scorer's.
- **Eval.** Tests with a scripted judge: a fact that does not hold, a matching `never` rule, one
  dissenting vote, an invalid answer, a cut turn and an oversized diff each give `person` and name
  the step; three agreeing votes give `no-person`; the gate opens in every case; the evidence
  holds no agent turn; an edited policy voids the record. `ofs autonomy replay` over the fixture
  home gives the same result twice. One real run on this repository's factory, with the cost of
  the three judge turns recorded.
- **Size.** Medium.
- **Depends on.** O6, O7. Nothing of 0.2.2 to 0.2.7, 0.3-a or 0.3-b except, for the second source of labels,
  0.2.4. It can move earlier if the owner wants the record to start sooner; the numbers of the
  patches then shift.

#### 0.2.13: the policy may keep a gate closed

- **Changes.** `mode: enforce`. It takes effect only while the policy's record is valid: enough
  labelled samples under the current digest, and misses at or below the threshold. Otherwise the
  gate behaves as in shadow mode and `autonomy.assessed` says why. When the gate stays closed and
  a delivery step has opened a pull request, the pull request's description says that no person
  was asked and why. If the factory opts in, the runtime also turns on the forge's auto-merge for
  that pull request (`gh pr merge --auto`), which merges only when the branch's required checks
  pass. The runtime never merges a branch itself.
- **Pulled forward.** The policy, the `never` list and the scorer file are part of the factory
  the task is judged by, so E7 must hold: they are taken as digested at `task.created`, and the
  `never` list of this repository's factory names `factory/**`. E1: the diff is taken against the
  base in the log. E5 and E6 as in 0.2.4. If one of these was not closed in the patch named, this
  patch waits for slice 1 of 0.3.
- **Eval.** Tests that an agent's edit of the policy or of the `never` list during the task does
  not change the result; that a void or short record never keeps a gate closed; that a requested
  gate opens under `enforce`; that auto-merge is asked for only with the opt-in, with a fake `gh`.
  Then this repository's factory runs with `enforce` on one kind of change, and the record of
  misses is kept in [`dogfood.md`](../dogfood.md).
- **Size.** Medium, and a change to when a person is asked.
- **Depends on.** 0.2.12 and a valid record from it; 0.2.3 (E7); 0.2.4 (E1, E5, E6, a pull
  request); O8.

**Why here.** The owner put the work of issue 1 first, then the follow-ups above, so both
patches come after those. `enforce` cannot come before 0.2.4 in any case. It comes before 0.3
because it removes a wait for a person, which is what the patches are for, and because the
enforcement items it rests on are the ones 0.2.3 and 0.2.4 pull forward.

**Decisions the owner makes before code:**

- **O6. The `x-ofs.autonomy` shape** and the names of the `require` facts.
- **O7. The record that allows `enforce`:** how many labelled samples (a scorer's default is 20),
  the highest share of misses, the number of votes, the size limit of a diff, and whether the
  outcome of a pull request counts as a label.
- **O8. What the runtime may do on the forge** when no person was asked: nothing but the
  description; or turn on auto-merge when the factory opts in. Needed before 0.2.13.
- **O9. The judge's model.** The scorer's own model on the default adapter, as today; or a role
  mapping for scorers, so that the judge can come from another model family than the author's.

## Proposed 0.3: what remains of what was built

**Moved, 2026-12-24.** The tag `v0.3.0` holds other work: the new control room, and the patches
0.3-a and 0.3-b above ([`status.md`](../status.md)). What this section lists comes after it, in the
order given; its next number is not decided. "0.3" in this section and in the ones above it means this work, not the tag.

0.3 holds what 0.2.x does not pull forward. The order: enforcement first, because that is where
the documents claim more than the code does; then costs, because every later judgement of the
runtime (reviews, the improvement loop, a model choice) is made from cost figures that are now a
lower bound without saying so; then first use on another machine, which is mostly documents and
small checks plus two real runs; then the work that needs a design by the owner; then runs that
were never made.

This agrees with putting enforcement, then cost, then first use, then design first, with three
differences:

- Several enforcement items move into 0.2.x (E1, E2, E3, E5, E6, E7 and part of E4), because the
  issue's features rest on them. What is left for 0.3 is smaller than the list suggests.
- E4 and E5 cannot be closed in a tool that runs as the user's own OS user: such a process can
  always write the state store. The aim there is that tampering is detected and that the documents
  say exactly what is not stopped, not that tampering becomes impossible.
- The four wrong statements of F6 were documents only and are already corrected. What is left of
  F6 is a test that validates the README's examples.

1. **The log is the truth.**
   - Done: `ofs verify <task>` and `ofs verify --all` exist. They rebuild a task from its events
     (`rebuildTaskState`) and compare the result with the rows the runtime reads: the task's
     status, position, request, failure reason and result, its visit counts and accepted outputs,
     and its gates with their answers; they also report a sequence number missing inside the
     task's range of the log. Each difference names what the row holds, what the log leads to and
     the event that decides it; a text or a JSON value is reported by length and digest only. The
     command reads the store read-only and changes nothing.
   - Left: whatever of E1, E5 and E7 0.2.x did not close. `ofs verify` only reports — the executor
     still continues a task on the gate row (E5), and nothing yet ties a task to a digest of the
     factory it was built from (E7). The tamper checks of the worktree manifest (E1) are their own
     path and are not part of `ofs verify`.
   - Why first: every other guarantee (proofs, reviews, gates, costs) is read from these records.
   - Eval: one test per kind of tampering (the manifest, the gate table, a factory file) that fails
     today; `ofs verify` reports each one. Done for the gate table and the rest of the state store
     (`test/runtime/verify-tampering.test.ts`, one scratch home per kind of tampering, and
     `test/runtime/verify.test.ts` for the command itself).
   - Size: medium. Depends on: 0.2.4 and 0.2.3, which do most of it.
2. **The runtime's own commands.**
   - Changes: the rest of E2, E3 and E6; proof commands under the same environment rule as checks.
   - Why here: it shares the decision O1 with the first patch, and the proof path is what is left.
   - Eval: a proof command does not see a variable outside the agreed environment (fails today for
     every name but four).
   - Size: small. Depends on: O1, 0.2.2.
3. **The human-only guard, said as it is.**
   - Changes: the rest of E4; E9 said beside every agent it applies to; the small items of E8 (a
     risk test for a model tier below a declared one, the 500 on a malformed address, whether a
     reviewer can read the author's transcript files).
   - Why here: it closes the enforcement group; the rest of it is tests and documents.
   - Eval: tests of the disguised spellings (quoting, a variable, a script); a test that fails
     today for the malformed `%`; the README's limit names each spelling that still gets through.
   - Size: small to medium. Depends on: nothing.
4. **Costs that tell the truth.**
   - Changes: C1, a turn cut at a limit is counted as "cut, no cost reported" in every sum, in
     the Numbers view and in the record; what is left of C2, a machine setting for the turn
     limits; C3, every sum that holds Codex turns says so beside it.
   - Why here: see above; and the review cost of C4 cannot be judged before the sums are honest.
   - Eval: a test that fails today, in which a cut turn leaves a cost sum unmarked; a limit set
     in the machine config is the one a turn is cut at.
   - Size: small to medium; the display is page work. Depends on: the rebuilt page for the display.
5. **First use on a machine with an employer credential.**
   - Changes: F1 to F8. A README section for each sign-in case with the exact config; `ofs doctor`
     checks the sign-in through a session that sends no prompt; a warning when a checkout mapping
     another factory uses is replaced; the home printed; a test that validates the README's examples (F6); the
     exit code and the route list; the path in `permission.decided`.
   - Why here: it is cheap and it is what a second user meets first, but it changes no guarantee.
   - Eval: tests for F2, F3, F7 and the exit code that fail today; one real run with a setup token
     and one real run on Linux (V3, F9).
   - Size: medium. Depends on: nothing; real runs needed.
6. **Factory work that conflicts or fails late.**
   - Changes: what 0.2.6 left of D1 (parallel tasks on the same files), D2 (a failed task with
     good work), D3 (the wording of a routing reason), C4 (review cost), E10 (the saved tool
     output).
   - Why here: C4 needs a design by the owner, and E10 is the owner's decision on a permission;
     nothing earlier waits for them.
   - Eval: for D2 and D3, tests that fail today; for C4, set by the design.
   - Size: medium to large. Depends on: the owner's decisions; slice 4 for C4.
7. **The control room on the rebuilt page.**
   - Changes: U2 to U7, and the runs of V4 with them.
   - Why here: these items belong to the rebuilt page, which is in flight.
   - Eval: browser tests for each item on the fixture home; the first-time walk again, on the new
     page.
   - Size: medium. Depends on: the rebuilt page.
8. **Runs never made.**
   - Changes: none in the code, except D4's benchmark suite for this repository's factory, so a
     proposal can be measured. Runs: V2, V3, V5, V6, and validating one scorer (D5).
   - Why last: each is a real run that costs model credit and changes no code; several are worth
     more once the slices above have landed.
   - Eval: the runs themselves, recorded in [`status.md`](../status.md). V1 needs the owner at a
     terminal; nobody else can close it.
   - Size: medium, mostly model cost. Depends on: slice 5 for V3.

Left open for a design: U1 (the owner's direction is a hosted page through a Cloudflare tunnel;
answering from another device in a way an agent cannot use is not designed), C4.

## With the new control room and the plugin work: the repository moves to an organization

Decided by the owner on 2026-12-21; done when that work starts, at a moment when no task runs.

**Moved on 2026-12-22** to `gigabrain-os/ofs-runtime`, with no task running. The addresses in the
documents, the package and this repository's factory follow in the same change. The queue and the
last item below are not done with it.

Why: a merge queue. Four tasks that finished within an hour took 50 minutes to merge one after
another ([`dogfood.md`](../dogfood.md), batch 1), and GitHub's merge queue is offered only to a
repository an organization owns. A third-party queue was turned down: it would need write access
to `main`. CI already runs on `merge_group`, so the queue can be turned on the day of the move.

What the move changes, to be done together:

- The repository's address. The forge redirects the old one; the git remotes, the links in the
  documents and in the package, and the registration of this repository's own factory are updated.
- The GitHub App that posts reviews is installed on the organization.
- The queue is turned on for `main`, with `test` and `test-windows` required and a linear history
  (squash or rebase).
- What 0.2.6 left: a task whose pull request the queue rejects goes back to its implementer, as
  for a conflict. It is built then, against the real queue, with a wait step that reads the
  pull request's state.

Until then the finishing line is kept short by other means: a task's branch is brought up to
date before the delivery check (key `X-deliver-sync`), the table of decisions merges by union,
a batch is chosen by the files its tasks change, and finished tasks are merged one at a time.

## Direction from 2026-12-22: a runtime of one's own, a hosted instance, a shared repository

Decided by the owner on 2026-12-22 and written in
[`design/direction.md`](../design/direction.md): each developer runs their own runtime against a
shared repository; one always-on hosted instance runs a validation factory that gates pull
requests, with its control room reached remotely under three roles; one factory shared by
everybody is not planned and stays possible. The control room has no PIN. Plugins see a published
set of events and describe views to [`design/contributions.md`](../design/contributions.md). The
order of work is the table at the end of `direction.md`; it replaces the order this roadmap gave
for the control room and the plugin work where the two differ, and the page slices of
[`design/ui-transition.md`](ui-transition.md) keep their own order inside it.

## After the plugin host: performance that is measured, not claimed

Agreed with the owner on 2026-12-21 as a direction; a design note comes before any code. It is
to be built as a plugin, as the second real user of the host's steps beside posting reviews
([`design/plugins.md`](../design/plugins.md)).

**What it is.** A change that claims to be faster is checked by the runtime, as proof checks a
criterion ([`proof.md`](../proof.md)): what is measured is declared before the work starts, the
runtime measures it, and what the agent reports about its own result is ignored.

- **A scenario is declared up front**: a command or a request to a route, what is measured, how
  many runs, and the target. Commands and routes first. A scripted series of steps in a page
  comes later: it is the least repeatable kind, and counts will carry more weight there than time.
- **The runtime measures the base commit and the change in one session**, the runs of the two
  interleaved, alone in the queue of heavy steps. A result is never compared with a number
  stored earlier: the machine's load changes more than many real improvements.
- **The result has a spread**, and "no difference that can be told" is a result. Where a count
  exists (modules loaded, processes started, requests, bytes, tokens) it is recorded beside the
  time, because a count does not change with load.
- **It is recorded as a fact on the task** and shown with it.
- **Two uses.** A gate on a change that claims to be faster; and a guard on any change, with a
  small fast set of scenarios that must not get slower.
- **Hill climbing.** An agent is given the scenario and the target and works in a loop while the
  runtime keeps the score. The scenario and its correctness checks are fixed before the loop
  starts and the agent cannot change them: an agent that optimizes a number will otherwise
  improve the number and not the product.

**Several agents on one task.** The same request, starting commit and scenario are given to
several configurations (a model each), as `ofs bench` already runs one task under several. All
results are measured in one session with the base. A person is shown, per configuration, the
measured gain with its spread, whether the correctness checks pass, the size of the change, the
time and the cost, and picks one at a gate; a factory may declare a rule that picks when no
person is there. The cost of every configuration is shown before the run starts.

**The other branches are kept.** After the pick, an analysis may run, by default and with a
model the user chooses: it reads the results that were not picked and says whether anything in
them would improve the one that was.

## A task's setup, and environments an agent can use and restart

Agreed with the owner on 2026-12-21 as a direction, in two parts; a design note comes before any
code.

**What there is today.** The runtime gives every task its own git worktree before the first
agent turn. It runs no setup in it: dependencies are installed inside the check commands, or by
the agent when it finds them missing. An agent that wants to try the application starts it
itself. A factory can already declare steps that run at every end of a task (`x-ofs.finally`,
0.2.3), which is where a teardown goes; there is no step after the worktree is made. `ofs clean`
removes the worktrees of ended tasks when a person runs it, and nothing times out.

**Part 1, in the core: a setup command. Built, 2026-12-21** (`x-ofs.setup`, key `X-setup`, decision 441; [`execution.md`](../execution.md)); this repository's factory installs its dependencies with it. One task has passed the step for real ([`dogfood.md`](../dogfood.md)).

**What part 1 is.** A factory declares commands that the runtime runs
once after it made the worktree, before the first agent turn. The other end exists: `x-ofs.finally`
runs at every end of a task (completed, failed, cancelled). The runtime owns the life of the
worktree, so it owns these two moments. This pays off at once for a factory whose every check installs its
dependencies again.

**Part 2, as a plugin: environments.** A running instance of the application for the agent to
use, which is also what a judge that uses the application as a person would needs.

- **A factory declares which environments exist and their parts** (for example `web`, `api`,
  `db`); a task or a stage asks for one. A task that changes documents asks for none.
- **A provider starts and stops them behind one contract**: a dev server, a compose file and a
  remote preview are three providers. The provider returns what the agent needs (an address, a
  port, a database name), and the runtime hands out what parallel tasks would collide on.
- **One way for the agent to restart, whatever is behind it.** After it changed code the agent
  asks the runtime to restart the environment, or the parts of it that it names, from the parts
  the factory declared. The same request works with every provider, and the restart is recorded
  in the task's log.
- **The runtime guarantees the cleanup, not the provider.** Each instance is recorded in the log
  when it starts, so a restart of the runtime still knows what to stop. An instance is working
  data ([`principles.md`](../principles.md)): it ends with the task, and a time limit covers a task
  that waits at a gate.

**To settle in the design note:** whether an instance lives for the whole task or for a stage
(the first holds memory while a task waits at a gate; the second starts more often); that an
instance may have to stay up at the ship gate for a person to try the change, since shipped is
not merged; and what an agent's restart may and may not touch.

## Not planned

- **Runners, containers and remote sandboxes; network policy; hooks; secret injection.** A local
  tool that runs as the user cannot enforce them; factories that declare them stay rejected, as
  the spec requires. Source: README "Known limits".
- **Webhooks and event triggers from a forge or tracker.** They need a listener reachable from
  outside; the 0.2.x triggers poll instead.
- **A schedule, replay or budget for `ofs improve`** (decision 150).
- **Withdrawn releases and a lock file for shared components** (F10). Nothing above needs
  them; worth doing when a factory relies on released shared components in daily use.
- **Messages between agents:** a mailbox, a tool to ask another worker, a foreman that answers a
  worker's question. The owner read the proposal
  ([`design/agent-messaging.md`](agent-messaging.md)) and decided against it for now. What
  is taken from it is the follow-ups above.
- **More than one stage at a time per task.** Several tasks already run in parallel; nothing
  on the list above needs more.
