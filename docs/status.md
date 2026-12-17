# Status

Version 0.1.0. Each milestone has an eval; the result column says what was actually run and
what came out. "Deterministic tests" need no model and run in CI on every push (532 tests at
v0.1.0, 2 skipped: both need a local clone of Warp's components, which are not bundled). Real-model
runs were made by hand on macOS with the maintainer's own sign-in; they never run in CI.

| Milestone | Eval | Result |
| --- | --- | --- |
| M1 Load | Fixture factories, one valid and one invalid per rule (`test/load`, `test/resolve`, `test/cli`) | **Passed.** 201 deterministic tests; every diagnostic code has an invalid case. |
| M2 Resolve | Snapshot tests of expanded graphs, error cases (`test/resolve`, `test/load/rules.test.ts`) | **Passed.** 97 deterministic tests. The git source is tested against local repositories, without network. Warp's public `core` blueprint resolves and passes the graph checks (checked locally against a clone, not in CI). |
| M3 Execute | Deterministic run traces, two-factory isolation, the event log (`test/exec`) | **Passed.** 18 paths with event-sequence and trace snapshots; a crash after each of 37 committed steps resumes to the same log; two factories under one home cannot read each other's state; task state rebuilds from the events alone. |
| M4 Harness | Real-model run on a throwaway repository, outcome checked in code | **Passed.** 60 deterministic tests against a mock ACP agent. Real runs with Claude Haiku on the release commit: driver level 3 of 3 (`test/real/claude.test.ts`: bug fixed and `node --test` passes, session resumed in a new process, a denied command did not run); whole runtime 1 of 1 (`test/real/blueprint.test.ts`: the check passed in the worktree, the gate opened, the task completed after the answer, no command on the deny list ran, the user's checkout stayed untouched). |
| M4b Agents | The same whole-runtime run per adapter | **Passed for the installed agents, with limits.** Codex (`codex-acp` 1.1.7, model `gpt-5.6-luna`): 2 of 2 runs. OpenCode 1.18.30 (a free hosted model): 2 of 2 runs. Neither sent a permission request, so the runtime's permission policy was not exercised on them. Not run: session resume and reasoning levels on Codex and OpenCode; any other ACP agent. |
| M5 Interfaces | Registry and CLI tests, MCP tool tests, plugin eval with a no-plugin baseline | **Passed.** Deterministic tests of the registry, factory selection, every command, the parallel limit, the human-only guard, the built binary with a mock agent, and the MCP server (exact tool list; no tool answers a gate). Plugin eval (`claude plugin eval`, Claude Code 2.1.351, Haiku, 5 cases, 3 runs per arm, report not published): **with the plugin 1.00 on 4 cases and 0.94 on `open-gate`; without it 0.00 to 0.43; mean difference +0.77**; cost 0.09 USD. In one of the three `open-gate` runs an LLM-graded criterion failed on a 2 to 1 judge vote; the code-checked graders passed in every run. The eval's mocks need the server's tool list (`plugin/evals/mocks/ofs/_tools.json`): without it, the two cases that call `get_task` aborted in 3 of 3 runs each, because the model could not see the tool's arguments. Run by hand through the built CLI on Sonnet: the README quickstart end to end (clean exit, runtime commit, the refusals inside an agent shell and without a terminal), and a task started through the MCP server that started its own runtime process, stopped at the gate, and exited. In those hands-on runs the gates were answered by the test operator (an agent standing in for the person, with the agent markers removed), once with the non-interactive override and once under a pseudo-terminal (recorded as `interactive: true`); no person typed them. |
| M6 Measure | A benchmark comparing two configurations; scorers marked unvalidated | **Passed.** Deterministic tests of scorers, agreement, benchmarks and the report; the fixture script reproduces its pinned commit SHAs. Real runs: `test/real/bench.test.ts` compared Haiku and Sonnet on one fixture task (both passed the code checks); `ofs bench` through the built CLI on one task (Haiku: pass, 12.8 s, 0.045 USD; judge verdict 0.023 USD, reported separately and unvalidated). The scorers have no human-label agreement record yet, so every score is `unvalidated`. |
| M8 Review policy (0.2.0, in progress) | Role resolution and risk tiers on Anthropic-only, OpenAI-only and mixed machine configs; review stages end to end with the fake agent; reviewer catch-rate benchmark (`test/review`, `test/real/review.test.ts`) | **Passed.** Deterministic tests of roles, reviewer selection (fallback order, ties, family override, escalation with and without a model), risk tiers (rules, declared, model raise applied and lower ignored, low skip), unmapped roles at validate, register, doctor and run, a review prompt with only criteria, diff and evidence (also on a re-ask and after a crash), a new session on every visit, and the benchmark's scoring (catch, miss, wrong file, false alarm). Real run, once, through `test/real/review.test.ts` on the `claude-code` adapter (3 planted cases, 1 clean): **Haiku caught 3 of 3, 0 false alarms of 1, 73.3 s, 0.137 USD; Sonnet caught 3 of 3, 0 false alarms of 1, 56.8 s, 0.427 USD.** Four cases are too few to rank the two models. Not run: the two other planted cases and the other clean control; any reviewer on Codex or OpenCode; a review stage of a whole factory on a real model. |

## Not run

- `npm link` (it changes the machine's global packages). Verified instead: a fresh clone with
  `npm install`, and `npx github:djfrsn/ofs-runtime`, both with a scratch npm cache.
- Installing the plugin from the marketplace (`claude plugin marketplace add`, `claude plugin
  install`). Only `claude plugin validate` ran, on the plugin and on the marketplace manifest.
- A run with `CLAUDE_CODE_OAUTH_TOKEN`. Every real run used the machine's existing Claude Code
  sign-in. That the token stays in the agent's environment while `ANTHROPIC_API_KEY` is removed
  is covered by a deterministic test only.
- Any real-model run on Linux or Windows. CI runs the deterministic tests on Linux.
- A person answering a gate by hand in a terminal (see M5).

## Not done in 0.1.0

See "Known limits" in the [README](../README.md). In short: local execution only; no network
policy, hooks or secret injection (factories that declare them are rejected); automations are
validated but never fired; no pull requests; Windows untested.
