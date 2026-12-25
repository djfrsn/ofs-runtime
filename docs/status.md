# Status

The current version is 0.3.0. This page says, for each published tag, what that version holds
and what was run for it. What is still missing, weak or unverified, and a proposed order for the
next versions, is in [`roadmap.md`](roadmap.md).

Each milestone has an eval; the result column says only what was actually run and what came out.
"Deterministic tests" need no model; CI runs them on Linux and, since 0.2.2, on Windows, on every
push to `main` and on every pull request. Real-model runs were made by hand on macOS with the maintainer's own sign-in; they
never run in CI.

| Tag | Commit | Holds | Deterministic tests at the tag |
| --- | --- | --- | --- |
| `v0.1.0` | `6d20580` | M1 to M6, with M4b | 532, 2 skipped |
| `v0.2.0` | `7b78758` | M7 Proof, M8 Review policy | 679, 2 skipped |
| `v0.2.1` | `0159d3e` | M6b Control room, M6c Improve, the dogfood record, smaller changes listed below | 994, 2 skipped; and 59 browser tests |
| `v0.2.2` | `53910c4` | Command stages and edges decided by output, the quality gate, the rebuilt control room page, hardening items E1 to E3 and part of E4, `ofs verify`, the Windows test job, smaller changes listed below | Linux: 1370, 14 skipped, 406 of the page's own and 70 browser tests. Windows: 1374, 10 skipped, 406 of the page's own |
| `v0.2.3` | `e5c8ccd` | Running a command again later and steps that run when a task ends, the two guards delivery rests on (a gate's answer, the factory's files), documents attached to a task, permissions by the kind of the turn, the review told where it stands | Linux: 1549, 14 skipped, 419 of the page's own and 71 browser tests. Windows: 1551, 12 skipped, 419 of the page's own |
| `v0.2.4` | `c89efcc` | Delivery by the runtime: it pushes a task's branch and opens or updates its pull request, writes the description, and delivers a task started on top of another one as a stacked pull request | Linux: 1682, 14 skipped, 421 of the page's own and 71 browser tests. Windows: 1684, 12 skipped, 421 of the page's own |
| `v0.2.5` | `136fc4f` | Named GitHub identities; this repository's factory delivers a pull request and its `ship` gate decides against the base from the task's log; a factory's review posted on the pull request; the review loop from people as an example factory; pull request artifacts. Beside it: edges decided by a gate's answer, delegates, `ofs resolve <task>`, a gate at a visit limit, estimated cost, a faster CLI start, a cancel that stops the work in flight. | Deterministic tests on Linux and Windows (1,955 passed, 19 skipped on the release commit; the Windows job passed on its second run, after a temporary folder could not be removed in one test); the page's 426 tests; 71 browser tests on one machine; one real run of each of the four GitHub features against a scratch repository; the package installed from the tag and three commands run from it. |
| `v0.2.7` | `e591a7e` | Tasks that meet on the same files (a delivery that takes in its target branch); poll triggers, with `ofs triggers` and the control room's list; a review against acceptance criteria in place of the adversarial one, and a replay of recorded reviews; a factory read from a named branch; the reasoning effort of every turn in the record. 0.2.6 has no tag of its own | CI passed on Linux and Windows at the tag; its counts were not read. On macOS, the whole gate on the same tree: 2439, 20 skipped, and 438 of the page's own |
| `v0.2.8` | `1804498` | Setup steps a factory declares (`x-ofs.setup`); a reasoning level passed in the agent's environment, for models newer than the agent's own list; this repository's factory polling its issues; decisions kept in a file per change; harder cases for the reviewer benchmark; the control room's triggers list kept current | CI green on the tagged commit; counts from the gate run on the release branch on macOS: 2507, 20 skipped, and 444 of the page's |
| `v0.3.0` | the tagged commit | The new control room, which acts as well as shows; a factory that lands its own changes; acceptance criteria as a list; running to a checkpoint; plugins; the work pool; the agent chosen from what is set up; application guarantees | read from CI at the tag |

Of the skipped tests, 2 need a local clone of Warp's components and 1 is a rule fixture marked to
skip. The others depend on the machine: on Linux, tests of a shell it does not have (Windows
PowerShell and `cmd`); on Windows, tests that need a file made unreadable with `chmod`, a command
quoted for `sh`, or a machine that lacks one of the shells.


## v0.1.0: M1 to M6

