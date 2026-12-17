# Shared components

A factory can reuse a blueprint or a worker that someone else maintains, without copying it
(SPEC §4.1, §5.2, §5.3). This page explains how `ofs-runtime` finds, selects and applies
those shared components, and how to write your own.

The code is in [`src/resolve/`](../src/resolve/). The sample registry in
[`examples/components/`](../examples/components/) and the factory in
[`examples/extends-factory/`](../examples/extends-factory/) show everything on this page
in a few files.

## References

The spec defines one namespace, `warp/`, and the pinned schemas accept nothing else, so
references keep that form (decision 6 in [decisions.md](decisions.md)). Configuration, not
the reference, says where the namespace is fetched from.

| Component | Reference | Example |
| --- | --- | --- |
| Blueprint | `warp/<name>@<selector>` | `warp/draft-review@^2` |
| Worker | `warp/<roster>/<name>@<selector>` | `warp/writers/author@^1` |

A reference can appear in four places:

- `extends` in a worker's frontmatter (a local worker built on a shared worker);
- `blueprint.extends` (the shared blueprint supplies the whole root graph);
- `extends` on a stage (an imported scope stage);
- `worker` on the blueprint root or a stage, and values of `staffing` (a shared worker
  staffed directly).

## Sources

A source is a directory in the registry layout below, read from disk or fetched with
`git`. Sources come from two places, consulted in this order:

1. `x-ofs.sources` in `factory.yaml`. Paths are relative to the factory root; `..` is
   allowed, so a registry can sit beside the factory.
2. The caller: `--source` on the command line (repeatable), or the machine configuration
   (absolute paths allowed).

```yaml
x-ofs:
  sources:
    - path: ../components                 # a registry directory
    - git: owner/repo                     # GitHub over HTTPS
      ref: release                        # branch, tag or 40-hex commit; default branch if omitted
      path: components                    # optional sub-directory of the repository
    - git: https://git.example.com/team/components.git
```

On the command line: `--source ../components`, `--source owner/repo#release`,
`--source https://host/repo.git#v2`, or explicit `--source path:<dir>` /
`--source git:<address>[#<ref>]`. A value that starts with `.`, `/` or `~` is always a
path, so a mistyped directory fails as a missing source instead of being fetched from
GitHub as `owner/repo`.

The first source that holds the named component wins. Versions are not merged across
sources: if the first source has `warp/loop` in 0.1.0 only, a later source's 2.0.0 is never
considered. When no source holds a component, resolution fails with `extends/unresolved`
and says how to configure one. A source that is configured but cannot be read (a missing
directory, a repository that cannot be fetched) fails with `extends/source-unavailable`; it is
never skipped silently.

Sources open lazily: nothing is read or fetched until a reference needs it, and nothing is
fetched from the network unless a git source is configured.

### Git sources and the cache

A git source is cloned shallowly (one commit) with the `git` CLI into
`$OFS_HOME/cache/components/<hash>` (`$OFS_HOME` defaults to `~/.ofs`), where `<hash>`
depends on the address and the ref. The fetch goes to a temporary directory first, so a
failed fetch never leaves a partial cache.

- The cached copy is reused until a refresh is requested (`--refresh`, or `refresh: true`
  in the API).
- `--offline` never fetches: a cached copy is used, and a source without one is an error.
- If a refresh fails while a cached copy exists, the cached copy is used and the warning
  `extends/source-refresh-failed` is reported.
- Git runs without a terminal prompt (`GIT_TERMINAL_PROMPT=0`); credentials come from your
  normal git setup. Source descriptions never contain credentials or machine paths.

### Using Warp's public components

