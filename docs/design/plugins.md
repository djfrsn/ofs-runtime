# OFS runtime plugins and post-delivery outcomes

**Status: the first version is built; the rest is proposed.** Version 0.1 of 2026-12-19, with the sections "Direction", "Other approaches" and "Speed" added on 2026-12-21. Built is what [`../plugins.md`](../plugins.md) describes: install from a folder or a tarball, link, enable, disable, uninstall, doctor, the SDK, settings and credentials, deliveries of the published events, jobs, records, views, measures and signals. Where the two differ, that document says what the code does. Every other command, contract and screen below is a proposal. The interface is version 0: it will change while the project's own features are built on it.

**Goal.** Install a private plugin on a work machine and have its logic, metrics, task history and improvement evidence appear in the stock OFS runtime. Develop the shared runtime on a personal machine using public fixtures. Neither machine needs the other's plugins, credentials or data.

**Release test.** A developer with a released OFS binary and SDK can build, install, upgrade and remove a Jira integration without editing the runtime, rebuilding the control room or importing runtime internals. A second installation of the same binary with no plugins behaves as it does today.

The shared runtime needs a one-time implementation of the extension host. The Jira example defines what the host must support. Jira-specific behavior belongs in a separate private repository.

## Direction

**Added on 2026-12-22, from [`direction.md`](direction.md), which holds where this document
differs.** A plugin subscribes to a small published set of event types with versioned shapes, not
to the runtime's events as a whole. Its views are built from
components the runtime registers, laid out freely; [`contributions.md`](contributions.md),
approved the same day, is the contract and replaces the slots of section 7. A
plugin that must stop a step provides a command the factory runs as a check; a hook may be added
beside that later. The control room is no longer read-only; a contribution's actions are declared ones,
added when a real plugin needs them.

**When a plugin runs (decided 2026-12-22).** A plugin is its own process, started on demand and
gone when it has answered: for new published events, for a job that is due, and, once actions
exist, for a declared action a person chose. Nothing of a plugin runs while there is nothing for
it to do, and a page never waits on one: it reads what the host stored. This widens "during
sync" in section 4 and the one-shot `ofs plugin sync` of that section, which stays as the way to
run a plugin by hand. A plugin that stays running, for a connection it must hold open, is not
built; it would be added as a mechanism of its own when one real plugin needs it, and nothing
here may rule it out.

Decided by the owner on 2026-12-21. This section comes before the design below, and where the two
disagree this section holds; the design is to be brought into line with it.

- **The project's own features are built on this interface**, early and whenever it fits. An
  interface that carries strong features of ours is one other people can build strong features
  on. A feature of ours that cannot be built with it shows what is missing before anybody outside
  depends on it. See [`principles.md`](../principles.md), "Extensible".
- **Few mechanisms, each generic.** A plugin system grows one named slot at a time until it has
  dozens, and every slot is a promise. This one extends by data: a new need is met by a new event
  type or a new kind of record through a mechanism that exists, not by a new mechanism. The
  proposed surface is five:
  1. **Events in.** A plugin subscribes to committed events by type.
  2. **Facts out.** A plugin writes its own namespaced records, attached to a task or a factory.
  3. **Views.** A plugin describes panels from a fixed set of components, attached to a task, to
     a factory, or as a page of its own. The seven slots of section 7 are to be reduced to these.
  4. **Jobs.** Scheduled work with a checkpoint.
  5. **Steps.** Not designed yet, and the open question of this document: a plugin that supplies a
     step of a task (a check, a kind of stage). The runtime already runs commands durably as
     checks and command stages, so a plugin step is to be "a command the plugin provides" before
     it is a hook.
- **A new mechanism needs two real features that cannot be built without it**, and is recorded in
  [`decisions.md`](../decisions.md). The list of mechanisms is kept here and counted.
