# Roadmap

What is not built, weak or unverified, and a proposed order for it. This is a proposal; the owner
decides. [`status.md`](status.md) says what each version holds and what was run for it.

An item keeps its name for good. One that is not here is closed: its text, the plans of the patches
that were released (0.2.2 to 0.2.8, 0.3-a and 0.3-b) and the decisions O1 to O6, O10 and O13 to O15 are in
[the roadmap as it stood on 2026-12-25](history/roadmap-2026-12.md).

## What remains

Each item says where it comes from. "Code" means the gap was confirmed by reading the code; the
other items are taken from the document named. "The first record" is the record of 2026-12-17 in
[the history](history/dogfood-2026-12.md#2026-12-17-the-first-record).

### Enforcement: where the code does less than the documents say

- **E1. The base commit comes from the log; other manifest fields are still open.** The agent
  controls its worktree's HEAD and git config (`git
  replace`, a moved branch, a changed `.git` file), which decides the head commit and what git
  shows as the diff; a manifest error in a review stage stops the run but does not fail the task,
  so every later `run` stops the same way; `ofs clean` uses the manifest's `checkout` and
  `branch`; the task listings (`ofs status`, the page's API, the "see the result" hint) still
  show the manifest's base; and an agent that can write the state store can change the log
  itself. Source: code.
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
  limits"; [the dogfood record](history/dogfood-2026-12.md#open) "Open".
- **E5. A gate's answer comes from the log** ([`execution.md`](execution.md#a-gates-answer-comes-from-the-log)).
  Not stopped: a process of the same OS user that appends a `gate.answered` event to the log
  itself, and a task row whose position or status is written past the gate (`ofs verify` reports
  it). Source: code.
- **E7. A task does not go on under changed factory files**
  ([`execution.md`](execution.md#the-factory-a-task-runs-under)). Not covered: files the factory only names by path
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

### Cost accounting

- **C1. A turn cut at the turn limit is in no number.** It reports no cost and no tokens, and the
  "not reported" count leaves it out, because that count is of turns that returned. In the first
  record six such turns, about three hours of the implementer's work, are missing from 295.92 USD.
  A cost sum is a lower bound where a turn was cut, and does not say so. Source: the first record.
- **C2. A turn's limits are a factory setting, not a machine one.** A turn is no longer cut for
  being long: it is cut after `x-ofs.turn.stallSeconds` of silence (default 1800), and at
  `x-ofs.turn.maxSeconds` when a factory sets one, per stage or per factory
  (`src/harness/turn-watch.ts`). What is still open: `$OFS_HOME/config.yaml` cannot change
  either limit, so a machine whose agents are slower (or whose owner wants a tighter one) needs
  an edit to the factory, which is shared in git; and no number in the Numbers view yet says how
  often turns were cut (see C1). Source: code.
- **C3. Codex reports no cost.** The runtime estimates one from its tokens and a price table, shown
  apart from reported costs; a turn that gives no tokens either has none.

### First use on another machine

- **F1. Sign-in is checked, but only against a mock agent.** Every real run used the machine's existing Claude Code
  sign-in; a setup token, an API key (`stripEnv: false`) and a gateway are each marked "not run",
  and the sign-in check itself is tested on the mock agent only — what a real agent answers when
  nobody is signed in to it has not been seen. Sources: status "Not run"; code.
- **F2. A checkout mapping is replaced with a word**, a warning when a registered factory declares that
  repository. Nothing refuses the replacement, and a run that
  is in flight on the old folder is not noticed. Source: code.
- **F3. No command moves an existing home**, and a factory registered under one `OFS_HOME` is invisible
  under another. Source: code; README.
- **F4. Moving an example onto one's own repository has no guide.** And a benchmark task whose
  `startingRepoRefs` names a repository the factory does not declare passes validation
  (`src/measure/suite.ts` checks the form only); the trial then fails at setup if that repository
  has no checkout (`src/measure/trial-workspace.ts`). Source: code.
- **F5. `npm link`, the main install path in the README, was never run.** The README also offers
  `node dist/cli/main.js` and `npx`; the plugin needs `ofs` on `PATH`. Source: status "Not run".
- **F6. The README and `docs/cli.md` are not checked against the code.** No test validates the README's
  examples, so an error in one is found by a reader. Source: code and documents.
- **F7. `permission.decided` records no path** (`src/exec/events/turn.ts`: tool, kind, command), so the
  log cannot show that a read was inside the workspace; the tool's title sometimes holds it
  (decision 166). Source: code.
- **F8. Small.** `ofs bench` exits 1 for an unknown factory, where the exit-code table of `docs/cli.md`
  says 2. A renamed factory is refused until it is registered again; whether the old state folder stays behind
  was not checked. Source: code.
- **F9. Windows runs the deterministic tests; no real-model run was made on Linux or Windows.** The
  coverage floor and the browser tests run on Linux only.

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

- **U1. An owner away from the machine.** `ofs start --serve --host` serves the control room to other
  machines, behind an access token and for reading only
  ([`ui.md`](ui.md#one-command-and-a-hosted-one)). Not built: sign-in and roles
  ([the direction](design/direction.md#decisions)), and with them an answer, a message or a document
  given from another device. The rules such a server still needs are listed
  [there](ui.md#the-rules-and-what-holds-each).
- **U2. The map lists the reviewer candidates in tie-break order** and does not say which one a
  given author gets. Page. Source: the first record, "Open".
- **U3. Nothing tells someone who is not looking that a task has finished.** The page's toast and the
  desktop notice tell of a gate that opened ([`ui/settings.md`](ui/settings.md#notifications)), and the
  example plugin `notifier` keeps records and notifies nobody yet. Page. Source: the first record; code.
- **U5. A run of the test suite that is killed leaves its one temporary folder**
  ([`quality.md`](quality.md#what-a-run-leaves-behind)). Tests.
- **U6. The checks of the default branch are invisible in the control room.** `ofs doctor` and
  `GET /api/doctor?probe=1` say whether they are green ([`ui.md`](ui.md#the-page)); no page asks. Page.

### Factory work

- **D2. A task that failed with good work on its branch** goes on from the step that failed (`ofs
  retry`) or is merged by a person; it cannot be told what to do as a follow-up (0.2.11 below). And
  findings listed with an approval reach nobody when the change skips the gate (this factory's `ship`
  gate does not open for a change to the documents or the control room only). Sources: the first
  record; the factory's files.
- **D3. The foreman's reason for an edge said a gate was approved that never opened.** Wording of
  a routing reason. Source: the first record, "Open".
- **D4. The improvement loop's judgement is weak.** The evidence it gives the agent is a class and
  a count, and the one real proposal wrote a broader rule than the log supports. This
  repository's factory has no benchmark suite, so no proposal can be measured. A squash or rebase
  merge of a proposal is not seen (decision 157). Sources: the first record;
  [`improve.md`](improve.md).
- **D5. This repository's factory has no scorer**, and none that ships has an agreement record against
  a person's labels. Sources: README; status M6.

### Named in a released patch, and not built

- **A force push**, with lease, to the task's own branch and only after a gate that cannot be
  pre-approved (0.2.4, O3). The runtime never forces a push.
- **A task whose change spans several repositories**, and any forge but GitHub (0.2.4).
- **A factory that only reviews pull requests** (after 0.2.7): a task for
  each open pull request (a poll trigger), a reviewer stage, the posting step, no `implement`
  stage. It is the start of [the validation factory](design/direction.md#the-validation-factory).
- **Tests that wait for an event and take a clock** in place of wall-clock
  deadlines, wherever one still waits on real time, and **a fast tier of tests** an agent runs while it works (0.2.5).
- **Never run for real, of delivery** (0.2.4 to 0.2.6): a remote that moved by another's push, a restart
  mid-delivery, a parent merged before its child is delivered, the `gh stack` extension missing, and the runtime's
  own conflict path, where its merge of the target meets a conflict and sends the task back.

### Never run

- **V1. A person answering a gate at a terminal**, in any version: the proof plan gate and all seven gates of the
  first record included. Only the owner can close this. Source: status.
- **V2. Agents and runs:** session resume and reasoning levels on Codex and OpenCode; any other ACP
  agent; a task with no Claude model at all; the catch-rate benchmark on OpenCode reviewers, and on
  Sonnet for the two remaining cases; a high-risk review on a machine with no escalation model;
  screenshot and video proofs and the mutation check on a real model; the M4 to M6 real runs on
  0.2.x code. Source: status.
- **V3. Installation:** the plugin from the marketplace; `npm link`; a run with
  `CLAUDE_CODE_OAUTH_TOKEN`. Source: status.
- **V4. The control room:** in Firefox or Safari; on Linux or Windows outside CI; on a home with
  several factories holding real tasks; the first-time walk on the
  page as it is now. Sources: status; the first record.
- **V5. The improvement loop:** a proposal benchmarked, merged and its effect measured; `ofs
  improve` typed by a person; a proposal for the second candidate of the first record (the review loop). Sources:
  status; the first record.

## Proposed 0.2.10 and 0.2.11: what is left of the follow-ups

A person writes to a running worker: that is built
([`execution.md`](execution.md#a-persons-message-to-a-running-task),
[`ui/task.md`](ui/task.md#a-message-to-a-worker)). The owner asked for the rest too, after reading a
proposal for messages between agents ([the history](history/agent-messaging.md)), which is not planned.

### 0.2.10: the rest of a thread for a task in flight

- **An interrupt.** With `--interrupt`, or a button, the runtime cancels the running turn
  (`session/cancel`, as a cut turn does) and sends the message as the next prompt. An
  interrupted turn is not a cut and uses up no attempt.
- **Taking a message back** before it is delivered.
- **A worker that cannot go on, in any stage.** A result, `{ "status": "blocked", "reason": "..." }`: the
  task waits (a status beside `waiting_gate`), the Inbox shows the reason, and the next
  message in the thread continues the same conversation. It uses up no attempt. Today a worker can ask
  only at a gate its stage declares, as this repository's `implement` does with its gate `blocked`.
- **Eval.** An interrupt cancels the turn and counts as neither a cut nor an attempt; a message taken back is
  never delivered; a `blocked` result makes the task wait and a message continues it.
- **Depends on.** O11.

### 0.2.11: a follow-up to a run that has ended

- **Changes.** A message to a completed or failed task reopens it (`task.reopened`): a new visit
  of the stage that conversation belongs to, in the same worktree and on the same branch, with
  the person's words as the prompt. The stage then goes through its checks and the stages after
  it as on any visit, so a follow-up cannot go around the review or a gate. The conversation is
  loaded again, or opened new with the earlier turns replayed, as after a restart
  ([`harness.md`](harness.md)). When 0.2.4 has opened a pull request for the task, the reopened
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

- **It does not reach an owner on another device** until U1 is closed.
- **No agent sends a message to another agent,** and the foreman does not answer a worker's
  question.

**Decisions the owner makes before code:**

- **O11. The `blocked` result:** whether a worker may use it, and how often in one visit.
  Proposed: yes, once per visit; a second one fails the stage as an unusable answer does today.
- **O12. What a reopened task must pass again.** Proposed: everything from that stage on, checks,
  review and gates included.

## Proposed 0.2.12 and 0.2.13: a policy that says when no person is needed

The policy that records what it would have done (`mode: shadow`) is built
([`autonomy.md`](autonomy.md)). None of the figures is measured.

### 0.2.12: what is left of the policy in shadow mode

- The real run on this
  repository's factory with the cost of the three judge turns, the assessment in the control
  room's task and Metrics views, an answer from the page as a label, and the outcome of a pull
  request as a second source of labels (merged as it was, changes asked for, reverted): a command the
  owner runs, not a watcher.

### 0.2.13: the policy may keep a gate closed

- **Changes.** `mode: enforce`. It takes effect only while the policy's record is valid: enough
  labelled samples under the current digest, and misses at or below the threshold. Otherwise the
  gate behaves as in shadow mode and `autonomy.assessed` says why. When the gate stays closed and
  a delivery step has opened a pull request, the pull request's description says that no person
  was asked and why. If the factory opts in, the runtime also turns on the forge's auto-merge for
  that pull request (`gh pr merge --auto`), which merges only when the branch's required checks
  pass. The runtime never merges a branch itself.
- **Holds already, and must stay so.** The policy, the `never` list and the scorer file are part of the factory
  the task is judged by: they are taken as digested at `task.created` (E7), and the
  `never` list of this repository's factory is to name `factory/**`. The diff is taken against the
  base in the log (E1).
- **Eval.** Tests that an agent's edit of the policy or of the `never` list during the task does
  not change the result; that a void or short record never keeps a gate closed; that a requested
  gate opens under `enforce`; that auto-merge is asked for only with the opt-in, with a fake `gh`.
  Then this repository's factory runs with `enforce` on one kind of change, and the record of
  misses is kept in [the history](history/README.md).
- **Size.** Medium, and a change to when a person is asked.
- **Depends on.** A valid record from shadow mode; O8.

### What it will not do, said plainly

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

**Decisions the owner makes before code:**

- **O7. The record that allows `enforce`:** how many labelled samples (a scorer's default is 20),
  the highest share of misses, the number of votes, the size limit of a diff, and whether the
  outcome of a pull request counts as a label.
- **O8. What the runtime may do on the forge** when no person was asked: nothing but the
  description; or turn on auto-merge when the factory opts in. Needed before 0.2.13.
- **O9. The judge's model.** The scorer's own model on the default adapter, as today; or a role
  mapping for scorers, so that the judge can come from another model family than the author's.

## Proposed order

The version numbers are not decided. Enforcement first, because that is where
the documents claim more than the code does; then costs, because every later judgement of the
runtime (reviews, the improvement loop, a model choice) is made from cost figures that are
a lower bound where a turn was cut; then first use on another machine; then the work that needs a design by the
owner; then runs that were never made.

E4 and E5 cannot be closed in a tool that runs as the user's own OS user: such a process can
always write the state store. The aim there is that tampering is detected and that the documents
say exactly what is not stopped, not that tampering becomes impossible.

1. **The log is the truth.** What is left of E1. Eval: a test for each field an agent can still change in the
   manifest.
2. **The human-only guard, said as it is.** The rest of E4; E9 said beside every agent it applies to; the
   small items of E8 (a risk test for a model tier below a declared one, the 500 on a malformed
   address, whether a reviewer can read the author's transcript files). Eval: a test that fails
   today for the malformed `%`; the README's limit names each spelling that still gets through.
3. **Costs that tell the truth.** C1, a turn cut at a limit is counted as "cut, no cost reported" in every
   sum and on Metrics; C2, a machine setting for the turn limits. Eval: a test that fails today, in
   which a cut turn leaves a cost sum unmarked; a limit set in the machine config is the one a turn is cut at.
4. **First use on a machine with an employer credential.** F1 to F8: the real runs of each sign-in, a test that
   validates the README's examples, the exit code, the path in `permission.decided`. Eval: tests for F7
   and the exit code that fail today; one real run with a setup token and one on Linux (V3, F9).
5. **Factory work that fails late.** D2 and D3, and 0.2.10 and 0.2.11 above. Eval: tests that fail today.
6. **The control room.** U2, U3, U5 and U6, and the runs of V4 with them. U1 with the hosted instance.
7. **Runs never made.** None in the code, except D4's benchmark suite for this repository's factory, so
   a proposal can be measured. Runs: V2, V3, V5, and validating one scorer (D5). Each costs model
   credit; they are recorded in [`status.md`](status.md).

## Direction from 2026-12-22: a runtime of one's own, a hosted instance, a shared repository

Decided by the owner on 2026-12-22 and written in
[`design/direction.md`](design/direction.md): each developer runs their own runtime against a
shared repository; one always-on hosted instance runs a validation factory that gates pull
requests, with its control room reached remotely under three roles; one factory shared by
everybody is not planned and stays possible. The control room has no PIN. Plugins see a published
set of events and describe views to [`design/contributions.md`](design/contributions.md). The table
at the end of `direction.md` says which of its parts are built: sign-in with roles and the
validation factory are not.

## After the plugin host: performance that is measured, not claimed

Agreed with the owner on 2026-12-21 as a direction; a design note comes before any code. It is
to be built as a plugin, as the second real user of the host's steps beside posting reviews
([`design/plugins.md`](design/plugins.md)).

**What it is.** A change that claims to be faster is checked by the runtime, as proof checks a
criterion ([`proof.md`](proof.md)): what is measured is declared before the work starts, the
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

## Environments an agent can use and restart

Agreed with the owner on 2026-12-21 as a direction; a design note comes before any
code. The setup command that was its first part is built (`x-ofs.setup`, [`execution.md`](execution.md)).

**As a plugin: environments.** A running instance of the application for the agent to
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
  data ([`principles.md`](principles.md)): it ends with the task, and a time limit covers a task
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
  ([the history](history/agent-messaging.md)) and decided against it for now. What
  is taken from it is the follow-ups above.
- **More than one stage at a time per task.** Several tasks already run in parallel; nothing
  on the list above needs more.
