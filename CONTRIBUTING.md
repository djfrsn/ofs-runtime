# Contributing

Issues and pull requests are welcome.

## Setup

```sh
git clone https://github.com/djfrsn/ofs-runtime.git
cd ofs-runtime
npm install
npm install --prefix ui
npm run check
```

`npm run check` is the quality gate: the typecheck, the formatter, the linter and the other
pinned checks, the deterministic tests with a coverage floor, and the gate of the page's package
in `ui/`. [`docs/quality.md`](docs/quality.md) says what each part rejects and how the pins work:
new code meets every rule, and the count of old findings may only fall. They need no model,
no network and no sign-in: agents are played by a scripted fake agent (`src/exec/fake-agent.ts`)
and a mock ACP agent (`test/harness/fixtures/mock-agent.ts`). CI runs the same on every push.

They are hermetic in their environment too: every test file starts with a throwaway home
directory and without the agent markers of the shell that ran the suite (`OFS_AGENT_SESSION`,
`CLAUDECODE`, ..., `OFS_HUMAN_NON_INTERACTIVE`; `test/helpers/`), so `npm run check` gives the
same result in your terminal and inside a coding agent. A test that needs a marker sets it
itself; `test/hermetic-env.test.ts` fails if a test reads one from the surrounding environment.

`npm run test:real` drives real agents with the sign-in on your machine and spends model credit.
It never runs in CI. Choose the adapter and model with `OFS_REAL_ADAPTER` and `OFS_REAL_MODEL`.

## Where things are

| Folder                        | What                                                                                                                        |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `src/load`, `src/resolve`     | Reading a factory folder, validation, `extends`                                                                             |
| `src/exec`                    | The executor, the state store and event log, gates, the fake agent                                                          |
| `src/harness`                 | The ACP client, adapters, the agent environment, the permission policy                                                      |
| `src/deliver`, `src/identity` | The push and the pull request, and the GitHub identity a delivery acts as                                                   |
| `src/registry`, `src/runtime` | The machine config, factory selection, the runtime assembly                                                                 |
| `src/cli`, `src/mcp`          | The `ofs` command and the MCP server                                                                                        |
| `src/measure`                 | Scorers and benchmarks                                                                                                      |
| `src/documents`               | Documents attached to a task: the rules, the events, the prompt section, HTML to text                                       |
| `schemas/`                    | The spec's JSON Schemas (vendored, unmodified) and the schema of `x-ofs`                                                    |
| `plugin/`                     | The Claude Code plugin and its eval suite                                                                                   |
| `src/ui`, `ui/`               | The control room: its server (`src/ui`) and its page's package (`ui/`)                                                      |
| `bombadil/`                   | Random exploration of the control room's page, run nightly when main changes or by hand ([`README.md`](bombadil/README.md)) |
| `quality/`, `tools/oxlint/`   | The quality gate: pins, fixtures, and the vendored lint plugin                                                              |

[`docs/architecture.md`](docs/architecture.md) explains how the layers fit.

## Rules of the project

- **Design against the principles.** [`docs/principles.md`](docs/principles.md) names the six
  properties of the project: generalizable, extensible, robust, observable, built for
  developers and agents, scoped work. A change that gives one up says so in `docs/decisions.md`.
- **Follow the spec.** The pinned version is in `schemas/ofs-0.2.0/SOURCE.md`. Where the spec
  leaves a choice open, take the simplest one and add a row to `docs/decisions.md`.
- **Enforce in code.** If the spec says a runtime must reject what it cannot enforce, reject it.
- **Gates are for people.** Nothing an agent can call may answer a gate, cancel or retry a task.
  A gate may also be answered by a delegate a person declared (`ofs answer --as`,
  [`docs/cli.md`](docs/cli.md#who-can-answer-a-gate)), through the CLI and nothing else.
  `src/mcp` must not import `src/runtime/human.ts` or `src/runtime/delegate.ts` (a test checks
  this).
- **No credentials.** The runtime never reads, stores or logs a credential value.
- **Say what was run.** `docs/status.md` and the adapter table in the README list real results
  only. Mark anything not run as not run.
- Every new CLI command needs a section in `docs/cli.md` (a test checks this).
- **The gate is a control.** Never raise a pin, add a comment that switches a check off, or
  loosen a configuration file of the gate to get a change through. Fix the code, then run
  `npm run pins:lower` when your change removed a pinned finding.
