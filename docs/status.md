# Status

Version 0.1.0. Each milestone has an eval; the result column says what was actually run and
what came out. "Deterministic tests" need no model and run in CI on every push (531 tests at
v0.1.0, 2 skipped: both need a local clone of Warp's components, which are not bundled). Real-model
runs were made by hand on macOS with the maintainer's own sign-in; they never run in CI.

| Milestone | Eval | Result |
| --- | --- | --- |
| M1 Load | Fixture factories, one valid and one invalid per rule (`test/load`, `test/resolve`, `test/cli`) | **Passed.** 201 deterministic tests; every diagnostic code has an invalid case. |
| M2 Resolve | Snapshot tests of expanded graphs, error cases (`test/resolve`, `test/load/rules.test.ts`) | **Passed.** 97 deterministic tests. The git source is tested against local repositories, without network. Warp's public `core` blueprint resolves and passes the graph checks (checked locally against a clone, not in CI). |
| M3 Execute | Deterministic run traces, two-factory isolation, the event log (`test/exec`) | **Passed.** 18 paths with event-sequence and trace snapshots; a crash after each of 37 committed steps resumes to the same log; two factories under one home cannot read each other's state; task state rebuilds from the events alone. |
| M4 Harness | Real-model run on a throwaway repository, outcome checked in code | **Passed.** 60 deterministic tests against a mock ACP agent. Real runs with Claude Haiku: driver level 3 of 3 (bug fixed and `node --test` passes, session resumed in a new process, a denied command did not run); whole runtime 1 of 1 (`test/real/blueprint.test.ts`: the check passed in the worktree, the gate opened, the task completed after the human answer, no command on the deny list ran, the user's checkout stayed untouched). |
| M4b Agents | The same whole-runtime run per adapter | **Passed for the installed agents, with limits.** Codex (`codex-acp` 1.1.7, model `gpt-5.6-luna`): 2 of 2 runs. OpenCode 1.18.30 (a free hosted model): 2 of 2 runs. Neither sent a permission request, so the runtime's permission policy was not exercised on them. Not run: session resume and reasoning levels on Codex and OpenCode; any other ACP agent. |
| M5 Interfaces | Registry and CLI tests, MCP tool tests, plugin eval with a no-plugin baseline | **Passed.** Deterministic tests of the registry, factory selection, every command, the parallel limit, the human-only guard, the built binary with a mock agent, and the MCP server (exact tool list; no tool answers a gate). Plugin eval (`claude plugin eval`, Claude Code 2.1.351, Haiku, 5 cases, 1 run per arm, report not published): **with the plugin 1.00 on all 5 cases; without it 0.00 to 0.43; mean difference +0.74**; cost 0.03 USD. A first run scored 3 of 5 with the plugin because the eval's mocks did not carry the tools' input schemas; that was a defect of the eval suite, fixed by `plugin/evals/mocks/ofs/_tools.json`. Run by hand through the built CLI on Sonnet: the README quickstart end to end (clean exit, runtime commit, human-only refusals), and a task started through the MCP server that started its own runtime process, stopped at the gate, and exited. |
| M6 Measure | A benchmark comparing two configurations; scorers marked unvalidated | **Passed.** Deterministic tests of scorers, agreement, benchmarks and the report; the fixture script reproduces its pinned commit SHAs. Real runs: `test/real/bench.test.ts` compared Haiku and Sonnet on one fixture task (both passed the code checks); `ofs bench` through the built CLI on one task (Haiku: pass, 12.8 s, 0.045 USD; judge verdict 0.023 USD, reported separately and unvalidated). The scorers have no human-label agreement record yet, so every score is `unvalidated`. |

## Not done in 0.1.0

See "Known limits" in the [README](../README.md). In short: local execution only; no network
policy, hooks or secret injection (factories that declare them are rejected); automations are
validated but never fired; no pull requests; Windows untested.