- **Version 0 until it has earned 1.** While the version is 0, the interface is refactored
  whenever a consumer shows it is not flexible enough. The project's own plugins live in this
  repository at first, so the interface and its consumers change in one pull request. Version 1
  is declared after two or three of the project's own features run on it.
- **Hooks are held back.** A hook (the runtime calls a plugin at a named moment and waits) is not
  part of the surface. It is added when a feature turns up that events, providers and
  plugin-supplied steps cannot carry.

## Other approaches

| Approach | How it works | Strong at | Weak at |
| --- | --- | --- | --- |
| Events and facts (this design) | Plugins read committed events and write their own records; the runtime never waits for them | A plugin cannot break or slow a task; few mechanisms; any language | Reacts after the fact; cannot stop or change a step |
| Hooks | The runtime calls plugins at named moments and waits; a plugin may change or refuse | Changing behaviour | Each hook is a promise about the runtime's inside; order between plugins; a slow plugin stalls a task; every hook needs its own answer to "what if it dies halfway, or answers differently on replay" |
| Middleware | Each step passes through a chain of plugins that wrap it | One mechanism for watching and changing | Depends on order; hard to make durable |
| Providers | The runtime defines a few narrow roles (forge, tracker, agent adapter) and a plugin fills one | Clear contracts; easy to test and to swap | Covers only the roles that were foreseen |
| Configuration only (today) | No plugin code: components, prompts, check commands, settings | Simplest and most robust | Holds no logic, no state, no view |

The direction is events as the base, and providers for the few roles that must act inside a
task. The log is already the source of truth, so a plugin fed from it gets replay, recovery and
observability without more design. What events cannot do, change a running task, is covered by
providers and by commands a plugin supplies as checks or stages.

## Speed

A plugin has to feel like a part of the application. What that asks of the host:

- **Opening a page never calls plugin code** (already in section 3): a panel of a plugin loads
  from the local store as fast as a built-in one, also when the plugin's source is slow or away.
- **Events are pushed.** A plugin receives a committed event within about a second, from the
  host, while the runtime runs. The 15-minute interval of section 4 is for polling outside
  systems only.
- **A plugin that reacts to events stays running** while the runtime runs, started at the first
  event it subscribes to, so no event pays for a process start.
- **An open panel updates without a reload** when the plugin's data changes.
- **It is measured.** The host records the time from an event's commit to the plugin having
  processed it, the time a plugin's panel takes to render, and a plugin's start-up time, and
  `ofs plugin doctor` shows them. The host ships no fixed limits for these: the right number
  depends on the machine, and a default would often be wrong. It keeps a trailing record of each
  figure and reports against that: a plugin that has become slower than it was, and one that
  stands out from the others. A user may set limits of their own.
- Plugins stay separate processes. Loading the project's own plugins into the runtime's process
  is considered only if measurement shows the process boundary is what a user feels, because it
  gives up containment of a crash or a hang.

## 1. The experience

A developer starts a task with `--ticket ABC-123`. OFS opens PR #482 and finishes the task. Two days later QA returns the ticket because empty search results cause an error. Development fixes it, QA returns it again because pagination drops filters, and the next pass succeeds.

The task still reads **Completed**. Its delivery shows **QA accepted · 2 returns · 3 cycles**. A developer can open each return, see when it happened and read the evidence behind the reason. The Numbers view counts two returns on one task. The next manual improvement report can group each return with similar failures on other tasks.

**Execution ends. Evidence can keep arriving.** A later outcome never reopens a task, rewrites its execution history, changes its cost or triggers a worker. This same model can support reverted PRs, production incidents and review feedback.

## 2. System boundary

| Responsibility | Shared runtime | Private Jira plugin |
|---|---|---|
| Installation | Resolve a pinned package, check compatibility, enable per factory | Declare entry point, API version and requested access |
| Execution | Dispatch committed events, schedule sync, supervise processes | Track deliveries and fetch issue histories |
| Persistence | Store source facts, cursors, revisions and derived contributions | Supply stable source identities and workflow rules |
| Measurement | Select task cohorts, apply common aggregations and expose drill-downs | Define QA eligibility, values, units and labels |
| Improvement | Group signals, enforce thresholds, preserve evidence and review proposals | Identify returns and supply approved evidence |
| Control room | Render native components and enforce read-only access | Describe panels, columns, links and charts |

