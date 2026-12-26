# Contributing

Issues and pull requests are welcome.

## Setup

```sh
git clone https://github.com/gigabrain-os/ofs-runtime.git
cd ofs-runtime
npm install
npm install --prefix app
npm run check
```

`npm run check` is the quality gate: the typecheck, the formatter, the linter and the other
pinned checks, the deterministic tests with a coverage floor, and the gate of the page's package,
`app/`. [`docs/quality.md`](docs/quality.md) says what each part rejects and how the pins work:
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

## Giving work to this repository's factory

This repository is built by its own factory ([`factory/`](factory), [`docs/dogfood.md`](docs/dogfood.md)).
Work reaches it in two ways:

- **An issue with the label `factory`.** The factory polls the open issues every ten minutes and
  starts one task for each labelled issue, once, with the ticket `I-<number>`. Only an issue
  written by an owner, member or collaborator of the repository, or by its own CI workflow (a
  broken guarantee, a generated task history that broke a rule), is taken;
  anybody else's is ignored, label or not. Write what should change and why, and under a heading
  `Acceptance criteria` a numbered list of given/when/then sentences: the review judges the change
  against exactly those. Each states an outcome someone can observe from outside the code;
  instructions (a test to write, a file to change, a command to run, a way to measure) go in the
  text above that heading ([`docs/review.md`](docs/review.md#how-a-criterion-is-written)).
  `ofs triggers issues` shows each poll and what it started.

  **When the issue is closed.** The task's request asks for the line `Fixes #<number>` in the
  description of its pull request, and the forge closes the issue when the change lands on main
  with it. That is at the first landing, also when the issue asks for more than one change. To
  keep it open, write `Keep this issue open` on a line of its own in the issue before the task
  starts, or open the issue again afterwards. An issue that is opened again starts no second
  task; for the rest of the work, file a new issue.
- **`ofs run`** on the machine that runs the factory, with `--ticket` and `--criteria`
  ([`docs/cli.md`](docs/cli.md)).

An agent that finds work outside its own task files an issue with that label; it does not start a
task itself.

## Where things are

By name; the row of a new folder goes in its place, not at the end.

| Folder | What |
| --- | --- |
| `bombadil/` | Random exploration of the control room's page, run nightly when main changes or by hand ([`README.md`](bombadil/README.md)) |
| `defaults/` | Files the runtime ships as defaults, which a factory may replace: the rules of a review ([`docs/review.md`](docs/review.md#what-the-rules-decide)) |
| `guarantees/`, `guarantees.yaml`, `stress/` | The checker of an application's guarantees, this repository's own, and the scenarios that test them under load, run once a day ([`docs/stress.md`](docs/stress.md)) |
| `plugin/` | The Claude Code integration and its eval suite |
| `quality/`, `tools/oxlint/` | The quality gate: pins, fixtures, and the vendored lint plugin |
| `schemas/` | The spec's JSON Schemas (vendored, unmodified) and the schema of `x-ofs` |
| `src/app`, `app/` | The control room (`ofs ui`): its server and its page's package |
| `src/autonomy` | The policy of a gate, which changes need no person: recorded only ([`docs/autonomy.md`](docs/autonomy.md)) |
| `src/cli`, `src/mcp` | The `ofs` command and the MCP server |
| `src/complaints` | What slowed agents down: the groups, and the request of a fix ([`docs/complaints.md`](docs/complaints.md)) |
| `src/deliver`, `src/identity` | The push and the pull request, and the GitHub identity a delivery acts as |
| `src/doctor` | The checks of `ofs doctor`, for the command and the control room |
| `src/documents` | Documents attached to a task: the rules, the events, the prompt section, HTML to text |
| `src/exec` | The executor, the state store and event log, gates, the fake agent |
| `src/harness` | The ACP client, adapters, the agent environment, the permission policy |
| `src/load`, `src/resolve` | Reading a factory folder, validation, `extends` |
| `src/measure` | Scorers and benchmarks |
| `src/plugins` | The host of runtime plugins, and the SDK a plugin imports ([`docs/plugins.md`](docs/plugins.md)) |
| `src/published` | The published events: what a plugin may see of a task ([`docs/published-events.md`](docs/published-events.md)) |
| `src/queue` | The queue: planned tasks in lanes, the Backlog and drafts, how it is written and read ([`docs/queue.md`](docs/queue.md)) |
| `src/registry`, `src/runtime` | The machine config, factory selection, the runtime assembly |
| `src/telemetry` | What the runtime's own operations took: the recorder, its store, the trace of a task ([`docs/telemetry.md`](docs/telemetry.md)) |
| `src/ui` | The control room's reading API (`src/ui/server`), and the fixture home its tests read (`src/ui/fixture`) |

[`docs/architecture.md`](docs/architecture.md) explains how the layers fit.

### Adding an event

The payload of a new event goes in the module of its area, one of the files
`src/exec/events/<area>.ts`, or the
module that already holds the payloads of its feature, such as `src/deliver/types.ts`. Never write
one in `src/exec/events.ts`, which only joins the modules; a new area is a new module that exports
one `…PayloadMap`, and its name in that join.

What belongs to the event goes beside the others of its area too, so that changes to different areas
merge without meeting:

- its words on the page of a task: an entry in `app/src/pages/task/event-words-flow.ts`,
  `event-words-work.ts` or `event-words-document.ts`, next to the area's other entries;
- the test of those words: `app/src/pages/task/event-words-<area>.test.ts`, a new file when the area
  has none. Do not add the event to the made-up visit of `seed-visit-events.ts` for that: the tests
  of the page read its rows;
- its row in [`docs/events.md`](docs/events.md): in the section that names the area's module.

### Adding a test that holds the whole repository to a rule

A test that reads the repository's files and holds all of them to a rule (every event has words, a
folder imports only what it may, every document is linked) goes in the list of
[`quality/repository-rules.ts`](quality/repository-rules.ts), in one line. The factory's delivery
runs that list after it takes in main, because such a rule is what two changes break together. A
test that itself lists files of the repository and is not there fails
`test/quality/repository-rules.test.ts`, which says where to add it. One that lists them through a
helper is not noticed: add it all the same.

### Adding a page of the control room

A page is its own folder and its own files, and adds no line to a list that another page's branch
also changes: the registry, the workbench and the browser tests find what the folder holds. So two
page branches merge without meeting. A page branch changes only:

- `app/src/pages/<page id>/` (with `page.ts`, its entry, and `<page id>.bench.ts`, its states);
- new parts of the kit, as new files: `app/src/kit/<part>.tsx`, `.css`, `.bench.tsx`, `.test.tsx`,
  and their own tokens in `app/src/styles/tokens/parts/<part>.css`;
- `test/browser/next/sections-<page id>.ts`, `<page id>*.test.ts` and `<page id>-support.ts`;
- `docs/ui/<page id>.md` and `docs/decisions/<page id>.md`;
- a route of its own under `src/ui/server/api/`, with its test.

What every page reads goes to main first, in a small change of its own: an icon, a colour, a step
of a scale, a change to a part the kit already has or to the frame, a field of a shared answer.
[`docs/design/language.md`](docs/design/language.md#adding-a-page) says why for each, and tests
fail when a page is registered by a line in a shared file.

## Rules of the project

- **Design against the principles.** [`docs/principles.md`](docs/principles.md) says what the
  project is (a small core others build on), how it behaves and who it is for. A change that gives one up says so in `docs/decisions.md`.
- **Guard against the threat model.** [`docs/security.md`](docs/security.md) says what the project
  protects, from whom and how far: a person from their own agents' mistakes, from losing the say,
  and from the network reaching in. A change that adds a guard names which of these it stops; a
  guard that stops none of them and stops an agent's ordinary work is a defect.
- **One signed-in agent is enough.** A person who is signed in to one supported agent (Claude
  Code, Codex, OpenCode or Antigravity) and to nothing else must be able to register a factory, start the
  runner and take a task from the request to its end, review included, with the defaults. A
  second agent, another provider's key, `gh`, a GitHub sign-in or App and anything fetched from
  a network may be used when a factory or the machine config names it; no default needs one,
  and `ofs doctor` calls none a failure when it is absent and unused. So a default names no
  harness and no model of one agent: it gives its workers roles and leaves the agent to the
  machine, which chooses it from the environment (decisions `772` and `-2`), so
  the person configures nothing but the line of the env file their agent needs.
  `test/runtime/one-harness.test.ts` holds this for each agent, and
  `one-harness-defaults.test.ts` beside it lists the files under `examples/` that do name one.
- **Know the direction.** [`docs/design/direction.md`](docs/design/direction.md) holds the
  decided direction and words; a page of the control room or a plugin's view follows
  [`docs/design/language.md`](docs/design/language.md).
- **Follow the spec.** The pinned version is in `schemas/ofs-0.2.0/SOURCE.md`. Where the spec
  leaves a choice open, take the simplest one and record it as a decision, in a file of your change under `docs/decisions/` (the head of `docs/decisions.md` says how).
- **Enforce in code.** If the spec says a runtime must reject what it cannot enforce, reject it.
- **Gates are for people.** Nothing an agent can call may answer a gate, cancel, pause, stop, retry or reopen a task, or resume a paused one.
  A gate may also be answered by a delegate a person declared (`ofs answer --as`,
  [`docs/cli.md`](docs/cli.md#who-can-answer-a-gate)), and such a delegate may accept a changed
  factory for a task, and retry, reopen, cancel, pause, stop, resume, resolve or write to one, where the person's machine
  config gives it that, through the CLI and nothing else.
  `src/mcp` must not import `src/runtime/human.ts`, `src/runtime/delegate.ts`,
  `src/runtime/delegate-accept.ts`, `src/runtime/delegate-commands.ts`,
  `src/runtime/reopen.ts` or `src/runtime/task-commands.ts` (a test checks this).
- **No credentials.** The runtime never stores or logs a credential value, and reads one only where a
  person said so, to hand it on: the token of a named GitHub identity to `gh`
  ([`docs/delivery.md`](docs/delivery.md)), and a plugin's credential to that plugin
  ([`docs/plugins.md`](docs/plugins.md#credentials)).
- **Say what was run.** `docs/status.md` and the adapter table in the README list real results
  only. Mark anything not run as not run.
- **Say what people have to do.** A change after which people who use the runtime have to do something
  adds a file to `docs/upgrading/` that says what. It decides the number of the next release
  ([`docs/releasing.md`](docs/releasing.md#when-people-have-to-do-something)).
- Every new CLI command needs a section in `docs/cli.md` (a test checks this), beside the command it
  is closest to. Not at the end of the document: there two new commands would meet.
- **The gate is a control.** Never raise a pin, add a comment that switches a check off, or
  loosen a configuration file of the gate to get a change through. Fix the code, then run
  `npm run pins:lower` when your change removed a pinned finding.