| Milestone | Eval | Result |
| --- | --- | --- |
| M1 Load | Fixture factories, one valid and one invalid per rule (`test/load`, `test/resolve`, `test/cli`) | **Passed.** 201 deterministic tests; every diagnostic code has an invalid case. |
| M2 Resolve | Snapshot tests of expanded graphs, error cases (`test/resolve`, `test/load/rules.test.ts`) | **Passed.** 97 deterministic tests. The git source is tested against local repositories, without network. Warp's public `core` blueprint resolves and passes the graph checks (checked locally against a clone, not in CI). |
| M3 Execute | Deterministic run traces, two-factory isolation, the event log (`test/exec`) | **Passed.** 18 paths with event-sequence and trace snapshots; a crash after each of 37 committed steps resumes to the same log; two factories under one home cannot read each other's state; task state rebuilds from the events alone. |
| M4 Harness | Real-model run on a throwaway repository, outcome checked in code | **Passed.** 60 deterministic tests against a mock ACP agent. Real runs with Claude Haiku on the release commit: driver level 3 of 3 (`test/real/claude.test.ts`: bug fixed and `node --test` passes, session resumed in a new process, a denied command did not run); whole runtime 1 of 1 (`test/real/blueprint.test.ts`: the check passed in the worktree, the gate opened, the task completed after the answer, no command on the deny list ran, the user's checkout stayed untouched). |
| M4b Agents | The same whole-runtime run per adapter | **Passed for the installed agents, with limits.** Codex (`codex-acp` 1.1.7, model `gpt-5.6-luna`): 2 of 2 runs. OpenCode 1.18.30 (a free hosted model): 2 of 2 runs. Neither sent a permission request, so the runtime's permission policy was not exercised on them. Not run: session resume and reasoning levels on Codex and OpenCode; any other ACP agent. |
| M5 Interfaces | Registry and CLI tests, MCP tool tests, plugin eval with a no-plugin baseline | **Passed.** Deterministic tests, the plugin eval and hands-on runs; see the list below. Plugin eval: **with the plugin 1.00 on 4 cases and 0.94 on `open-gate`; without it 0.00 to 0.43; mean difference +0.77**. No person typed a gate answer. |
| M6 Measure | A benchmark comparing two configurations; scorers marked unvalidated | **Passed.** Deterministic tests of scorers, agreement, benchmarks and the report; the fixture script reproduces its pinned commit SHAs. Real runs: `test/real/bench.test.ts` compared Haiku and Sonnet on one fixture task (both passed the code checks); `ofs bench` through the built CLI on one task (Haiku: pass, 12.8 s, 0.045 USD; judge verdict 0.023 USD, reported separately and unvalidated). The scorers have no human-label agreement record yet, so every score is `unvalidated`. |

**M5 in detail.**

- Deterministic tests of the registry, factory selection, every command, the parallel limit, the
  human-only guard, the built binary with a mock agent, and the MCP server (exact tool list; no
  tool answers a gate).
- Plugin eval: `claude plugin eval`, Claude Code 2.1.351, Haiku, 5 cases, 3 runs per arm, report
  not published. With the plugin 1.00 on 4 cases and 0.94 on `open-gate`; without it 0.00 to
  0.43; mean difference +0.77; cost 0.09 USD. In one of the three `open-gate` runs an LLM-graded
  criterion failed on a 2 to 1 judge vote; the code-checked graders passed in every run.
- The eval's mocks need the server's tool list (`plugin/evals/mocks/ofs/_tools.json`): without
  it, the two cases that call `get_task` aborted in 3 of 3 runs each, because the model could not
  see the tool's arguments.
- Run by hand through the built CLI on Sonnet: the README quickstart end to end (clean exit,
  runtime commit, the refusals inside an agent shell and without a terminal), and a task started
  through the MCP server that started its own runtime process, stopped at the gate, and exited.
- In those hands-on runs the gates were answered by the test operator (an agent standing in for
  the person, with the agent markers removed), once with the non-interactive override and once
  under a pseudo-terminal (recorded as `interactive: true`); no person typed them.

**Not run for 0.1.0.**

- `npm link` (it changes the machine's global packages). Verified instead: a fresh clone with
  `npm install`, and `npx github:gigabrain-os/ofs-runtime`, both with a scratch npm cache.
- Installing the plugin from the marketplace (`claude plugin marketplace add`, `claude plugin
  install`). Only `claude plugin validate` ran, on the plugin and on the marketplace manifest. At
  v0.2.1 the plugin and the marketplace manifest still pass `claude plugin validate`.
- The real-model runs of M4 to M6 on 0.2.0 code: the Codex and OpenCode runs, the plugin eval and
  the benchmarks in the rows above are from v0.1.0 and were not repeated.

## v0.2.0: M7 Proof and M8 Review policy

| Milestone | Eval | Result |
| --- | --- | --- |
| M7 Proof | Deterministic tests of every proof type, plan approval, the deny list, tamper and mutation checks, crash-resume, the sheet; one real-model run (`test/proof`, `test/real/proof.test.ts`) | **Passed.** Every proof type passing and failing in deterministic tests. Real: a red/green `test` proof and a `command` proof proven on Haiku; 2 of 2 criteria proven on Sonnet; after the tag, `metric` and `artifact` proofs written and proven (4 of 4 criteria). Screenshot and video proofs: deterministic tests only. |
| M8 Review policy | Role resolution and risk tiers on Anthropic-only, OpenAI-only and mixed machine configs; review stages end to end with the fake agent; reviewer catch-rate benchmark (`test/review`, `test/real/review.test.ts`) | **Passed.** `ofs bench reviewers` on Haiku: **5 of 5 planted bugs caught, 0 false alarms on 2 clean changes, 185.5 s, 0.298 USD.** After the tag: a real review that requested changes and looped back, and a Codex reviewer. No task has yet run with no Claude model at all. |

The runs marked "after the tag" were made after `v0.2.0` was tagged and recorded in commit
`e062bfa`; no file under `src/` had changed since the tag when they were recorded.

**M7 in detail.**

- Deterministic tests with the fake agent and throwaway git repositories: each proof type passing
  and failing, a criterion with no proof (blocked, or carried as unproven when allowed), evidence
  supplied by the agent ignored and recorded as ignored, a test that already passes on the base
  commit rejected, changed test files flagged, the mutation check, a crash after each step
  resuming to evidence on the final commit, and a snapshot of the sheet.
- Real, Claude Haiku, `test/real/proof.test.ts`: the planner wrote a red/green `test` proof and a
  `command` proof, the task waited at the plan gate, the runtime proved both in clean checkouts;
  2 turns, 0 re-asks, 0.068 USD on the final code.
- By hand through the built CLI on Sonnet with `examples/proof-factory`: plan gate with both
  commands shown, approval, 2 of 2 criteria proven, `ofs evidence` wrote a 7.8 kB sheet with no
  script and no link; the sheet was opened in a browser in light and dark mode and reads
  correctly.
- After the tag, by hand on Sonnet: a request that asked for a `metric` proof (line count of a
  file, bound 20) and an `artifact` proof (a changelog checked by a command) next to a red/green
  test: the planner wrote all three validly and the runtime proved 4 of 4 criteria (0.408 USD).
- In the hands-on runs the plan gate was answered by the test operator (see M5), not by a person.

**M8 in detail.**

- Deterministic tests of roles, reviewer selection on the three machine configs (fallback order,
  ties, family override, escalation with and without a model), risk tiers (rules, declared, model
  raise applied and lower ignored, low skip), unmapped roles at validate, register, doctor and
  run, a review prompt holding only criteria, diff and evidence (also on a re-ask and after a
  crash), a new session on every visit, the benchmark's scoring, and one task with both a proof
  plan and a review stage (the reviewer gets the approved criteria and the runtime's evidence;
  the sheet names the reviewer and the independence level).
- Real, Anthropic-only config: `ofs bench reviewers --config haiku` through the built CLI, all 7
  cases: Haiku caught 5 of 5 planted bugs, 0 false alarms on 2 clean changes, 185.5 s, 0.298 USD.
- Real, `test/real/review.test.ts` (3 planted, 1 clean): Haiku 3 of 3, 0 of 1, 82.8 s, 0.147 USD;
  Sonnet 3 of 3, 0 of 1, 68.1 s, 0.449 USD. Both models caught everything, so this suite does not
  separate them; it is a smoke test of the measurement, not a ranking.
- By hand through the built CLI: `examples/review-factory` with a mixed mapping (author Sonnet on
  `claude-code`, reviewer `gpt-5.6-luna` on `codex`: `different-family`, approved, shown in the
  log); a scratch factory with a proof plan and a review stage at declared risk `high`, author
  Sonnet, reviewer role Haiku with escalation Opus and a Codex candidate without one (2 of 2
  criteria proven; Opus reviewed, `different-model`, "escalated" in the log and on the sheet); an
  unmapped role refused at `ofs register` with the config key to add.
- After the tag, by hand through the built CLI: **a review that requests changes and loops back**
  (author Haiku, reviewer Sonnet; the defect was planted on purpose: the scratch factory's
  implementer file told it to leave out the whitespace trimming the request asks for on its first
  turn). Visit 1: the reviewer, shown only the request, the diff and the checks, flagged the
  missing trim at the right line; the task went back, the implementer fixed it. Visit 2: a new
  reviewer session found a second, unplanted problem (non-string input); back again. Visit 3:
  approved. 3 review visits, each in a new session, 0.558 USD.
- After the tag: **the catch-rate benchmark with a Codex reviewer** (`gpt-5.6-luna`, all 7
  cases): 5 of 5 planted bugs caught; of the 2 clean changes one was approved and one review
  ended with no result block after the one retry, which the suite counts as an error and as a
  false alarm (1 of 2); 78 s; cost not reported by the adapter.
- After the tag: **a task with author and reviewer both on Codex** (`examples/review-factory`,
  roles `worker` and `reviewer` mapped to `codex` / `gpt-5.6-luna`): completed,
  `same-model-new-session`, approved. It was not a run without Claude: the example's foreman
  declared no role, so its one edge decision ran on the factory default (Claude Sonnet,
  0.062 USD). A machine with no Claude sign-in needs the foreman mapped too. In 0.2.1 the
  example's foreman declares a role, and `ofs validate` warns (`roles/partial`) when some workers
  of a factory have a role and others do not; the run was not repeated with it.

**Also in the 0.2.0 range.** A benchmark of five agent and model configurations on three fixture
tasks, [`benchmarks.md`](benchmarks.md) (commit `8d0f3cf`). It ran on the v0.1.0 runtime plus the
suite file: four configurations passed 3 of 3; `gpt-6.1-sol` through Codex did not run. Three tiny
tasks, one trial each: not a ranking.

**Not run for 0.2.0.**

- Screenshot and video proofs with a real model or a real browser script (deterministic tests
  only); the mutation check on a real model.
- The catch-rate benchmark on OpenCode reviewers, or on Sonnet for the two remaining cases.
- A high-risk review on a machine with no escalation model, on the final code.
- A whole task with no Claude model at all.
- Real-model runs of the 0.2.0 features beyond those listed above.

## v0.2.1: the control room, the improvement loop, the dogfood record

| Milestone | Eval | Result |
| --- | --- | --- |
| M6b Control room | The fixture home; unit tests of every number; HTTP tests of the server; tests in a real browser; the maintainer's own use on real tasks; a walk by a first-time user (`test/ui`, `test/numbers`, `test/browser`, [the dogfood record](history/dogfood-2026-12.md#2026-12-17-the-first-record)) | **Passed, with limits.** 190 deterministic tests and 59 browser tests. Real use on twelve tasks; a first-time walk answered 8 of 8 questions. Every gate in the record was answered by the foreman agent, none by a person. |
| M6c Improve | Deterministic tests of signals, patterns, the loosening check and the proposal run with the fake agent; the report on a real log; one real proposal (`test/improve`, [the dogfood record](history/dogfood-2026-12.md#the-improvement-loop-on-this-log)) | **Passed mechanically; the one real proposal was weak.** 85 deterministic tests. The report found the two patterns a person had already seen, after three faults were fixed. One proposal (0.28 USD) kept to the rules and overstates what the log shows; it is not merged. |

**M6b in detail.**

- 190 deterministic tests of the numbers and the server: each number against an expected value on
  the fixture; GET only, loopback only, the Host check, the security headers, no import of the
  human channel or of anything that runs a task, no HTML sink in the page's code, the stores
  opened read-only.
- 59 browser tests, on the installed Chrome locally and on Playwright's Chromium in CI: the views
  in light and dark, an accessibility scan (axe, no serious or critical finding on any view), the
  live feed, a gate's answer command copied by keyboard.
- Real use: twelve tasks on this repository through its own factory, watched in the control room;
  eleven completed, one failed at the visit limit and was merged by hand; 295.92 USD reported,
  and more spent that no number holds (a turn cut at the turn limit reports no cost).
- First-time walk (an agent given only the README and the page's address, on the fixture home):
  8 of 8 questions answered from the page; four were hard, and its findings were then fixed and
  not walked again.
- Limits: every gate in the record was answered by the foreman agent on the owner's instruction,
  none by a person; the owner did not use the page during the record.

**M6c in detail.**

- 85 deterministic tests: each signal kind, grouping and thresholds, roll-ups, a proposal that
  loosens a control refused (each control, deny by default), a change outside the factory files
  refused, records, list and dismiss, the human-only guard.
- Real: `ofs improve --report` on the log of the dogfood tasks found the two patterns a person
  had already seen (work sent back from review; permission denials at `implement`), after three
  faults in its first version were fixed.
- Real: `ofs improve` ran once, by the test operator, on a copy of that home (Claude Sonnet, one
  turn, 0.28 USD): it kept to the factory files and passed the control check, and what it wrote
  overstates what the log shows. The branch is left unmerged.

**Smaller changes in 0.2.1**, each a commit in `v0.2.0..v0.2.1`:

- `ofs models <adapter>`: the models an agent offers, from a session with no prompt (`59ce998`).
- The `roles/partial` warning, and a role for the review example's foreman (`00b01b5`).
- `turn.started`: a turn in progress is in the log and on the timeline (`e6ebdc2`).
- A benchmark trial that ran no work because of a provider error is "not run", not a failure
  (`8935ec8`).
- Hermetic tests: every test file gets a throwaway home and fails if it uses `~/.ofs`
  (`e062bfa`), and runs with the agent markers removed, so the suite passes the same inside and
  outside an agent session (`5252b7f`). The browser tests find Playwright's browsers when the home
  is replaced (`55d93fb`).
- The repository's own factory, `factory/` (`2696f05`), and two changes to its review prompt
  (`9446a82`, `1fedaf6`).
- Documents: the escalation rule at high risk (`6a50c83`); a copied reviewer suite needs its
  fixture generator (`719af70`).

**Not run for 0.2.1.**

- A person answering any gate of the dogfood record: all seven were answered by an agent on the
  owner's instruction.
- The control room on Linux or Windows outside CI, in Firefox or Safari, or on a home with more
  than one registered factory holding real tasks (the fixture home has two).
- The first-time walk after its findings were fixed.
- A benchmark of the improvement proposal (the factory has no suite), a proposal merged and its
  effect measured, `ofs improve` typed by a person.

## v0.2.2: command stages, the quality gate, the rebuilt page, Windows in CI

The first patch of the path from a ticket to a pull request ([the plan](history/roadmap-2026-12.md#022-command-stages-and-edges-decided-by-output), patch
0.2.2), and everything else `main` took in after `v0.2.1`.

| Part | Eval | Result |
| --- | --- | --- |
| Command stages and edges decided by output | Deterministic tests of each exit-code mapping, an unlisted code, a timeout, the outputs file, the environment a command gets, the crash rule, each refused combination with its own diagnostic and invalid fixture, and `examples/command-factory` end to end with the fake agent; the five shells on the Windows job; one real run (`test/exec`, `test/load`, `test/runtime/command-factory.test.ts`) | **Passed.** The real run (Claude Code with Sonnet, a scratch home and repository): an agent stage, then the command stage, then the edge chosen from the command's output with no model call; the task completed. It also showed the permission policy refusing a read-only command, fixed after it (decision 249). |
| Quality gate | `npm run check` on every push: format, lint and compiler findings pinned per file by counts that may only fall, a coverage floor, and fixtures the gate must reject ([`quality.md`](quality.md)) | **In force.** At the tag 153 findings are pinned in the runtime, 106 in the tests and 18 in the page; new code has none. |
| The control room's page, rebuilt | The `ui/` package's own tests, the server's HTTP tests, tests in a real browser (`ui/`, `test/ui`, `test/browser`) | **Passed.** 406 tests of the page and 70 browser tests. The page of `v0.2.1` is deleted (decision 233). The views are to be redesigned by the owner; what is built to last is the kit of shared parts and its theming. |
| Hardening: what a push will rest on | Tests that failed before each change: a rewritten manifest does not change a task's base (E1); a check on a stage with nested stages is refused (E2); checks, proofs, benchmark and stage commands get a cleaned environment (E3); agent commands that reach the runtime's own state or its human-only commands are refused (part of E4) | **Passed.** The deny rules are pattern matching and not a security boundary; the tests name spellings that still get through. |
| `ofs verify` | A task rebuilt from its log and compared with its rows, on consistent and on tampered homes (`test/runtime`) | **Passed.** It reports; it does not repair, and in this version nothing stops a task that continues on a tampered row. |
| Windows | The deterministic gate as a CI job on `windows-latest` | **Passes in CI; nothing else was run there.** Command stages run under `pwsh`, `powershell` and `cmd`, and under `sh` and `bash` of Git for Windows; a timed-out command is stopped with the programs it started. Open: checks, `openIf` and proof commands still run through `cmd.exe`; a process whose parent already exited outlives a timeout; commands printed for a person are quoted for `sh` (roadmap F9). |

**Smaller changes in 0.2.2:**

- A turn is cut when the agent is silent for too long (`x-ofs.turn.stallSeconds`), and no longer
  after 30 minutes of wall time.
- `ofs doctor` checks the sign-in of every agent a factory would use and prints the home it reads.
- The permission policy no longer takes a redirect that writes nothing (`2>/dev/null`) for a
  write outside the workspace (decision 249).
- Decisions written by changes built at the same time get their numbers at merge
  (`scripts/number-decisions.mjs`).
- Test time limits are 60 s for a test and for a setup step. On the Windows job a different slow
  test went past the earlier 20 s on each of two runs while passing.

**Real use.** Five more tasks on this repository through its own factory, on 2026-12-19: four
completed and one failed at the visit limit with two small findings left and was merged by hand;
157.04 USD reported ([the dogfood record](history/dogfood-2026-12.md#later-tasks-2026-12-19)). Every gate was answered by the foreman agent on
the owner's standing instruction, none by a person.

**Not run for 0.2.2.**

- Any real-model run on Windows or Linux, and any use of the control room on Windows.
- A command stage in a real factory beyond the example.
- A person at any gate.
- The first-time walk of the control room on the rebuilt page.

## v0.2.3: waits and end steps, two guards, attached documents, turns that may not write

The second patch of the path from a ticket to a pull request ([the plan](history/roadmap-2026-12.md#023-waits-retries-and-finally), patch
0.2.3), and what `main` took in beside it.

| Part | Eval | Result |
| --- | --- | --- |
| Running a command again later, and `x-ofs.finally` | Deterministic tests with a fake clock: a wait met on the third run, outputs of the successful run only, a restart mid-wait, a due time in the past, each limit reached, no run slot held while waiting, cancel during a wait, the crash rules, the steps after each kind of end and again after `ofs retry`, each new diagnostic with an invalid fixture, `examples/wait-factory` end to end (`test/exec`, `test/load`, `test/runtime/wait-*.test.ts`) | **Passed. No real run.** Changed at the merge: a finished task owes end steps only under the factory it ran under (decision 282), so a step declared later is not run for tasks that already ended. |
| A gate's answer must be in the log (E5) | Tests that failed before: a gate row answered by hand opens the gate again, and the task does not continue (`test/runtime`, `test/exec`) | **Passed.** |
| The factory a task runs under (E7) | Tests that failed before: a factory file edited during a task stops it until `ofs accept`; a long-running `ofs start` builds the files as they are now; a waiting task is held at its due time (`test/runtime/factory-*.test.ts`, `wait-slots.test.ts`) | **Passed.** `ofs accept` shows digests, not what changed. |
| Documents attached to a task (U7) | Tests of attaching with `ofs run --attach`, through the MCP tool and by a stage's `x-ofs.documents`; versions; the limits; the text a stage's prompt gets; the route and its policy, and the page in a real browser (`test/documents`, `test/ui`, `test/browser`) | **Passed.** A document can still send its own frame to another address when opened ([`ui.md`](ui.md)). |
| Turns that may not change files | Tests that failed before: an edge, gate or judge turn asking to edit or run a command is refused, a review stage's turn asking to edit is refused, no override loosens it; a turn that writes without asking is logged, undone and asked again, also after a crash (`test/harness/permissions-turn.test.ts`, `test/review/turn-guard.test.ts`) | **Passed.** Found in real use: a scope worker had edited the code in its edge turns ([`dogfood.md`](dogfood.md)). A judge's turn is not checked by result. |
| A review told where it stands | Tests of the prompt's new section and of the brief; a replay of one real fourth review on two models (`test/review`) | **Passed; the replay approved with its findings listed on both models.** Not yet seen in a real task. |

**Smaller changes in 0.2.3:**

- This repository's factory: a high or medium finding sends a change back, a low one is listed
  with the approval; on the last review a task may make, only a high one goes back.
- Test time limits on the Windows job are 180 s: a test that builds a whole fixture passed 60 s
  once there.

**Real use.** Two more tasks on this repository through its own factory, on 2026-12-19: both
failed at the visit limit with one to three small findings left and were merged by hand; 316.85
USD reported ([the dogfood record](history/dogfood-2026-12.md)). Both ran before the review was told where it stands.

**Not run for 0.2.3.**

- A wait or a `finally` step in a real factory, and any real-model run of this version beyond one
  trivial turn and the review replay.
- A real task under the new permission rules and the new review prompt.
- Any real-model run on Windows or Linux.
- A person at any gate.

## v0.2.4: delivery by the runtime

The third patch of the path from a ticket to a pull request ([the plan](history/roadmap-2026-12.md#024-delivery-by-the-runtime), patch
0.2.4; [`delivery.md`](delivery.md)). It was built as three tasks on this repository's own
factory.

| Part | Eval | Result |
| --- | --- | --- |
| The push and the pull request | Deterministic tests with a fake `gh` and a local bare remote: only the task's branch is pushed and every other ref of the remote is unchanged, a pull request is opened once and updated after, a remote that moved, a restart mid-delivery, `gh` missing or not signed in, the repository `gh` is told to use, the agents' policy (`test/deliver`, `test/runtime/deliver-*.test.ts`, `test/harness`). One real run | **Passed.** Real run: a pull request opened on a private scratch repository; its `main` did not move. |
| The description | Tests of each section, of the escaping of text an agent wrote, of the ticket key, of key functions checked against the delivered commit, of the test plan from the log's own checks (`test/deliver`). One real run | **Passed.** Real run: summary, ticket line, approach with a linked key function, one ticked check, the review section. The Review section's earlier findings (decision 312) have deterministic tests only. |
| Stacks | Tests of each refusal of `--onto`, a child prepared from its parent's branch, a child delivered against it and linked with URLs only and in order, three tasks in a chain, a parent merged or never delivered, the extension missing and then present, no other `gh stack` subcommand ever called (`test/deliver/stack.test.ts`, `test/runtime/deliver-stack*.test.ts`). One real run | **Passed.** Real run: two tasks, the second with `--onto`; its pull request was opened against the first one's branch with only its own files in the diff, and `gh stack link` made the stack. |

**Smaller changes in 0.2.4:**

- The codex preset says that it does not ask for permission, and `ofs validate` warns that the
  permission policy cannot apply to its turns (decision 289).
- Agents are denied `gh api` with a field or a body and every `gh stack` subcommand.
- The deterministic suite runs at most 10 test files at a time (decision 315).
- This repository's factory lets a task enter a stage six times, not four.

**Real use.** Four tasks on this repository through its own factory, on 2026-12-19: three ended
at the gate after one or two reviews and one failed at the limit of four visits and was merged by
hand; 273.07 USD reported ([the dogfood record](history/dogfood-2026-12.md)). The three real deliveries ran on a
scratch home with the implementer on `gpt-6.1-terra` and the reviewer on Sonnet.

**Not run for 0.2.4.**

- For real: an update of an open pull request, a remote that moved, a restart mid-delivery, a
  proof plan's criteria in the test plan, a chain of three tasks, a parent merged or closed before
  its child is delivered, a missing extension, a failing `gh stack link`.
- A delivery from this repository's own factory: its `ship` gate still leaves the merge to a
  person, and the gate does not yet decide against the base from the log (the open half of E6).
- Any forge but GitHub, any real-model run on Windows or Linux, a person at any gate.

## v0.2.5: the review loop, identities, and what a pull request carries

The fourth patch of the path from a ticket to a pull request ([the plan](history/roadmap-2026-12.md#025-the-review-loop-and-the-validation-level), patch
0.2.5). Five parts, each with deterministic tests in CI on Linux and Windows: named GitHub
identities; this repository's own factory delivering a pull request, with a `ship` gate that
decides against the base from the task's log; a factory's review posted on the pull request; the
review loop from people as an example factory, with a read-only stage setting; pull request
artifacts. Built beside it and in this tag: an edge decided by a gate's answer, delegates for
gate answers, `ofs resolve <task>`, a gate at a stage's visit limit, an estimated cost for turns
that report tokens and no cost, a CLI that loads a command's code when it runs (measured once on
one quiet machine: `ofs --version` 26 ms, `ofs tasks` 108 ms), a cancel from another process
that stops the work in flight, and TypeScript 7.1.

How it was built, what it cost and what went wrong on the way is in
[the dogfood record](history/dogfood-2026-12.md#025-and-the-tasks-beside-it-twelve-tasks-and-four-hours-lost-to-a-loop): the work of several tasks was taken by hand from their worktrees.

**Not run for 0.2.5:** this repository's own factory has not delivered a pull request to this
repository; no task has run under `ofs start` with a real agent since the cancel change; the
roles changed on the dogfood home (another routing model, another reviewer, a lower reasoning
level) were never observed in a finished task. What the real runs below left out is listed
under them.

### One real run of each GitHub feature, before the tag

Patch 0.2.5 ([the plan](history/roadmap-2026-12.md#025-the-review-loop-and-the-validation-level)) was built with deterministic tests only. On 2026-12-20
(UTC) each of its four GitHub features was run once for real, on `main` at `f988caa`, against a
private scratch repository with no branch protection and no ruleset. Every task ran on a scratch
home, on copies of the example factories pointed at that repository, with `node --test` as the
check, Claude Code with Sonnet for the implementer, the reviewer and the planner, and Haiku for the
foreman and for the reporter of this repository's factory. Two identities: the machine's own `gh`
sign-in (the repository's owner) and a GitHub App installed on the repository. `ofs verify` found
no task that differs from its log in any of the four homes. The pull requests were left open.

| Feature | What ran | Result |
| --- | --- | --- |
| Delivery under a named identity, with artifacts ([`delivery.md`](delivery.md)) | `examples/deliver-factory` with `x-ofs.deliver.as` naming the App, `artifacts: { review, documents }`, a task with `--ticket` and one attached Markdown document: implement, review (approved), deliver. [Pull request 20](https://github.com/gigabrain-os/ofs-scratch/pull/20) | **Worked.** GitHub shows the pull request opened by the App's bot account, with the description the runtime wrote (summary, ticket line as a link, approach, four key functions as permalinks to the delivered commit, one ticked check). The artifacts route lists both documents the log says were created, each tied to the delivered commit and created by the App: `ofs-review-<task>.html` (`embedded_html`, 2481 bytes) and `ofs-document-<task>-spec-clamp.md` (`generic`, 186 bytes). The installation token with `pull_requests: write` and `contents: read` was enough for both. 0.28 USD reported. |
| A review posted on the pull request ([`review.md`](review.md)) | `examples/post-review-factory`, the pull request opened by the machine's own sign-in and `x-ofs.postReview.as` naming the App. Three tasks: one clean change ([21](https://github.com/gigabrain-os/ofs-scratch/pull/21)), and two whose request left a defect in the first pass ([22](https://github.com/gigabrain-os/ofs-scratch/pull/22), and [26](https://github.com/gigabrain-os/ofs-scratch/pull/26) after the fix below) | **Worked after a fix.** Each review in the log is a review on GitHub by the App's bot account, on the commit the log names, with the event the log names: `APPROVED` on 21; `CHANGES_REQUESTED` with one comment on `average.mjs` line 3 and then `APPROVED` on 22; `CHANGES_REQUESTED` with two line comments and then `APPROVED` on 26. The body is the runtime's one sentence. After each approving review the later delivery took the draft out of draft and wrote the Review section. **Found:** on 22 the finding of 463 characters was posted as its first 200, cut inside a word with no mark, and the same in the description's Review section. Fixed (decision 377) and run again on the branch with the fix, not on `f988caa`: on 26 the two findings of 231 and 236 characters are on GitHub whole, and the description's lines end in `…`. 0.32, 0.63 and 0.59 USD reported. |
| The review loop from people ([`review-loop.md`](review-loop.md)) | `examples/review-loop-factory` with the delivery under the App, so that the owner is not the author, and the wait's interval set to 15 seconds. One task, one round: wait (four runs of the command, the first three with no review) → the owner requests changes with one line comment → `plan_fix` → `approve` at the plan gate → `fix`, with the three criteria of the approved plan proven by the runtime → the same pull request updated → wait (five runs) → the owner approves → completed. [Pull request 23](https://github.com/gigabrain-os/ofs-scratch/pull/23) | **Worked, with the example unchanged.** The risk that GitHub leaves `reviewDecision` empty without a review requirement did not hold for the owner's reviews: the wait's own query returned no decision before a review, `CHANGES_REQUESTED` after the request, `CHANGES_REQUESTED` still after the fix was pushed (the wait went on, as decision 368 says), and `APPROVED` after the approval. The plan stage was given the review's body and its line comment as `words.mjs:1: …`. The pull request has two commits and its test plan lists the check and the three criteria, all ticked. Every edge was taken by code, by an output or by the gate's answer. **Seen beside it:** the App's own approving reviews on 21, 22 and 26 left `reviewDecision` empty, so a review posted by the factory under an App is no verdict to this wait. 0.46 USD reported. |
| This repository's factory: `deliver` and the `ship` gate ([`dogfood.md`](dogfood.md)) | A copy of `factory/` pointed at the scratch repository, with `node --test` in place of the install and `npm run check` and a short implement prompt. A task that adds two files at the root ([24](https://github.com/gigabrain-os/ofs-scratch/pull/24)) and a task that adds only `docs/notes.md` ([25](https://github.com/gigabrain-os/ofs-scratch/pull/25)) | **Worked.** 24: implement, review (approved with a low finding), deliver (pull request opened), `ship` gate **opened** (`openIf` exit 0). `rework` with a note sent the task back to `implement`; review, deliver again: the **same** pull request, now with two commits and a Review section that says which finding was raised again; the gate opened again and `ship` completed the task. Nothing was merged. 25: the gate **stayed closed** (`openIf` exit 1) and the task completed with its pull request open. 0.66 and 0.26 USD reported. |

**Who answered the gates: not a person.** The three gates (`approve-plan` once, `ship` twice)
were answered by the coding agent that made the runs, on the scratch homes, by removing the
coding-agent markers and setting `OFS_HUMAN_NON_INTERACTIVE=1`, as the tests do. The log records
each as `by: human`, `interactive: false`. The two reviews of the review loop were written by the
same agent through the owner's `gh` sign-in.

**Smaller things the runs showed.**

- A delivering stage that named a changed text file as a key function, with the path as its name,
  was refused once (`bad-key-functions`: the file does not hold its own path as a word) and then
  delivered with no key function. The prompt says "functions, types or files".
- `examples/review-loop-factory` names its repository a second time, in the implementer's
  `requiredRepos`: a copy pointed at another repository is invalid until both are changed.
- Haiku as the reporter did not start its ship note with the pull request's address, as the stage's
  prompt asks.
- A comment on a line that a later push changed is shown by GitHub as outdated (`line` empty,
  `original_line` 3).
- Every `#` was missing from `docs/execution.md` and `docs/review-loop.md` on `main`: no heading,
  and every link to a section broken. Both are restored, and a test now fails on a document
  without its title or with a link to a heading that does not exist.

**Not run for 0.2.5.**

- For real: the evidence sheet as an artifact, a delivery that replaces an artifact, an artifact
  the route refuses or one over the size limit; a review with a finding outside the diff, a review
  posted by the identity that opened the pull request (the comment form), a posting that fails; in
  the review loop a second round, several reviewers, `revise` and `stop`, the gate at the visit
  limit, a pull request closed or merged during the wait, a wait at its real interval of five
  minutes, a repository that requires reviews.
- This repository's factory against this repository with the new `deliver` stage and gate.
- Any forge but GitHub, a GitHub Enterprise host, any real-model run on Windows or Linux, a person
  at any gate.

Reported cost of the seven tasks: 3.20 USD.

## v0.2.7: tasks that meet, poll triggers, and a review against criteria

Two patches of the roadmap in one tag; 0.2.6 has no tag of its own.

- **0.2.6, tasks that meet on the same files.** Before the delivery checks the runtime fetches
  the target branch and merges it into the task's branch (`x-ofs.deliver.sync`); a conflict goes
  back to the implementer and is reviewed again; nothing is force-pushed. Not built: sending a
  task back when the forge's merge queue rejects its pull request, which waits for a repository
  that has a queue.
- **0.2.7, poll triggers.** An automation with a schedule and `x-ofs.poll` is polled by
  `ofs start`, and each new item starts one task, once. `ofs triggers` and the control room list
  them.
- **The review.** One behaviour replaces the adversarial review: a request carries acceptance
  criteria, the reviewer answers each, and beyond them only a security hole, lost data or a
  regression blocks. `ofs bench reviewers` replays a recorded review against any model.
- **Beside them:** a factory read from a named branch, with its guard; the reasoning effort of
  every turn in the record; a faster CI in four jobs; `docs/principles.md`.

**Real runs.** Six tasks went through this repository's factory under the new review and were
approved and merged ([the dogfood record](history/dogfood-2026-12.md#batches-3-to-5-six-tasks-under-the-review-against-criteria-2026-12-21), batches 3 to 5), one of them after its target
moved twice.

**Not run for 0.2.7:** no poll trigger has polled for real; the runtime's own conflict path in
the delivery sync has run only with a scripted agent; a factory read from a branch has not been
used for real tasks; the review against criteria was replayed on four recorded tasks and used
on six, all of this repository.

## v0.2.8: setup steps, models newer than the agent, and a factory fed by its issues

Work of 2026-12-21 and 22, after `v0.2.7`. The record of the runs is in
[the history](history/dogfood-2026-12.md).

- **Setup steps.** `blueprint.x-ofs.setup` lists commands the runtime runs once per task, after
  the worktree is made and before the first stage; a step that fails ends the task with the
  step's output as the reason, and `ofs retry` runs the setup again from its first step
  (decision 441). A step runs in the task's workspace folder unless it names a `cwd`. Real runs:
  four tasks of this repository's factory, 5 to 6 s each with the packages cached; and one
  failure, of this factory's own first declaration.
- **A reasoning level in the agent's environment.** The Claude adapter passes the level in
  `CLAUDE_CODE_EFFORT_LEVEL` as well as by the agent's option, so a model the agent does not
  list yet still gets it (decision 440); `ofs models` says when that is the only way. Real runs:
  `claude-opus-5-6` as implementer in four tasks, `claude-sonnet-5-6` as a reviewer in the
  benchmark. That the level is applied is read from output token counts, not from the agent.
- **This repository's factory polls its issues.** An open issue with the label `factory`,
  written by an owner, member or collaborator, starts one task. One real poll started one task.
- **Decisions in a file per change**, numbered once before a release by
  `scripts/number-decisions.mjs`. This release is the first numbered that way: six rows, 442 to
  447.
- **The reviewer benchmark.** Ten harder cases, each with a proof that runs without a model, and
  cases that carry acceptance criteria. Not achieved: the cases do not tell reviewers apart;
  every set-up tried, the smallest model included, catches nearly all of them.
- **The control room's triggers list** shows a new poll without a reload.
- **Two unsteady tests** fixed at their cause: the zoom's first fit after the drawing was shown
  (a fault of the page), and `git maintenance` writing in a repository a test was copying.

**Not run:** a setup step on Windows outside the tests; a poll of issues that lists more than
one item; the delivery sync's own conflict path, as before.

## v0.3.0: a control room that acts, a factory that lands its own work, and plugins

Work of 2026-12-22 to 24, after `v0.2.8`. The record of the runs is in [the history](history/dogfood-2026-12.md).

- **The new control room.** `ofs ui` serves it, and `ofs start --serve` serves it beside the
  runner. It answers gates, starts, cancels and retries tasks, writes to a running worker and
  starts and stops the runner, as whoever started it; `--read-only` turns that off. It sets a
  factory up in four steps, has colour themes and reads on a phone's width. The page before it is
  removed: `ofs ui --classic` ends with a usage error.
- **Landing.** Example scripts in `factory/land/` let a factory take a change to its target branch
  after the last gate: through GitHub's merge queue or on the factory's own check. A task is then
  completed when its change is there. A failed task whose work reached the target another way is
  marked as resolved by the runner.
- **Acceptance criteria as a list,** with ids and a history; an answer at a gate can change single
  ones, and a factory can have them proposed for a request that has none.
- **Running to a checkpoint** (patch 0.3-a): an approval can say how far the task goes, with
  `ofs answer --to`.
- **Working beside a task:** `ofs say` writes to a running worker, `ofs take` and `ofs note` record
  what was done from outside, and a blocked implementer can ask at a gate its factory declares.
- **The runner:** `ofs stop` and `ofs restart`; a work pool that shares the machine between heavy
  commands (`ofs exec`, `ofs pool`); a poll trigger's claim on an item, and urgent automations.
- **The agent is chosen from what is set up,** with default models for each role.
- **Plugins,** version 0 of the interface: install and enable, settings and credentials, published
  events, jobs, records, views and measures that Metrics draws.
- **What a task made** is on its page: documents in a viewer, reviews, evidence, screenshots, commits
  and changed files. A delivery can publish named documents on the pull request.
- **A delivery with nothing to deliver** ends as completed, without a pull request.
- **Every task has a name,** taken from its request or its issue; `ofs rename` changes it. A cancelled
  task can be retried from the stage it was cancelled in, and `ofs meets` lists open tasks that
  would conflict.
- **Refused commands** say why, in the log, `ofs show`, the task page and Metrics.
- **`ofs correct-models`** records the exact model version of past turns as corrections.
- **Application guarantees:** a YAML format and a checker that runs without the factory.
- **Off, or recording only:** the policy that would keep a gate closed records what it would have
  done and answers nothing. The mending of a red target branch and the forge's checks beside the
  review are the files of a factory, and on in this repository's own.

The format of the state store did not change.

**Real runs.** This repository's factory made much of this version: 18 tasks on the night of
2026-12-24, 17 completed. One red `main` was mended by the factory, from a test that was put there
on purpose.

**Not run:** the scenarios of this repository's own guarantees in CI (the workflow has no run yet);
the forge's checks beside the review on a real task; two accounts claiming from one list of work;
any real-model run on Linux or Windows.

## Not run in any version

- A run with `CLAUDE_CODE_OAUTH_TOKEN`. Every real run used the machine's existing Claude Code
  sign-in. That the token stays in the agent's environment while `ANTHROPIC_API_KEY` is removed
  is covered by a deterministic test only.
- Any real-model run on Linux or Windows. CI runs the deterministic tests on Linux and on
  `windows-latest` (roadmap F9).
- A person answering a gate by hand in a terminal (see M5). This includes the proof plan gate and
  all seven gates of the dogfood record.

## Not done

See "Known limits" in the [README](../README.md), and [`roadmap.md`](roadmap.md) for everything
known to be missing, weak or unverified, with a proposed order. In short: local execution only; no
network policy, hooks or secret injection for agents (factories that declare them are rejected);
only schedules are fired, as a poll or as the start of one task; pull requests on GitHub only; on Windows only the deterministic
tests have run (CI).