The existing [Claude Code plugin](../../plugin/README.md) is a client of OFS. This design adds an extension host inside OFS. The two can coexist. V1 excludes arbitrary worker hooks, graph mutation, custom browser JavaScript, public webhook hosting, marketplace distribution and automatic application of improvements.

### Data flow

```text
OFS execution log ── committed delivery ──► plugin host ──► private plugin
                                               ▲                 │
                                               │          Jira history
                                               │                 │
                                               └── validated facts and contributions
                                               │
                                      local extension store
                                        ├── task timeline
                                        ├── Numbers and dashboard
                                        └── improvement report → reviewed proposal
```

The executor never waits for a plugin. The host reads committed events through a read-only adapter. Only the host writes extension storage. Reports and the control room read local snapshots and work while the private service is unreachable.

## 3. Installation and development

Keep the SDK and a synthetic feedback plugin in the public project. Publish the SDK independently with a compatibility table. A company can use a private registry or a local checkout. No private dependency enters the runtime package, lockfile, test suite or UI bundle.

```sh
# Work machine, released package
ofs plugin install @company/ofs-plugin-jira-qa@1.2.0
ofs plugin enable company.jira-qa --factory work
ofs plugin sync company.jira-qa --factory work
ofs plugin doctor company.jira-qa

# Development alternative, using the plugin's own build output
ofs plugin link ~/work/ofs-plugin-jira-qa

# Lifecycle
ofs plugin list
ofs plugin update company.jira-qa --version 1.3.0
ofs plugin disable company.jira-qa --factory work
ofs plugin uninstall company.jira-qa
```

- **Install** records the resolved version, integrity digest and manifest under the selected OFS home. Inspect the manifest before activation. Disable package lifecycle scripts during installation. Reject duplicate IDs and incompatible versions with actionable diagnostics.
- **Enable** binds an installed plugin to a registered factory and a machine-local configuration. A factory checkout cannot install code, select an executable or grant access. Use separate OFS homes for work and personal data on a shared machine.
- **Link** explicitly trusts a mutable local build for development. Show its resolved path and development status in diagnostics. Reload through a host restart without rebuilding OFS.
- **Update** stages a version, checks permissions and migrations, then switches atomically. Retain the previous executable and compatible snapshot for rollback. New permissions require explicit approval. Failed updates leave the working version active.
- **Disable** stops dispatch and hides live contributions. **Uninstall** removes the executable and retains namespaced data by default. A separate explicit purge removes plugin data and credentials, warns about references in existing proposals and leaves core events intact. Previously exported or committed evidence may still exist.

### Manifest and SDK

```json
{
  "id": "company.jira-qa",
  "name": "Jira QA",
  "version": "1.2.0",
  "apiVersion": 1,
  "entrypoint": "./dist/index.js",
  "permissions": [
    "tasks:delivery",
    "storage:own",
    "jobs:sync",
    "metrics:contribute",
    "improve:contribute",
    "ui:contribute"
  ]
}
```

The entry point must resolve inside the package. The SDK provides versioned schemas, typed handlers, fixture builders and a host simulator. A minimal registration might look like this.

```ts
export default definePlugin({
  activate(ctx) {
    ctx.events.subscribe("deliver.pull_request", trackDelivery)
    ctx.jobs.register({ id: "sync", interval: "15m", run: syncHistory })
    ctx.outcomes.register("transition", transitionSchema)
    ctx.metrics.register(returns, firstPassRate, reworkDuration)
    ctx.improve.registerSignal(qaReturn)
    ctx.ui.registerPanel(taskQuality)
    ctx.ui.registerPage(qualityDashboard)
  }
})
```

