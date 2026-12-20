# The quality gate

One command is the bar for every change:

```sh
npm run check
```

A person runs it, CI runs it on every push, and the repository's own factory runs it after each
`implement` stage. It needs no model, no network and no sign-in. The control room in a real
browser is a second command, `npm run test:browser`; CI runs both.

## What it checks

| Part | Command | What fails it |
| --- | --- | --- |
| Types | `npm run typecheck` | Any compiler error under `strict` and `noUncheckedIndexedAccess` |
| Format | `npm run format:check` | A file the formatter (Biome) would change. `npm run format` fixes it |
| Pins | `npm run pins` | A new finding of the linter, the stricter compiler flags or the unused-code check; a new comment that switches a check off; a new type assertion; a pin that is higher than the code |
| Tests and coverage | `npm run test:coverage` | A failing test, or coverage of `src` under the floor: 90% of lines, statements and functions, 80% of branches |
| The floor | `npm run test:floor` | A gate that accepts a fixture it exists to reject, or rejects it for another reason |
| The page's package | `npm run check:ui` | Any finding at all in [`ui/`](../ui): it has its own gate and nothing pinned |

The linter is oxlint with its correctness and suspicious rules as errors, limits on size and
complexity (a function of at most 150 lines and complexity 15, a file of at most 500 lines, at
most 5 parameters, nesting of at most 4), no dependency cycle, no `any`, no non-null assertion
outside tests, and the rules of the anti-slop plugin, which is vendored under
[`tools/oxlint/anti-slop`](../tools/oxlint/anti-slop) with its license and its source. A second,
type-aware pass rejects a promise nobody awaits. The configuration is in `.oxlintrc.json` and
`.oxlintrc.type-aware.json`.

The stricter compiler flags are in `tsconfig.strict.json`: `exactOptionalPropertyTypes`,
`noPropertyAccessFromIndexSignature`, `noImplicitReturns`, `noUnusedLocals`,
`noUnusedParameters`, `noUncheckedSideEffectImports`, `erasableSyntaxOnly` and
`isolatedModules`. The unused-code check is Knip (`knip.json`).

## Pins: a count that may only fall

The code that existed before the gate does not meet it. Turning the rules off for that code
would leave no bar at all, and fixing all of it in one change would be a rewrite. So every rule
is an error, and each existing finding is **pinned**: `quality/pins/` records, for each check,
file and rule, how many findings that file may keep.

- **More findings than the pin** fails the gate. A file with no pin has a pin of zero, so new
  code meets every rule.
- **Fewer findings than the pin** fails the gate too, until the pin is lowered:
  `npm run pins:lower` rewrites the pins to what the code holds. It never raises a pin and never
  adds one.
- **A pin never rises.** There is no command that raises one. A change that needs a higher pin
  is a change that adds a finding: fix the code.
- A fall in one file does not pay for a rise in another: pins are per file and per rule.

There is one pin file for each part of the repository, so that work on one part does not touch
the pins of another:

| File | Covers |
| --- | --- |
| `quality/pins/runtime.json` | `src/` except `src/ui/`, and `scripts/` |
| `quality/pins/tests.json` | `test/` except `test/ui/` and `test/browser/` |
| `quality/pins/ui.json` | `src/ui/`, `test/ui/`, `test/browser/` |

The checks behind the pins, each of which can be run alone (`node quality/ratchet.ts check lint`):

| Check | Counts |
| --- | --- |
| `lint` | Errors of the linter, by rule |
| `lint-types` | Errors of the type-aware pass, by rule |
| `types` | Errors of the compiler under the stricter flags, by error code |
| `unused` | Unused files, exports, exported types and dependencies |
| `escapes` | Comments that switch a check off (`oxlint-disable`, `@ts-expect-error` and the like). None existed when the gate was made, so none is pinned |
| `assertions` | Every type assertion, with or without a `SAFETY:` comment. The linter accepts an assertion that has the comment; this count does not fall when a comment is written, only when the assertion is removed |

## When a test starts a process

On a machine with many cores several copies of the suite run at once, and every process a test
starts is assessed by the operating system's code-signing services before it runs. The suite
used to start about 13,600 (87% of them `git`); the number of launches, not the work in them,
set the speed. So:

- A test that only needs what a command prints and its exit code calls the CLI in process:
  `cli()` in `test/runtime/helpers.ts`, which passes the home, current directory, environment
  and drivers in. It starts nothing.
- A test starts a real process only where the process boundary is what it tests: signals and
  kills, crash and resume, a detached `ofs start`, the human channel's terminal checks, the
  environment of commands the runtime runs, agent adapters, the packed package, `test/browser/`.
- A test that needs a repository holding some files does not run `git init`, `add` and `commit`
  itself: `copyRepo` and `copyRemote` in `test/helpers/repo-template.ts` build it with git once
  per test process and copy it. A test builds its own only when the history is what it tests
  (several commits, branches, a merge). A copy is a real repository, and a test may change it.
- The control room's tests get a fixture home from `makeFixture()` (`test/ui/helpers.ts`), which
  copies one built per run (`test/ui/fixture-template.ts`, made ready by
  `test/helpers/global-setup.ts`). The copy's paths and factory ids are rewritten to its own.

To count the launches of a run: `OFS_SPAWN_LOG=/tmp/spawns.tsv npx vitest run [path]`, then
`node scripts/spawn-report.mjs /tmp/spawns.tsv` (launches per program and per test file; the log
says whether `src/` or the test asked). `test/helpers/count-spawns.ts` sees the launches of the
test process only, not what a launched program starts in turn.

## The page's package

[`ui/`](../ui) is the control room's page: React and Tailwind, its own `package.json` and
lock file, and its own gate (`npm run check` in that folder, or `npm run check:ui` here). It
started empty, so it has no pins: every rule above applies in full, with the React rules added
(the rules of hooks, no array index as a key, and no markup written from a string, because
every text the page shows comes from an event log and is untrusted). Its coverage floor is the
same. `ui/quality/source-rules.ts` states three rules over the source text: no comment that
switches a check off, no HTML sink, and an exact count of `SAFETY:` comments;
`ui/src/page-source.test.ts` adds that the page's HTML has no inline style, handler or script
and that no source loads anything from another origin.

`ofs ui` serves this page, built into `dist/ui/app`. Its browser tests are in
`test/browser/app/`. The page it replaced, under `src/ui/web`, has been deleted (decision 233),
and with it everything the gate held only for that page: its pins (the `ui` total fell from 343
to 18), the browser override of `.oxlintrc.json`, its Knip entry and its exclusion from the
coverage floor.

The API's types, `src/ui/server/api-types.ts`, are the contract between the server and the page.
Most of them are read only by `ui/`, which the root's Knip does not scan, so the file is a Knip
entry: an exported type is not reported as unused because only the page imports it. Every type
in it is imported by the server, its tests or the page. The file's `max-lines` pin moved with it
from `src/ui/web/api-types.ts`, unchanged.

## Changing the gate

The gate's own files are code: `quality/*.ts` is type-checked, linted with no pin, and tested
(`test/quality`). A change to a configuration file of the gate, to `quality/` or to a pin file
is a change to a control. The repository's factory rates those paths as high risk, and a reviewer
reads such a diff as they would read a change to the permission policy.

`npm run test:floor` is what keeps a wide configuration honest: for each gate there is a small
wrong file under `quality/fixtures`, and the script fails unless the gate rejects it with the
expected reason.
