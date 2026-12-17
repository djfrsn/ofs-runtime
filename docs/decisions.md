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