The SDK translates handlers into protocol messages. Registration supplies validated definitions and projection handlers. During sync or replay the host materializes per-task values, signal records and view data. Opening a page or requesting an improvement report never calls plugin code.

## 4. Host and execution contract

**Transport.** Run one supervised child process per enabled plugin and factory during sync. Use JSON-RPC 2.0 over stdio with one UTF-8 JSON message per line. Reserve stdout for protocol traffic and use bounded, redacted stderr for diagnostics. Pass a minimal environment. No runtime database handle, shell command interface or inherited factory credentials are exposed through the SDK.

| Operation | Direction | Contract |
|---|---|---|
| `initialize` | Host → plugin | Negotiate API major, factory identity, approved capabilities, limits and configuration |
| `register` | Plugin → host | Declare subscriptions, jobs, outcome schemas, metrics, signals and UI definitions |
| `events.deliver` | Host → plugin | Deliver an ordered batch of committed events with a cursor and scoped task references |
| `jobs.run` | Host → plugin | Supply job ID, prior checkpoint and bounded work budget |
| `project` | Host → plugin | Recompute contributions from stored facts for affected tasks under a named rule version |
| `shutdown` | Host → plugin | Finish outstanding requests within the grace period and exit |

Each delivery or job returns proposed facts, private state changes and the next checkpoint. The host validates ownership, schemas, sizes and task references before committing the batch and cursor together. Never advance a cursor past a rejected batch. Reject unknown methods and unsupported API majors. Within a major, additions must be optional and old plugins must remain usable.

**Operation.** V1 ships a one-shot `ofs plugin sync` and an opt-in foreground `ofs plugin watch` process. Watch schedules due jobs and catches up on launch. With neither running, synchronization pauses. Opening the UI never starts a scheduler. Use a per-factory, per-plugin lease to prevent concurrent syncs. Report last success, last attempted sync, lag, next retry and the affected scope in `doctor` and the UI.

**Failure behavior.** Apply request deadlines, message limits, bounded retries with backoff and a crash limit. Honor remote retry instructions. Pause on invalid credentials or persistent schema errors. Keep the last valid snapshot visible with a stale indicator. A bad plugin cannot block task execution, other plugins or core reports.

**Trust.** V1 supports explicitly trusted local software. A child process running as the user can access resources available to that user. Protocol permissions control host services and do not sandbox the operating system. Never auto-enable a package from a cloned repository. Defer untrusted third-party plugins until OS-level isolation exists.

## 5. Durable facts and replay

The [execution log](../events.md) remains authoritative for task state. Use a separate host-managed database under each factory's state directory. Namespace every record by factory and plugin. Separate immutable source observations from replaceable projections.

| Record | Required information |
|---|---|
| Delivery reference | Factory, task, ticket if supplied, PR URL and number, delivery event ID, commit, timestamp, factory digest if known |
| Source observation | Plugin, origin, stable source ID, revision, schema version, source time, ingestion time, typed payload |
| Attribution | Observation, linked delivery or unresolved candidates, decision basis and revision |
| Projection | Rule version, input revision, task values, timeline rows and potential improvement signals |
| Checkpoint | Subscription or job, source scope, committed position, last success and error state |

A delivery subscription receives the ticket and digest from `task.created` joined to `deliver.pull_request`. Preserve every delivery revision. A PR update changes the known head without creating an additional run. Never assume that a PR number alone identifies a repository.

**Delivery semantics.** Replay is at least once. Deduplicate source observations by plugin, origin, stable source ID and revision within a factory. Exact repeats are no-ops. Conflicting content with the same revision is an error. Corrections append a superseding revision. A logical return retains its identity across corrections, retries and reclassification.

