# Status

| Milestone | Eval | Result |
| --- | --- | --- |
| M1 Load | fixture factories, one valid and one invalid per rule (`test/load`, `test/resolve`, `test/cli`) | passed: 201 deterministic tests; every diagnostic code has an invalid case |
| M2 Resolve | snapshot tests of expanded graphs, error cases | not started |
| M3 Execute | deterministic run traces, two-factory isolation | not started |
| M4 Harness | real-model benchmark on a throwaway repo | in progress: 60 deterministic tests pass; driver-level real-model run with Haiku passed 3 of 3 (bug fixed and tests pass, session resumed, denied command not run); the run with a gate waits for M3 |
| M4b Agents | same benchmark per adapter | not started |
| M5 Interfaces | registry tests, MCP tool tests, plugin eval | not started |
| M6 Measure | benchmark comparing two configurations | not started |
