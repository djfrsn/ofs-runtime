# Contributing

Issues and pull requests are welcome.

## Setup

```sh
git clone https://github.com/djfrsn/ofs-runtime.git
cd ofs-runtime
npm install
npm run check
```

`npm run check` runs the typecheck, the linter and the deterministic tests. They need no model,
no network and no sign-in: agents are played by a scripted fake agent (`src/exec/fake-agent.ts`)
and a mock ACP agent (`test/harness/fixtures/mock-agent.ts`). CI runs the same on every push.

`npm run test:real` drives real agents with the sign-in on your machine and spends model credit.
It never runs in CI. Choose the adapter and model with `OFS_REAL_ADAPTER` and `OFS_REAL_MODEL`.

## Where things are

| Folder | What |
| --- | --- |
| `src/load`, `src/resolve` | Reading a factory folder, validation, `extends` |
| `src/exec` | The executor, the state store and event log, gates, the fake agent |
| `src/harness` | The ACP client, adapters, the agent environment, the permission policy |
| `src/registry`, `src/runtime` | The machine config, factory selection, the runtime assembly |
| `src/cli`, `src/mcp` | The `ofs` command and the MCP server |
| `src/measure` | Scorers and benchmarks |
| `schemas/` | The spec's JSON Schemas (vendored, unmodified) and the schema of `x-ofs` |
| `plugin/` | The Claude Code plugin and its eval suite |

[`docs/architecture.md`](docs/architecture.md) explains how the layers fit.

## Rules of the project

- **Follow the spec.** The pinned version is in `schemas/ofs-0.2.0/SOURCE.md`. Where the spec
  leaves a choice open, take the simplest one and add a row to `docs/decisions.md`.
- **Enforce in code.** If the spec says a runtime must reject what it cannot enforce, reject it.
- **Gates are for people.** Nothing an agent can call may answer a gate, cancel or retry a task.
  `src/mcp` must not import `src/runtime/human.ts` (a test checks this).
- **No credentials.** The runtime never reads, stores or logs a credential value.
- **Say what was run.** `docs/status.md` and the adapter table in the README list real results
  only. Mark anything not run as not run.
- Every new CLI command needs a section in `docs/cli.md` (a test checks this).