**Consistency.** Mark affected tasks dirty in the same transaction as ingestion. Publish a new projection generation atomically after validation. Resume unfinished projection work on restart. Readers use one generation per report and can see its timestamp. Rebuilding from stored facts requires no Jira access. A mapping change produces a new rule version and an explicit rebuild. Preserve the versions and excerpts used in prior proposals.

## 6. Reference integration — Jira QA

### Machine-local settings

```yaml
site: https://company.atlassian.net
credentialRef: work-jira-readonly
workflow:
  qa: [Ready for QA, In QA, Testing]
  returned: [In Progress, Reopened]
  accepted: [Done, Ready for Release]
sync:
  interval: 15m
  trackFor: 90d
evidence:
  includeComments: false
  allowImprovementExcerpts: false
```

These are example defaults. Resolve configured statuses to stable identifiers per workflow and reject overlapping groups. Keep credentials in an approved local credential store. Bind the credential to the configured origin. Request read access only. An employer can distribute workflow mappings separately from secrets.

### Synchronization and attribution

1. Replay deliveries on first enable. Start the default observation window at the first recorded PR delivery and end it 90 days later. Allow an explicit backfill for older tasks. Preserve pending or expired status when coverage is incomplete.
2. Resolve the ticket to a stable issue identity scoped to the Jira site. Keep the display key for links. A missing ticket produces an unlinked delivery. Never silently infer a ticket from free text.
3. Fetch paginated transition history, including enough preceding history to establish the status at delivery. Process changes in source order, using a stable tie-breaker. Overlap incremental reads and deduplicate by site, issue ID, history ID and change item. Reconcile after downtime before marking coverage complete.
4. Use an explicit PR association when available. Otherwise require one eligible task for the issue at the transition time. Link to its latest preceding delivery revision. If several tasks qualify, retain one unresolved observation and list the candidates. A local CLI resolution records who chose the task, when and why. Reconcile earlier guesses when backfill reveals ambiguity.
5. Preserve all relevant transitions for the timeline. Derive QA outcomes only from the rules below. Show missing access, unknown statuses and conflicting evidence as coverage problems.

### QA rules

| Observed history | Derived result |
|---|---|
| Enter QA from outside QA | Start one cycle |
| Move between QA statuses | Continue the same cycle |
| Leave QA for a configured return status | Close the cycle with one kickback |
| Leave QA for a configured acceptance status | Close the cycle successfully |
| Leave QA for an unmapped status | Mark the cycle unresolved and expose the transition |
| Move between development statuses | No additional kickback |
| Re-enter QA after a return | Start the next cycle and close the rework interval |
| Reopen after acceptance without another QA cycle | Separate reopening event, excluded from QA returns |

If a ticket is already in QA at delivery, show the partial cycle. A subsequent attributable return still counts, but exclude that task from first-pass calculations unless complete first-cycle history is available. Never count a pre-delivery rejection. Never classify a direct move to Done as a QA pass without QA evidence.

**Reason quality.** Prefer a structured QA reason tied to the transition. Otherwise show “Reason unavailable” unless an authorized excerpt is linked. Keep observed text, human labels and model inferences separate. Group unclassified returns as unknown. A speculative classification cannot establish a hard failure or silently become a verified root cause.

## 7. Metrics and presentation

A run in this feature is one task with a recorded PR delivery. The default Numbers cohort follows [the existing terminal-time range](../../src/numbers/report.ts), filtered to delivered tasks. Late feedback updates the original cohort. A separately labeled activity view uses transition time. Display cohort dates, data freshness, coverage, workflow version and filters on drill-down and export.

| Measure | Definition |
|---|---|
| QA kickbacks | Count of distinct attributed QA returns |
| Tasks returned | Distinct tasks with one or more returns |
| First-pass acceptance | Tasks whose first complete QA cycle passed divided by tasks with a known first-cycle result and complete initial history |
| QA cycles | Distinct QA entries, with partial cycles shown separately |
| Rework time | Elapsed time from a return to the next QA entry. Show median and completed interval count, with open intervals separate |
| Coverage | Delivered tasks by linked, unlinked and ambiguous status, with pending, unknown and expired outcomes visible |