Warp publishes its components in
[`warpdotdev/factory-components`](https://github.com/warpdotdev/factory-components).
Production versions are on the `release` branch:

```yaml
x-ofs:
  sources:
    - git: warpdotdev/factory-components
      ref: release
```

Two caveats. That repository has no license, so check whether you may use it before you
depend on it. And its prompts are written for Warp's own runtime: they refer to Warp
features (inbox attention, factory-wide skills that you must supply, Warp model names such
as those in its `model` fields), which this runtime does not provide. Resolution and
validation work; whether the resulting agents behave well under another runtime is for you
to judge. Override `model` or `harness` on a local worker that extends a Warp worker to run
it on your own harness.

## Versions

The selector after `@` is an exact version (`1.4.0`), a semver range (`^2`, `~1.3`,
`>=1 <3`) or `latest`. The highest stored version admitted by the selector is selected;
`latest` is the highest version without a prerelease tag. An invalid selector is
`extends/invalid-selector`; no match is `extends/no-matching-version`, and the message lists
the versions the source has.

## Prompt parameters

Component prompts (a worker's body, a stage's prompt) declare parameters with tags at the
start of a line. Leading whitespace is allowed, and each opening and closing tag sits on its
own line. Tags inside fenced code blocks are text.

```markdown
<slot name="planning_notes" description="Guidance for the plan.">
<default>
- Prefer the smallest change.
</default>
</slot>

<slot name="additional_instructions" description="Extra guidance."/>

<choice name="test_policy" default="run_existing" description="How the change is verified.">
<when value="run_existing" description="Run the existing tests.">
- Run the tests that cover the change.
</when>
<when value="none" description="Do not run tests.">
</when>
</choice>
```

Values come from `params`:

| Value | Slot | Choice |
| --- | --- | --- |
| `"text"` | supplies the text | selects that arm |
| `{ text: "..." }` | supplies the text | `extends/unsupported-value` |
| `{ text: "" }` | clears the text (no default) | `extends/unsupported-value` |
| omitted | the `<default>` body, or nothing | the `default` arm |

A parameter the prompt does not declare is `extends/unknown-parameter`; a value that is not
an arm of the choice is `extends/unsupported-value`. Rendering removes every declaration tag;
supplied text gets the indentation of its tag; runs of blank lines left by removed tags
collapse to one, and a rendered prompt ends with one newline. Every shared prompt is rendered,
with defaults when no `params` are given.

## Extending a shared worker

```markdown
---
extends: warp/writers/author@^1
params:
  report_style: detailed
harness:
  reasoningLevel: high
---
Follow the repository's existing code style.
```

The worker keeps its local name (`author`). The base supplies the prompt, `description`,
the role, the model selection (`model`, or `harness` without `auth`) and `x-` fields. They
cascade `workerDefaults` -> shared base -> local frontmatter:

- Local fields replace base fields; a base field replaces the `workerDefaults` value.
  `null` on `model` inherits from the base.
- `harness` merges by field with the base's harness. A local `harness.type` that differs
  from the base's discards the base's harness settings; the local harness then applies over
  `workerDefaults`. A local `model` replaces the base's harness; a local `harness` replaces
  the base's `model` (and applies over `workerDefaults`).
- Access and environment are never inherited from the base, because using a component
  "does not grant access to repositories, credentials, or integrations" (§4.1):
  `runner`, `secrets`, `mcpServers`, `requiredRepos`, `networkPolicy`, `hooks` and
  `harness.auth` come from the local file, then from `workerDefaults` and the factory
  (hooks: the local list or `workerDefaults.hooks`, then the factory-level list).
- `workerRole` comes from the base unless the local file sets it (`null` means `custom`).
  A component declares its role with `workerRole`, or with `agentType` (`FOREMAN` becomes
  `foreman`, `CUSTOM` becomes `custom`, anything else is lower-cased).
- The base supplies the prompt. `params` fill its parameters. A non-empty Markdown body fills
  the `additional_instructions` slot and wins over `params` for it. If the base has no such
  slot the body is an error (`extends/unknown-parameter`), because it would otherwise be
  dropped silently.

A blueprint may also staff a shared worker directly (`worker: warp/writers/lead@^1`). It
becomes an effective worker whose id is the versionless name (`warp/writers/lead`), with
`local: false`, built the same way with no local frontmatter. One factory uses one version of each shared worker: two references to the
same worker that select different versions are `extends/version-conflict`.

## Extending a shared blueprint

At the root, `blueprint: { extends: warp/draft-review@^2 }` takes the whole root graph from
the component. As a stage, `extends` imports the component's graph as a nested scope: the
component supplies the scope worker, the entry edges and the stages, and when the scope
reaches `end` the wrapper's own `to` applies. The wrapper may keep `description`,
`displayName`, `inputs`, `outputs`, `gates` and `x-` fields.

Imported graphs may themselves import (nested imports), and a component's root may extend
another component. A chain that comes back to a blueprint already being expanded is
`extends/cycle`. Imported stage names must not collide with local stages or with another
import's stages (`extends/name-collision`); importing the same blueprint twice therefore
collides.

The expanded graph is then checked like an inline one (`checkEffective`): stage names,
routing, staffing, containment, the single foreman, and stage references from automations,
scorers and benchmarks. Diagnostics about imported stages point into the expanded graph
(`/blueprint/stages/<wrapper>/stages/<stage>`).

A shared foreman that drives an imported scope (and not the root) is an ordinary worker
there: its role is `custom` in the effective factory. The same holds for a local worker that
extends a shared foreman without setting `workerRole` itself (for example one that replaces
it through `workers`). The root worker must still be the factory's single foreman.

### Customisations

All four apply to the graph of their `extends` only: the stages the import supplies,
including stages of imports nested inside it. They apply in this order: `params`,
`staffing`, `workers`, `gateOverrides`.

| Field | Effect | Errors |
| --- | --- | --- |
| `params.<stage>.<parameter>` | Fills a parameter of an imported leaf prompt. An outer import's value wins over a nested import's. | `extends/unknown-stage` (also for a stage without a prompt), `extends/unknown-parameter`, `extends/unsupported-value` |
| `staffing.<stage>` | Assigns a local worker or a shared worker reference to one imported stage (for a scope stage, also its scope worker). | `extends/unknown-stage` |
| `staffing.foreman` | Changes the worker that drives the imported scope. Stages keep their own assignment. | |
| `workers.<warp/roster/name>` | Replaces every use of that shared worker in the import (after `staffing`) with a local worker. The local worker must extend that same component, and its selector must accept the version the import selected. | `extends/unknown-worker`, `extends/replacement-mismatch`, `extends/replacement-version` |
| `gateOverrides.<stage>.<gate>` | Patches `when`, `prompt` or `outputs`; `null` removes the gate; a new gate needs `prompt` and `outputs`; an empty `when` makes the gate unconditional. | `extends/unknown-stage`, `extends/unknown-gate`, `extends/invalid-gate-override` |

Gate overrides do not rewrite edge conditions or prompts that mention a gate's answer.

## Writing a component registry

```text
blueprints/<name>/blueprint.yaml          # current line: top-level `version` and `blueprint`
blueprints/<name>/stages/*.md             # prompts, referenced as prompt: { file: stages/x.md }
blueprints/<name>@<major>/blueprint.yaml  # a maintenance line of the same blueprint
workers/<roster>/<name>/agent.md          # frontmatter (version, description, agentType, model or harness, ...) + prompt body
workers/<roster>/<name>@<major>/agent.md  # a maintenance line
```

- Each directory holds one version, declared by `version` (a full semver such as `"2.1.0"`).
  A `<name>@<major>` directory must hold a version of that major; two directories must not
  hold the same version.
- Component files are not OFS documents and are read leniently: extra fields (`requires`,
  `agentType`, ...) are allowed and ignored. A component that cannot be parsed, has no valid
  `version`, or has malformed parameter tags is `extends/invalid-component`. The expanded
  factory is validated strictly.
- Stage prompts are inline text or `{ file }` relative to the blueprint's directory (never
  outside it). Symlinks in a registry are never followed.
- `x-ofs` on imported stages and gates is checked like `x-ofs` in a factory.
- A blueprint references workers with selectors (`warp/<roster>/<name>@^1`), so a new worker
  major needs a new blueprint release.

## API

```ts
import { validateFactory } from 'ofs-runtime/dist/load/index.js';

const { effective, diagnostics } = await validateFactory(dir, {
  sources: [{ path: '/abs/registry' }, { git: 'owner/repo', ref: 'release' }],
  cacheDir: '/abs/cache',  // default $OFS_HOME/cache/components
  refresh: false,
  offline: false,
});
effective?.components; // [{ kind, ref, version, source }]
```

`ofs resolve <dir> [--json]` prints the expanded factory: the resolved components and
versions, the workers with their resolved base, and the expanded graph.
