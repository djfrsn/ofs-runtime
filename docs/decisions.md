# Decisions

Choices made while building, with the reason for each. Newest at the bottom.

| # | Decision | Reason |
| --- | --- | --- |
| 1 | TypeScript on Node 24, npm, ESM. | Agreed up front. Node 24 ships `node:sqlite`, so the state store needs no native module. |
| 2 | The spec is pinned to commit `b1eb020` of `warpdotdev/open-factory-spec` (v0.2.0). The nine JSON Schemas are vendored unmodified in `schemas/ofs-0.2.0/`. | Reproducible validation. The spec is young and may change. |
| 3 | `@agentclientprotocol/claude-agent-acp` is an exact dependency (`0.66.0`) and is started from `node_modules`, not from `PATH`. `@agentclientprotocol/sdk` is pinned to the version that adapter uses. | A fresh clone works without a global install, and the adapter version is the tested one. |
| 4 | All runtime state is under `$OFS_HOME` (default `~/.ofs`). Factory files never hold machine paths. | A factory can be shared in git; state and checkouts are per machine. |
| 5 | The runtime's own settings in factory files live under the `x-ofs` extension key. | The spec reserves `x-` fields for tools; other tools ignore them. |
| 6 | Shared component references keep the spec's `warp/<name>@<selector>` form. The machine config and `x-ofs.sources` say where that namespace is fetched from (a local registry directory or a git repository). | The pinned schemas accept only `warp/...` references. Any other prefix would fail schema validation. |
| 7 | Agents end a turn with a fenced `ofs-result` JSON block. The runtime parses the last one. | Works with every ACP agent; needs no agent-side tool. |
| 8 | One conversation per task and worker by default; `x-ofs.session: fresh` gives a stage a new one per visit. | The spec says stages with the same worker share one conversation. Reviews often want a fresh context. |
| 9 | Commits use the GitHub no-reply address of the repository owner. | The repository is public. |
| 10 | YAML is parsed as YAML 1.2 (`yes` and dates stay strings); an empty YAML file is an error; empty frontmatter is `{}`. | SPEC §3 asks for a single mapping; YAML 1.2 avoids surprising type coercion. |
| 11 | Cross-file rules skip documents that failed schema validation, and the effective factory is built only when `factory.yaml` and every worker file are schema-valid. | One mistake should not cascade into many unrelated diagnostics. |
| 12 | A worker's `model:` replaces the inherited harness completely; a worker's `harness:` merges with the inherited one field by field. | A literal reading of SPEC §4. The "changed type discards inherited settings" rule is stated only for shared workers. |
| 13 | A factory-level `networkPolicy` cascades to workers; top-level `mcpServers` and `secrets` do not (only `workerDefaults` does). | SPEC §4 lists the cascade as `workerDefaults` → worker → automation. |
| 14 | The validator adds a few checks the spec does not state: duplicate repositories, duplicate schedule names, duplicate check names, an invalid `x-ofs.outputSchema`. | They are always mistakes, and cheap to catch early. |
| 15 | An append-only event log per factory is the source of truth for every run. Other tables are caches written in the same transaction; task state can be rebuilt from the events alone. | Later features (evidence, review policy, learning from corrections) are built from the log, so it must be complete from the first run. |
| 16 | `x-ofs.maxAttempts` counts re-asks: a stage gets at most `maxAttempts + 1` turns per visit. The same bound limits edge and gate-decision re-asks. | One number to reason about. |
| 17 | An edge list with a single conditional edge is followed by code, with no model call. | There is nothing to choose. |
| 18 | A gate that a stage asks for mid-work can be asked once per visit, uses no attempt, and is not evaluated again when the stage completes. `x-ofs.openIf` wins over `when`; a timeout counts as not open. | Keeps a stage from looping on its own gate; a mechanical condition is stronger than a model's judgment. |
| 19 | A driver error leaves the task `running` at its last committed step and is rethrown; a configuration error fails the task. | A network or process failure should be retried, not recorded as the task's result. |
| 20 | The agent environment keeps provider-routing variables (`ANTHROPIC_BASE_URL`, `CLAUDE_CODE_USE_BEDROCK`, `AWS_*`, ...) and removes only billing keys and the markers of a parent Claude Code session. Removing billing keys is on by default and can be turned off per adapter. | A work credential may be an API key or a cloud provider; a subscription must not be billed as API credit by accident. |
| 21 | The Claude preset ignores the user's and the project's Claude settings files and asks the runtime before every file, shell and web tool. | One permission policy for every agent. The cost: the project's `CLAUDE.md` is not loaded unless the adapter is overridden in the machine config. |
| 22 | The runtime rejects a factory that declares hooks, a non-null `networkPolicy`, `auth.source: secret`, or a `runner` (unless local execution is acknowledged in the machine config). | The spec says a runtime that cannot enforce a declaration must reject it; this version runs agents on the local machine and enforces none of these. |
| 23 | The permission policy only ever grants one-time permissions, never "always allow". Deny rules win over allow rules. Unknown requests are denied. | A run must not widen its own permissions. |