Pending, ambiguous and unknown first outcomes stay out of the first-pass denominator. A zero denominator displays “No evaluated tasks.” A known first rejection counts even if the eventual resolution is pending. Aggregate ratios from summed numerators and denominators. Each metric declares a stable ID, unit, eligibility rule, aggregation and supported splits. Do not assign a task-wide outcome to an individual worker without explicit evidence.

### Native control room

The host renders declarative views using the existing UI kit, theme tokens, keyboard behavior and text handling. Plugins supply data and component descriptions. V1 supports text, status, statistics, tables, timelines, links and standard charts. Reject HTML, scripts, CSS, arbitrary network requests and unsupported link schemes. Use namespaced IDs, deterministic ordering and bounded pagination.

| Slot | Jira contribution |
|---|---|
| `task.summary` | QA status and return count beside delivery |
| `task.detail` | QA panel with cycles, evidence, source links and PR revisions |
| `task.timeline` | Source-timestamped transitions marked as external |
| `numbers.cards` and `numbers.charts` | First-pass rate, returns, reason distribution and trends |
| `navigation` | QA dashboard with filters and a list of unattributed transitions |
| `improve.signals` | Linked evidence within an improvement pattern |
| `factory.settings` | Read-only health, mapping version and configuration commands |

Example task panel, using synthetic data.

```text
ABC-123   Product search                    Completed  ·  PR #482
Quality assurance                                       Accepted
2 returns                  3 cycles                  3d 4h to pass

Dec 15   Entered QA
Dec 16   Returned    Empty search results cause an error
Dec 17   Entered QA
Dec 17   Returned    Pagination drops active filters
Dec 18   Entered QA
Dec 18   Accepted
```

Every surface must handle loading, no data, stale data, insufficient permissions and unavailable plugins. An extension-store generation change refreshes the control room even when the execution log is quiet. Disabled plugins leave no empty navigation items. Historical proposals retain a readable evidence snapshot. The [control room](../ui.md) remains read-only.

## 8. Improvement contract

Extend the [existing improvement loop](../improve.md) at signal collection. Read materialized external signals alongside core signals before pattern construction. Preserve the distinction between an internal factory gate kickback and a later QA return.

An eligible signal carries a stable namespaced ID, kind, factory, task, occurrence time, source reference, rule version, grouping detail and approved evidence. Stage and worker are optional. The host verifies the task and delivery relationship. Only uniquely attributed, observed returns are eligible. A plugin cannot change thresholds, grant itself access to a proposal session or choose files to modify.

- Group by namespaced kind and verified reason code, with stage or worker only when attributable. Never use raw comment text as a grouping key.
- Preserve the existing minimums of three signals across two tasks by default, task-specific inspection, roll-ups and used-evidence tracking. Apply `--since` to occurrence time. Track ingestion time separately so late arrivals are discoverable.
- Treat imported text as untrusted evidence. Bound and redact excerpts, strip secrets, keep source references and prohibit instructions embedded in evidence from authorizing tools. Sending private text to a model requires explicit local opt-in for an approved provider. Otherwise supply only approved structured fields.
- Snapshot the evidence and versions used by a proposal. A corrected or withdrawn observation disappears from future candidates and marks affected historical evidence as superseded. Replaying the same observation cannot generate a fresh candidate solely by changing its label.
- A person runs `ofs improve --report`, selects a pattern, reviews the proposed change and decides whether to test and merge it. Keep current proposal file restrictions, validation and review controls. Synchronization alone never starts an improvement session.

**Example.** Three verified empty-state returns across two tasks qualify under the defaults. The proposal can ask the implementation worker to cover empty collections and add relevant tests. A reviewer can follow each observation to its task and PR, inspect the proposed prompt diff and run a benchmark before merging.

**After adoption.** Compare subsequent delivered cohorts by recorded factory digest, using the same workflow rules and equal follow-up windows. Show counts, exposure time, pending work and missing digests. Report changes in observed rates without claiming that the proposal caused them.

## 9. Delivery plan and acceptance

Build the public example first. It consumes synthetic transition files and exercises the same SDK and host protocol as Jira. No Jira account, company code or private fixture is required for core development or continuous integration.

| Milestone | Exit condition |
|---|---|
| 1. Host and SDK | Install, link, negotiate versions, diagnose, disable and roll back a fixture plugin against a packaged runtime |
| 2. Delivery and outcomes | Replay existing PRs, sync a file, recover after interruption and rebuild projections offline |
| 3. Numbers and UI | Display a native task panel, timeline, dashboard and correct cohort metrics without a UI rebuild |
| 4. Improvement | Trace a candidate to source evidence, generate a reviewed proposal and prevent duplicate evidence reuse |
| 5. Private integration | Swap the file reader for Jira in a separate repository and run against the identical public runtime build |

### Golden acceptance fixture

Use one factory and six completed tasks, each with a distinct PR. All are in the selected terminal-time range. A–D have unique tickets. E and F share a ticket with no explicit PR attribution. All returns in A and B carry the same verified reason code.

| Task | History after delivery | Expected |
|---|---|---|
| A | QA → development → QA → development → QA → accepted | Two returns, three cycles, first pass failed |
| B | QA → development → QA → accepted | One return, two cycles, first pass failed |
| C | Ready for QA → In QA → accepted | Zero returns, one cycle, first pass passed |
| D | QA, still waiting | Pending, excluded from first-pass rate |
| E and F | One shared QA → development transition | One unresolved return, no attributed signal |

Expected totals are **three attributed returns, two returned tasks, one first-pass success out of three evaluated tasks (33.3%), one pending task and one unresolved return involving two tasks**. The report contains one reason pattern with three signals across two tasks. A PR update, duplicate input page, process restart and full replay leave every total unchanged.

### Additional release gates

- Kill the plugin before and after checkpoint commit. Restart with no lost observations or duplicate outcomes. A broken plugin leaves a concurrent delivery unaffected.
- Import a late return, an out-of-order correction and a pre-delivery rejection. Check both time views, correction history, evidence reuse and the control room's live refresh.
- Simulate expired credentials, offline startup, rate limiting, an incomplete page and an incompatible API. No false pass, silent data loss or blocked core report is acceptable.
- Verify that a private comment containing markup, instructions and a synthetic secret cannot execute in the UI or enter a proposal prompt under default settings.
- Disable the plugin, restart the runtime and compare core task replay with the original log. Confirm that a separate personal OFS home has no work views, credentials or observations.
- Build the private plugin using only the published SDK. Run the public and private examples against the same runtime artifact with no source edits or additional UI compilation.

## 10. Implementation map

Start from the current repository boundaries. Keep plugin types out of the core execution event union.

| Existing seam | Proposed change |
|---|---|
| [Delivery and ticket metadata](../../src/deliver/tracker.ts) and [event contract](../events.md) | Expose a versioned read-only delivery projection |
| [Runtime assembly](../../src/runtime/) and [CLI](../../src/cli/) | Add host supervision, lifecycle commands, sync and watch |
| [Numbers](../../src/numbers/report.ts) | Reuse cohort selection and join extension values by factory and task |
| [Improvement reads](../../src/improve/read.ts) and [patterns](../../src/improve/patterns.ts) | Merge validated signals and preserve namespaced evidence identities |
| [Control room server](../../src/ui/server/) and [UI kit](../../app/src/kit/) | Serve local projections and render validated contributions |

**Boundary for future changes.** If a second company wants a different tracker, its developer should be able to replace the source adapter, workflow mapping and presentation definitions entirely within a plugin. A new core extension point is justified only when a capability is missing from the public contract.
