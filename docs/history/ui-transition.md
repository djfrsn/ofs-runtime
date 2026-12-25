# Moving the control room to the new design

> **History.** The plan of 2026-12-19, moved here on 2026-12-25 as it stood. The control room it
> plans is built, and nothing below is an instruction. What holds now is in
> [`ui.md`](../ui.md), [`design/language.md`](../design/language.md) and
> [`design/direction.md`](../design/direction.md); [the note at its old
> place](../design/ui-transition.md) says where each section went.

Status: approved by the owner on 2026-12-19, with the decisions recorded below; no point of
this plan remains open. Nothing
here is built. It proposes changes to
`roadmap.md` (section 12) and does not make them.

**Changed on 2026-12-22 by [`direction.md`](../design/direction.md), which holds where the two differ.**
The PIN and the work that waited on it are dropped: the page acts without a lock
on a person's machine, and by sign-in and role on a hosted instance. The page says "task" where
the boards say "run". [`contributions.md`](../design/contributions.md), approved the same day, replaces the slots of section 14. A hosted
mode is added. The look and the words to build by are in [`language.md`](../design/language.md).
The order of the page slices stands.

The new design is a canvas of 96 boards on 22 pages ("v3"), with its own token file. It is kept
outside this repository and is not copied here; this document describes and refers to it by board
name (for example *RunStageDetail*). An earlier written spec and mock-up of the same design are
superseded by the canvas: where they disagree (the spec cut the Workers and Factory definition
pages; the canvas has them), the canvas is taken as the newer word.

The document has two halves, as the owner asked:

- **Part A: capabilities.** What the control room does today, where each thing lives in the new
  design, what the design did not carry over, and what the design shows that the runtime cannot
  supply yet.
- **Part B: the technical approach.** The new stack, what is kept from today's code, the path
  from the old page to the new one, the order of work, and what is hard.

The design's words differ from the runtime's. This document uses the design's word for a screen
and the runtime's word for data:

| The design says | The runtime says |
| --- | --- |
| run, Runs | task, Tasks |
| runner | the runtime process (`ofs start`) |
| Blueprint | the factory map |
| Metrics | Numbers |
| Scorers, Benchmarks | Measure |
| Self-improvement | Improve |
| Needs you | Inbox |

Whether the product's own words change too (CLI, documents, event names) is owner question 8.

## The short version

1. **Almost everything the page does today has a place in the new design.** The owner's work of
   carrying capabilities over holds up: of 31 capabilities counted in section 1, 23 are carried,
   5 are carried in a changed form, 2 are not drawn (a link to one event, an event of an unknown
   kind) and 1 is dropped on purpose (the kit page). Section 2 lists the seven
   gaps that need a decision or a small addition to the design.
2. **The design is far larger than the runtime.** By estimate (section 4), about a third of the boards can be
   drawn from what the API returns today, and a seventh more once a field or an endpoint is added to a read
   path. The remaining half needs the page to *act* (answer, start, cancel, reply), which it
   cannot do at all today, or needs a runtime feature that is not built (checkpoints, autonomy,
   reopen, schedules, a foreman conversation).
3. **Recommended path:** a new package beside the old page, on `main`, started with
   `ofs ui --next` until it covers what the old page covers; then it becomes `ofs ui` and the old
   page is deleted in one task. Not view by view inside the old page, and not a long-lived branch.
4. **The first write path (answering a gate behind a PIN, roadmap 0.3-b) is built once, in the new
   server.** The old page stays read-only until it is deleted.
5. **The security properties of today's server are the real cost of the new stack**, more than any
   screen: one policy with no inline script or style, loopback only, no outside request, stores
   opened read-only, and a server that cannot reach the modules that act. The first slice proves
   every chosen library under that policy before any screen is built.

**Updated 2026-12-22.** The two roadmap patches this plan called 0.2.8 (run to a checkpoint) and 0.2.9
(answering gates on the page behind a PIN) are named 0.3-a and 0.3-b: the owner put both after the
move to the new page, so the first write path is built once, in the new server (slice 15), as
section 9.2 already proposed. The repository's address is the organization's.

## Decided by the owner (2026-12-19)

After the first reading of this plan the owner decided:

- **Standalone** means a package and server in this repository, not a second repository
  (question 1).
- **The first release** is as proposed: parity first, then the PIN and acting on a run
  (question 2).
- **Agents' text is rendered as Markdown, and its links are followed** like any link, as
  agent tools already do (question 3; the rule is in 11.2).
- **Theming stays, for colours only**, as in a text editor. A theme is one file that gives the
  colour tokens other values, in a light and a dark form; it cannot change type, spacing,
  corners, lines or layout. `ofs ui --theme` remains. The old Terminal and Soft themes changed
  shape, so they do not carry over as they are (section 7, slices 1 and 13a).
- **The order of 0.3-b** is as recommended: the rebuild starts now, and answering behind the PIN
  is built in the new server after the switch (slice 15, question 11).
- **No foreman in the page.** The coordinating role is a session in any MCP client (a desktop
  coding agent, for example) using the runtime's MCP server; the Foreman boards are not built
  (11.7, question 4).
- **Paths of this machine** may show when they are under the state home or the factory's own
  folders, with `~` (question 5).
- **The page may write into the factory's repository**, as a draft that is published as a pull
  request, never as a direct write (question 7, section 11.10).
- **The words are aligned now**, while it is cheap: the product says run, runner, blueprint
  where a person reads it (question 8, section 11.11).
- **Narrow windows** as recommended (question 9).
- **The page may start and stop the runner** (question 10, section 11.4).
- **Fonts are shipped; the dark palette is derived** (questions 12 and 13).
- **A list across factories** has since been added to the design (gap G1 is closed).
- **The new page is built with plugin slots**, and the Metrics page's Productivity tab is built
  as a plugin: the reference for others and the first real user of the plugin contract
  (section 14).

The sections below are written to these decisions. The three decisions as first put:

## The three decisions most needed

1. **What "standalone" means** (question 1). This plan reads it as: its own package and its own
   server in this repository, started by `ofs ui`, reading the runtime's stores through the
   runtime's own read modules and acting only through the runtime's own human-only modules. Not a
   separate repository, not a desktop shell, no second copy of the data.
2. **Which boards are in the first release** (question 2). The plan's answer: the boards that
   need no unbuilt runtime feature (slices 0 to 14), then gate answers behind the PIN. Foreman,
   automations, autonomy, checkpoints, the wizard and reopening wait for their runtime features.
3. **Whether agent-written text may be rendered as Markdown and highlighted code** (question 3).
   Today no log text is ever markup and no URL from a log is a link. The design renders stage
   outputs, prompts and pull request bodies. The plan's answer: yes for factory files and accepted
   stage outputs, through one sanitising component, with links shown but never followed in place. (Decided: yes, and links are followed.)

---

# Part A: capabilities

## 1. What the page does today, and where it goes

"Carried" means the design shows the same information. "Changed" means it is there in another
form and something about it needs a decision or a small design addition.

| # | Today (view, capability) | In the new design | Verdict |
| --- | --- | --- | --- |
| 1 | Overview: whether a runtime process is alive, slots used and the limit | *Dashboard* header, *RunnerPopover*, *DashboardStalled* | Carried |
| 2 | Overview: gates and failed tasks across every factory | *Dashboard* "Needs you" | Carried |
| 3 | Overview: one card per factory with counts and cost | *Dashboard* "Factories" | Carried; adds queued, blocked and held counts, and cost today |
| 4 | Overview: problems (a store of a newer schema, a factory that cannot be read) | *Dashboard* "1 factory can't be shown" | Carried |
| 5 | Inbox: every open gate with its brief, the outputs of its stage, the commits | *RunWaiting* (the gate inside the run), the toast, the sidebar badge | Changed: there is no Inbox page. The cross-factory list is the dashboard's; see gap G1 |
| 6 | Inbox: the command to copy (`ofs answer`, `ofs retry`) | Buttons; the command shows when answering is locked (*ProposalLocked*) | Changed: the locked state is drawn for a proposal only; see G2 |
| 7 | Inbox: answered gates, with who answered and how | *GateHistory* | Carried; adds filters |
| 8 | Tasks: the list, filters by state, factory, range; finished time; rework counts | *Main* (Runs): state tabs, Stage, Trigger and Worker filters, sort, search | Carried (a list across factories was added to the design; G1). Trigger has no data yet |
| 9 | Tasks: held tasks and resolved tasks marked | *RunHeld*, *ResolveList* | Carried |
| 10 | Task: request, position, repositories, duration, the branch it delivers onto | Run header and the right-hand facts column | Carried |
| 11 | Task: one row per stage visit with worker, model, checks, cost, turns, reviewer | The timeline itself, *RunStageOpen*, *RunStageDetail* | Carried, and much extended |
| 12 | Task: the timeline of every event, grouped, with a body per known event kind | "Activity" in *RunStageDetail* (all events of a visit, with filters) | Changed: events are reached per visit, not per task; see G3 |
| 13 | Task: a link to one event (`#/task/<id>/e-<event>`) | Not drawn | Not carried; see G3 |
| 14 | Task: an event of a kind the page does not know still shows, with its raw payload | Not drawn | Not carried; see G4 |
| 15 | Task: long text and large output fetched on demand | "Show output", "Open full output" | Carried |
| 16 | Task: a turn in progress ("Turn running since…") | *RunResumed*, *RunInterrupt* (live turn with its tool calls) | Carried, extended |
| 17 | Task: documents, served sandboxed; the evidence sheet | *RunEvidence*, *RunDocuments* | Carried; adds proofs per acceptance criterion and "Log verified" |
| 18 | Task: delivery (push, pull request) and problems of `finally` | *RunDelivery*, *RunReviewLoop*, *RunConflict*, *RunWaitStage* | Carried, extended |
| 19 | Task: what to do with a failed task (`ofs retry`), a held one (`ofs accept`), a resolved one | *RunFailed*, *RunHeld*, *RunResolved*, *ResolveReadOnly*, *ResolveWrite* | Carried |
| 20 | Factory map: scopes, stages, transitions with conditions, gates, checks, prompts | *BpOverview*, *BpStage*, *BpTransition*, *BpGate*, *BpNested* | Carried, extended |
| 21 | Factory map: workers, review candidates and the rule that picks | *BpReviewer*, *Workers*, *WorkerDetail* | Carried |
| 22 | Factory map: the permission policy rule by rule with its layer | *BpPermissions* | Carried |
| 23 | Factory map: components and what `extends` resolved to | *BpComponents* | Carried; adds "check for updates" |
| 24 | Factory map: diagnostics in place of a graph when the files do not validate | *BpInvalid* | Carried |
| 25 | Factory map: whether this machine can run the factory, and what is missing | *DashboardFix* | Carried, and made actionable |
| 26 | Factory map, live: where each unfinished task is; entries per stage | Counts on the stage nodes, the "Runs" tab of the inspector, *RunsBoard* | Carried |
| 27 | Numbers: interventions, rework by stage, failed checks, denials by kind, split by worker, model or adapter | *Metrics*, Reliability tab | Carried, nearly one to one |
| 28 | Measure: scorers with state, pass rate, verdicts and the agreement record; benchmark runs | *Scorers*, *ScorerDetail*, *Benchmarks*, *BenchResult* | Carried, extended |
| 29 | Improve: proposals and their record | *SelfImprove*, *Proposal* and its states | Changed: the design follows the self-improvement design (draft PR 9), not today's Improve |
| 30 | Three themes, a person's own theme file (`ofs ui --theme`), density | *Settings* "Appearance" still draws them | Changed (decided): themes stay but set colours only. Terminal and Soft changed shape and are not carried as they are; density is dropped |
| 31 | The kit page (`#/kit`), every component in every state | The canvas's own Components page | Dropped from the product; kept as a development route (section 6) |

Three rules of today's page are not screens and must be carried as rules. The design keeps all
three in what it draws; they are listed so that no slice loses them:

- **Missing is never zero.** A cost that was not reported is "≥ $0.38" with the reason, never
  "$0.00". The design does this throughout.
- **A state is never told by colour alone.** Every state in the design has its word.
- **The accent means one thing.** Today amber means "needs a person". In the design blue means
  "you can act on this" and each state has its own colour. This is a change of rule, and a
  reasonable one; it is recorded in section 7.

## 2. What the design did not carry over

Small things, each needing a decision or a small addition to the design. None blocks the start.

| Gap | What is missing | Recommendation |
| --- | --- | --- |
| G1 | **A list across factories.** Today Tasks and Inbox cover every factory. In the boards read for this plan, Runs, Gate history and Metrics belong to one factory; only the dashboard's "Needs you" crosses. | **Closed:** the owner has since added a list across factories to the design. Its board was not read for this plan; slice 4 takes it in. `GET /api/tasks` already answers across factories. |
| G2 | **The locked state of a gate.** Answering needs the PIN; the locked form with the command to copy is drawn for a proposal, not for a gate in a run, a held run, a failed run or a reply. | One component for "locked, here is the command" used by every action. Until the PIN exists (slice 15) this *is* the gate's form, so it is needed first. |
| G3 | **One event, by address.** Today every event has a link, and the CLI and a person can point at it. The design reaches events through a stage visit. | Keep an address for an event (`…/runs/<id>/events/<event>`) that opens its visit with the event in view. Keep an "all events of the run" choice above the per-visit filter. |
| G4 | **An event the page does not know.** Today it shows with its kind and raw payload. Agents and newer runtimes produce kinds the page has never seen. | Keep the rule: an unknown kind is a plain row with its payload. `known-events.ts` carries over. |
| G5 | **Paths of this machine.** The API never sends one today (a test asserts it). The design shows several: the data directory, the worktree of a run, the state home, files the worker tried to write. | Owner question 5. Recommended: allow paths under the home and the factory's folders, shown with `~`; never a path from a log outside them. |
| G6 | **Ranges.** Numbers has today, 7 days, 30 days, all. The design has "last 90 days" and a comparison with the period before. | Add 90 days and the previous-period value to the numbers endpoint (slice 10). |
| G7 | **The answered-gate record's detail.** Today's Inbox shows the answer's note and the outputs it answered. *GateHistory* shows the note only. | Each row of the history opens the run at that gate. No new design needed. |

## 3. The gap, screen by screen

For each page of the canvas: what it replaces, the data it needs, and whether the API returns it.
Endpoints are those of `src/ui/server/api/`; types are those of `src/ui/server/api-types.ts`.

The last column says what kind of work stands between today and the board:

- **now**: drawn from what the API returns today.
- **read**: a field or an endpoint must be added to a read path. The data exists in the log, the
  store or the factory's files.
- **act**: the page must do something. Needs the write path (section 10) and, for most, the PIN.
- **runtime**: needs a runtime feature that is not built. The roadmap item is named.
- **new**: the runtime has no such thing and the roadmap does not plan it.

### Shell (sidebar, top bar, toast)

| Element | Data | Have | Kind |
| --- | --- | --- | --- |
| Factory switcher, "N factories" | `OverviewResponse.factories` | yes | now |
| Badge on Runs (waiting on you) | `InboxCountResponse` | yes | now |
| Count on Self-improvement | `ImproveResponse` rows awaiting an answer | yes, by counting | now |
| "Live · updated just now", "paused since 10:42 · retrying" | `/api/live` (SSE), `LiveAppend` | yes | now |
| Runner state in the top bar | `MachineView.runtimeAlive`, slots | yes | now |
| The toast "1 requires human review" | inbox count plus the newest gate | yes | now |
| "Viewing main" (a branch of the factory) | none | no: the runtime reads the checkout as it is | new |
| Projects, Recents | none | Recents can be the page's own (browser storage). Projects has no counterpart | new |
| The user (name, avatar) | none | the runtime has no accounts | new |
| Search (`/`) and the command list | `TasksResponse` | yes for runs | now |

### Dashboard (3 boards)

Replaces Overview. Reads `GET /api/overview`.

| Element | Have | Kind |
| --- | --- | --- |
| Runner running, slots in use, parallel limit | `machine` | now |
| "1 queued", "2 more wait on CI and hold no slot" | `queued` yes; tasks that wait without a slot are not counted | now; read for the second |
| Needs you across factories (gate, held, failed) | `gates`, `failed`; held tasks are not in the overview | read (add held) |
| Factory card: counts by state, completed in 7 days, cost today and 7 days | `FactoryCardView.counts` (by status), `openGates`, `cost.today`, `cost.week`. Held is not a status (it is `holds` on a task), blocked is 0.2.10, and "completed in 7 days" is not windowed | now; read for held and the 7-day count |
| "Can't run on this machine · 2 things to fix" | `MapReadinessView`, on the map endpoint, not the overview | read (a summary on the card) |
| "Files don't validate · 2 errors" | `diagnostics`, on the map endpoint | read (a count on the card) |
| "A factory can't be shown" (newer state version) | `problems` | now |
| "Choose agent", "Choose folder", "Check again" | "Choose folder" is `ofs checkout`. Mapping a role to an agent is an edit of the machine config (`roles:`), with no command | act; a command for roles first |
| "Add a factory" | `ofs register` | act |
| "Start runner", "Change" parallel runs | `ofs start`; the limit is machine config | act; see section 11.4 |

### Runs list (Main, RunsEmpty, RunsFiltered, RunsBoard, ResolveList)

Replaces Tasks. Reads `GET /api/tasks`.

| Element | Have | Kind |
| --- | --- | --- |
| Tabs by state with counts | `TaskRowView.status`; counts by counting | now |
| "Held", "Blocked", "Waiting on CI", "Review round 2", "Merge conflict" as states | held yes (`holds`). Blocked is 0.2.10. The other three are positions at a waiting or review stage, readable from position and visits | now for held; read for the wait states; runtime for blocked |
| "sent back 2×" | rework counts | now |
| Trigger (Manual, Automation, Git hook) | no: a task does not record what started it | read once 0.2.7 writes it |
| Stage and Worker filters | position and visits | now |
| Cost, age | `CostView`, times | now |
| Resolved mark with the commit | `TaskResolvedView` | now |
| "My runs", "Archived", "Background runs", "Tests" tabs | none | new; leave out |
| Board by stage | position, in blueprint order | now (order from the map) |
| "Filtered from Metrics" (the runs behind a number) | the numbers endpoint returns counts, not the task ids behind them | read |

### Run detail (27 boards over six pages)

Replaces the task page. Reads `GET /api/task/<id>`, its events pages, text and blob routes, the
sheet and document routes.

| Element | Have | Kind |
| --- | --- | --- |
| Header, request, state, started, duration | `TaskDetailView` | now |
| Timeline by stage: "Worked for 4m 2s", worker, one-line title | `stageVisits` (duration, worker); the one-line title of a visit is not stored | now, without the title; read for the title (first line of the accepted output) |
| Gate in the timeline: asked, the stage's output, who answered, how long it waited | `openGates`, answered gates (`AnsweredGateView.answerer`, kind) | now |
| *RunStageOpen*: adapter, model, visit n of max, checks, denials, turns, tokens, cost, commits | `StageVisitView` has worker, adapter, model, checks, turns, reviewer, and `cost` with `inputTokens` and `outputTokens`. Commits carry their stage and visit (`CommitView`). Denials per visit are not returned | now, less the denials |
| *RunStageDetail*: each check run with its output; permissions allowed and denied; commits with line counts; turns with tool calls and tokens; why this reviewer; activity of the visit | Checks per visit yes; a run-by-run list no. `CommitView` has `paths` and `pathCount` but no line counts. Per-turn rows no. Events are per task, with no filter by visit | read: one endpoint, `GET /api/task/<id>/visit/<n>` (section 9.3) |
| *RunMoreDetails*: pull requests, commits, files changed with line counts | `delivery`, commits with their paths; line counts no | now, without line counts; read for them |
| *RunComplete*: the foreman's summary, scorer results for this run | The summary is a stage output. Scores per task are not on the task | read (scores for one task) |
| *RunHeld*: what changed in the factory, digest from and to, the files | `holds[].from` and `to` (digests). The list of changed files is not returned | read |
| *RunHeld*: "Continue on the new definition", "Cancel" | `ofs accept`, `ofs cancel` | act |
| *RunHeld*: "Keep the old definition for this run" | no such choice in the runtime | new; question 6 |
| *RunFailed*: attempts, why each failed, the output | events of the visit | now, with the visit endpoint |
| "Retry from", "Send back to implement", "Cancel run" | `ofs retry` (with a note), `ofs cancel`. Sending a failed run back to an earlier stage does not exist | act; new for send back from a failure |
| *RunWaiting*: the answer form, a note | `GateView` choices | act (0.3-b) |
| *SendBack*: leave a gate for any earlier stage | a gate offers the choices its factory declares, not any stage | new; question 6 |
| The reply box under every run, "wait for the turn" or "interrupt" | none | runtime: 0.2.10 (`ofs say`); interrupting is not planned |
| *RunBlocked*: the worker cannot go on, its reason and assumptions | none | runtime: 0.2.10 (`blocked`) |
| *RunReopen*: a message reopens a finished run | none | runtime: 0.2.11 |
| *GateCheckpoint*, *RunCheckpoint*: run until a checkpoint, pre-approved gates | none | runtime: 0.3-a |
| *GateAssessed*, *RunNoPerson*: the autonomy assessment | none | runtime: 0.2.12, 0.2.13 |
| *RunStarting*: the foreman's plan | none: a task starts at the blueprint's start | new (belongs with Foreman) |
| *RunQueued*: position in the queue, what is ahead | `OverviewResponse.queued` is a count; no order is returned | read |
| *RunDelivery*: update from main, push, pull request, CI checks of the pull request | `TaskDeliveryView`; the delivery steps are events. Live CI checks are read by a wait stage, not stored per check | now for delivery; read for the check list |
| *RunReviewLoop*, *RunConflict*: review rounds from the forge, the comments, the conflict and its resolution | events of wait and command stages | now as events; a designed body per event kind is work in the page |
| *RunWaitStage*: polls so far, next poll, timeout | wait stage events | now as events; the countdown needs the stage's settings from the map |
| *RunReview*: risk tier and why, candidates and who was skipped, findings per round | `reviewer` on the visit, `MapReviewerPlanView`; findings are in review outputs | read (findings as a list) |
| *RunEvidence*: proofs red to green, criteria, a screenshot, "Log verified" | the evidence sheet route serves a finished HTML sheet, not its parts; `ofs verify` is a command | read: the evidence as data, and a verify endpoint |
| *RunDocuments* | `documents`, the document route | now |
| *PinUnlock* | none | act (0.3-b) |
| "Path through the blueprint" | position and visits against the map | now (drawn in the page) |

### Blueprint (13 boards)

Replaces the factory map. Reads `GET /api/factory/<id>` and `/live`.

| Element | Have | Kind |
| --- | --- | --- |
| The diagram: scopes, stages, gates, transitions | `MapBlueprintView` | now |
| Runs per stage, runs now at a stage | `FactoryLiveResponse` | now |
| *BpStage*: prompt (rendered and source), worker, inputs, outputs, limits, entry and exit | `MapStageView`: `prompt`, `worker`, `adapter`, `model`, `gates`, `checks`, `maxVisits`, `maxAttempts`, `inputs` and `outputs` (each one text, not a list), `outputSchema`. Entry and exit conditions are not a field of the format | now; the lists are drawn from the text or the schema |
| *BpStage*: median time, times sent back | no per-stage aggregate on the map | read (the numbers index has the visits) |
| *BpTransition*: the rule, its priority, "taken 8 of 9", last taken, the line in `factory.yaml` | `MapEdgeView` has the condition. Counts, last taken and the source line no | read |
| *BpGate*: prompt, answers, "answered 8, median wait 9m" | `MapGateView`; the statistics no | read |
| *BpGateAnswerers*: who may answer each gate, delegates, rules that match nothing | not returned. The gates-panel proposal names the fields: `delegates`, `personOnly`, `strayDelegateRules` | read |
| *BpPermissions*, *BpReviewer*, *BpComponents*, *BpInvalid* | `permissions`, reviewer plan, `components`, `diagnostics` | now |
| *BpComponents* "Check for updates" | none | new |
| *BpCode*: `factory.yaml` with line numbers | no route returns a factory file's text | read: `GET /api/factory/<id>/file?path=` (section 9.3) |
| *BpCommands*: command and wait stages, exit codes, `finally` | the map's stage kinds | now, to be checked field by field in its slice |
| *BpCheckpoint* | none | runtime: 0.3-a |
| *BpTour* | none needed | now (page only) |
| "Open in editor", "Copy path" | a path of this machine; opening an editor is an action | G5; act |

### Metrics (3 tabs, plus ResolveNumbers)

Replaces Numbers. Reads `GET /api/numbers`.

| Tab | Have | Kind |
| --- | --- | --- |
| **Reliability**: runs finished by how they ended, time to completion (median, 90th percentile), interventions by kind, rework by stage, failed checks by name, permission denials by kind with examples, runs by adapter with a split, resolved among failed | `NumbersResponse`: `total` and `groups` (`NumbersGroupView`) hold interventions, rework, failed checks and `timeToCompletion` with `median` and `p90`; `denials` are grouped; `split` is none, worker, model or adapter. "Done with no extra help" is to be matched to a measure in its slice | now, nearly whole |
| **Efficiency**: cost per merged pull request, spend by week and by model, scorer spend, most expensive runs, cost by worker and by automation | cost sums exist. "Merged" is not known (below). Per-week series no | read, and see below |
| **Productivity**: pull requests opened, shipped, abandoned; throughput per day; cycle time request → open → first review → merge; revert rate; "merged without human edits" | none of it. The runtime opens a pull request and, in a wait stage, reads its state; it does not record merge time, abandonment, reverts or edits by a person | new: needs the forge read over time. Section 11.6 |
| "↑ 12% vs previous 90 days" on every number | no previous-period value | read |
| Every number opens the runs behind it | yes: every `MeasureView` carries `tasks`, the ids behind its value | now |

### Scorers and Benchmarks (7 boards)

Replace Measure. Read `GET /api/measure`.

| Element | Have | Kind |
| --- | --- | --- |
| Scorer rows: state (validated or not, why), pass rate, runs scored | `ScorerRowView`, `AgreementView` | now |
| Pass rate by scorer, weekly, 12 weeks | one rate, no series | read |
| Sampling rate, stages, observer model of a scorer | not on `ScorerRowView` (it has name, state, agreement, verdict counts, pass rate, the last verdicts) | read |
| *ScorerDetail*: agreement on failed and passed, kappa, bound rubric digest, scored runs with classification, the scorer's own cost | agreement record yes (`AgreementView`, with `kappa`); the last verdicts yes (`ScoreVerdictView`); a scorer's own cost no | now, less the cost |
| *LabelWalk*: label 20 runs, the judge's verdict shown after | The agreement record is read from `scorers/<slug>/agreement.json`. Labelling one run at a time has no command in `docs/cli.md` | act; the runtime side to be specified with it |
| *ScorerNew*: write a `scorer.md` | none | act: the page writes a file into the factory's repository. Question 7 |
| *Benchmarks*: suites, runs with state, tasks pinned to commits, configurations | `BenchRunRowView`, `BenchRunView` (with the suite's slug and name); the suite's task list with its pinned commits is not returned on its own | now for runs; read for the suite |
| *BenchResult*: configurations by task, per scorer, cost, timed-out trials, a recommendation in words | cells, chart points, judge cost apart: yes. The written recommendation and summary no | now, without the prose |
| *BenchNew*, "Re-run", "Export CSV" | `ofs bench`; CSV can be made in the page | act; now for CSV |

### Self-improvement (10 boards)

Replaces Improve. The boards follow the self-improvement design (draft PR 9,
`docs/design/self-improvement.md`), whose slices SI-1 to SI-8 build the runtime side. Today's
`ImproveResponse` describes the older model (patterns and proposal records).

| Element | Have | Kind |
| --- | --- | --- |
| Proposals by state (needs you, in flight, done) | today's proposal rows, in the older model | runtime: SI-3 onward |
| "Next runs": failed runs counted per agent against 25, or 7 days | none | runtime: SI design |
| *Proposal*: what it found, the request, the failed runs with the scorer's reason | partly, in `ImproveProposalResponse` | runtime |
| *ProposalApply*: the diff, the checks, "merging holds 7 runs" | none | runtime; SI-8 ("the page acts") needs 0.3-b |
| *ProposalCompare*, *ProposalApplied*: replay with and without, before and after by digest | none | runtime |
| "Run now", "Mark done", the answer | `ofs improve`, `ofs improve dismiss`; the rest comes with the SI slices | act |

Recommendation: the new page shows today's Improve data in the new layout first (slice 12), as a
read-only list and record, and takes the design's full shape as the SI slices land. It should not
wait for them.

### Workers and Factory definition (3 boards)

New pages; the data is the map's.

| Element | Have | Kind |
| --- | --- | --- |
| *Workers*: each worker with model, adapter, the stages it staffs | `MapWorkerView` | now |
| Runs in 30 days, quality, cost per run, per worker | the numbers split by worker gives runs and cost; quality per worker no | read |
| *WorkerDetail*: configuration, tools and permissions, shared instructions, staffed stages, recent runs | worker view and permissions yes; the text of `worker.md` no | read (the file route) |
| *Definition*: the tree of the factory's files and each file's text, "valid", "reloaded 2m ago" | no file listing, no file text. Validity is `diagnostics` | read (the file route, with a listing) |
| "New worker" | none | act; leave out |

### Foreman (3 boards)

A conversation with a coordinating agent that starts runs, splits a request, reports, sends a
morning summary, asks before starting, and holds runs while a target branch is failing.

Nothing of this exists. The runtime's "foreman" is the worker of a blueprint's top scope inside
one task; there is no agent that lives across tasks, no memory across runs, no thread. Kind:
**new**, and the largest item in the design. See section 11.7 and question 4.

### New run (RunNew)

| Element | Have | Kind |
| --- | --- | --- |
| A request starts a run | `ofs run` | act |
| Templates from `templates/` | no such folder in the factory format | new |
| "The foreman plans the run" | no | new (Foreman) |

### Automations (4 boards) and Settings (2 boards)

| Element | Have | Kind |
| --- | --- | --- |
| Poll automations, history of polls, items seen | none | runtime: 0.2.7 |
| Schedules, git hooks | a schedule starts a task ([execution.md](../execution.md#schedules-that-start-a-task)); git hooks none | hooks: new |
| "Run now", "New automation" | "Run now" acts; the form is drawn off | act |
| "Active on this machine" | dropped by the owner: an automation is on or off in its file | none |
| Settings: runner, data directory, parallel runs | machine config; partly in `MachineView` | read; act to change |
| Settings: agents and whether each is signed in | `ofs doctor` | read (a doctor endpoint) |
| Settings: turn limits for this machine, message mode | config | read; act to change; message mode is 0.2.10 |
| Settings: PIN, auto-lock, lock now | none | act (0.3-b) |
| Settings: self-improvement and autonomy, read-only | factory file | runtime |
| Settings: "Watch CI on target branches" | none | new |
| Settings: toast and desktop notification | page only | now (the page's own setting) |
| Settings: Appearance with themes, a theme file and the colour mode | `/api/themes`, `/theme.css`. The board's Terminal and Soft change shape and are out of date: themes set colours only | now |

### Checkpoints, Autonomy, Follow-ups, Delivery, Commands, Trust

Covered above with the run and blueprint boards they change. Checkpoints is 0.3-a; Autonomy is
0.2.12 and 0.2.13; Follow-ups (interrupt, blocked, reopen) is 0.2.10 and 0.2.11; Delivery and
Commands are drawn from events that exist; Trust (review, evidence, documents, PIN) is part read
and part 0.3-b.

### First run (Wiz1 to Wiz4)

Finds factory files on the machine, picks repositories, names the factory, shows the blueprint,
picks a model default, tests the runner. `ofs register` and `ofs doctor` cover a part. Scanning
the machine for repositories and "create from scratch" do not exist. Kind: act and new; last in
the order.

## 4. The count

An estimate by board, counting a board once by the hardest thing on it. The boards were read one
by one for section 3 but not each assigned by a rule, so read the shares, not the digits:

| Kind | Boards | Share |
| --- | --- | --- |
| now (with small read additions) | about 34 | a third |
| read (an endpoint or fields first) | about 14 | a seventh |
| act (the write path, mostly behind the PIN) | about 16 | a sixth |
| runtime (a roadmap item first) | about 22 | a quarter |
| new (not planned in the runtime) | about 10 | a tenth |

The split is rough: many boards mix kinds, and a board counted "now" may lose one element until
its field exists. What it shows is firm: **the page can reach parity with today, in the new
design, without waiting for the runtime; everything past parity waits for something.**

---

# Part B: the technical approach

## 5. The stack

The owner set the base: Node, Hono, Vite, React, SQLite. A list of libraries was proposed in the
same conversation; it is assessed here against what this repository already has and requires.

Two facts shape every choice:

- **The policy.** Today's server sends `default-src 'self'; script-src 'self'; style-src 'self';
  img-src 'self'; connect-src 'self'; font-src 'self'; frame-src 'self'; object-src 'none';
  base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. No inline script, no `<style>`
  element made at run time, no `style="…"` attribute in markup, no `data:` image, nothing from
  another origin. Browser tests fail on any violation and on any outside request. This is the
  page that shows text written by agents; the policy is why a hostile log line cannot do
  anything. **Recommended: keep it unchanged.** A library that cannot live under it is replaced.
- **What is already here.** The page package already runs React 19, Vite 8, Tailwind 4, zod 4,
  TypeScript 6, Vitest with Testing Library, Biome, oxlint and knip on Node 24. The "different
  stack" is, in practice: Hono in place of the hand-written server, a router and a query library
  in place of the hand-written ones, and a set of component libraries in place of the hand-built
  kit.

| Proposed | Verdict | Why |
| --- | --- | --- |
| Node 24 | keep | already required |
| Hono, with its typed client | adopt | Replaces `http.ts`, `routes.ts` and the dispatch in `server.ts` (about 500 lines). The handlers in `api/*.ts` are functions from a context and parameters to a view; they move with little change. The typed client gives the page the response types that `data/schemas.ts` checks by hand today |
| Vite, React 19, TypeScript | keep | already here |
| SQLite, read through the runtime's store | keep, and no second database yet | The runtime uses `node:sqlite`. The app opens the same stores read-only through `ReadHome`, as today. An app-owned database is added only when a feature needs state the runtime does not own (question 1) |
| zod, schemas shared by server and page | adopt for requests; keep `api-types.ts` for responses | Request bodies of the write path and search parameters are validated with zod on both sides. Converting 1,100 lines of response types to zod buys little once the typed client carries them |
| TanStack Query, one `EventSource` that marks queries stale | adopt | This is what `data/feed.ts` and the page's fetch layer do by hand. The feed's rule (an append names a factory and a task; refetch what shows them) maps onto query keys |
| TanStack Router, zod search parameters | adopt | Filters, ranges and tabs live in the address today, by hand (`shell/routes.ts`, `tasks/filters.ts`, `numbers/controls.ts`). History addresses in place of `#/`: section 11.3 |
| State in the address first, Zustand for the rest | adopt the rule, defer Zustand | Nothing found that needs a store beyond the address and the query cache; add it when something does |
| Tailwind 4 with tokens as CSS variables | keep | already the method (section 7) |
| Base UI for primitives | adopt, after slice 0 | The kit hand-builds dialog, popover, menu, tabs, tooltip. The design adds select, combobox, switch, toast, command list. Unstyled primitives fit the token method. Must pass the policy |
| tailwind-variants (or cva) with clsx | adopt one | the kit's `cx.ts` does the joining now |
| Lucide | adopt | Icons are imported as components, so they are part of the script, not a request. Today's icons are hand-drawn SVG files |
| cmdk | adopt, after slice 0 | the design has a command list (`/`) |
| Sonner | **doubt** | It puts its stylesheet into the page with a `<style>` element at run time, which the policy refuses. Use Base UI's toast, or a toast of our own (the design has one toast shape) |
| TanStack Virtual | adopt | a task with 5,000 events is a tested case today |
| TanStack Table | defer | The design's tables sort and filter on the server side of the address. Add it if a table needs column logic |
| Recharts | adopt, with a rule | The design has line, stacked bar, sparkline, scatter and a heat grid. The hand-written charts (`kit/chart-layout.ts`) carry two rules a library does not know: a series is told apart by shape (solid, hatched, dashed), not colour alone, and a missing value is a gap, not zero. Both must be kept through Recharts' own options (`connectNulls` off, patterns for fills, dash arrays for lines) and asserted in tests. If slice 0 shows it cannot, keep the hand-written layout and restyle it |
| react-markdown, sanitised | adopt, narrowly | question 3 and section 11.2 |
| Shiki | adopt, with a rule | Two conflicts with the policy. Its default output is `style="color:…"` on every token: use its class-based or CSS-variable output and a stylesheet of ours. Its default engine is WebAssembly, which `script-src 'self'` refuses to compile and the server would not serve: use its JavaScript engine, or highlight on the server. Load grammars for YAML, Markdown, diff, shell, JSON and TypeScript only |
| A diff viewer, chosen at specification time | keep ours | `kit/diff.tsx` is 93 lines and draws the unified diff the design shows |
| Sandboxed frame for HTML documents | keep | already built, with its own policy (`sandbox; default-src 'none'; …`); in the page its inline scripts run (660) |
| `Intl` for dates and numbers | keep | already the method |
| Vitest, Testing Library, Playwright with axe | keep | already here |
| Biome, oxlint, knip | keep | already here |

One addition: **fonts.** The design is set in Inter and JetBrains Mono; today's page uses system
fonts and the server serves only `.js`, `.css` and `.svg` by name. Recommended: ship the two
variable fonts as `.woff2` in the package (both are under the Open Font License), served from the
app's own origin, with `.woff2` added to the list of served kinds. No font service.

## 6. What carries over

| Part | Carries? | Notes |
| --- | --- | --- |
| API handlers (`src/ui/server/api/*.ts`, 2,000 lines) | **yes** | Each is a `Route`: a pattern and a function from the context, the URL and the parameters to a view, with errors thrown as `HttpError`. One small adapter mounts all of them on Hono; the few that write to the response themselves (blobs, documents, the sheet) are adapted by hand |
| Indexes and context (`context.ts`, `index-cache.ts`, `numbers-index.ts`, `measure-index.ts`, `factory-map.ts`, `map-*.ts`, `slim.ts`, `lenient.ts`) | **yes** | The work of reading the stores quickly; untouched by the change of framework |
| `api-types.ts` | **yes** | The contract; grows with section 9.3 |
| The live feed (`live.ts`, SSE, a poll of `MAX(seq)` per factory) | **yes** | Hono streams it. The page side is replaced by TanStack Query invalidation |
| Security helpers (`http.ts`: headers, Host check, method check, the two frame policies) | **the rules yes, the code no** | Rewritten as Hono middleware. Section 10 |
| The server's tests (`test/ui/*.test.ts`) | **yes** | They start a server through one helper (`test/ui/helpers.ts`, `startUiServer`), then call the API over HTTP and read JSON. Pointing the helper at the new server runs the whole set against it. This is the strongest asset in the move |
| The fixture home (`src/ui/fixture/make-fixture-home.ts`) | **yes** | Makes a home with factories, tasks in every state, scores and benchmark runs. Every browser test starts from it. It will need the states the design adds |
| Page logic with no React and no kit (about 4,500 lines) | **yes** | `views/task/known-events.ts` (489 lines: a body for each event kind), `task/groups.ts`, `task/payload.ts`, `task/event-flags.ts`; the map layout (`views/factory/layout/*`, 1,000 lines: ranks, positions, routes of edges, nested scopes); `numbers/number-specs.ts`, `numbers-format.ts`; the words files (`factory/words.ts`, `improve/words.ts`); the per-view schemas; `tasks/filters.ts`; `kit/chart-layout.ts` if Recharts is not used |
| The map layout against the design's diagram | **to check** | The design draws nested scopes top to bottom with gates as nodes between stages; today's layout ranks left to right. The graph code carries; the placement is redone in slice 8 |
| The kit (`ui/src/kit`, React components) | **no** | Replaced by primitives from Base UI styled with the new tokens. Its states list is the checklist for the new components |
| The views (`ui/src/views/*/*.tsx`) | **no** | Redrawn |
| Themes (`theme/`, `styles/themes/`, `/api/themes`, `/theme.css`, `ofs ui --theme`) | **the method yes, narrowed to colour** | Kept (decided), for colours only. What was learned holds: a theme is one CSS file that sets tokens and nothing else, and `ofs ui --theme <file>` serves a person's own at `/theme.css`. New: the file may set colour tokens only, and the server refuses any other declaration. The default theme is the new design. Terminal and Soft set corners, lines and type, so they are not carried; a second built-in colour theme is slice 13a. A person's existing theme file names old tokens and sets more than colour: the changelog says what a theme may now hold |
| The token method (three layers, `light-dark()`) | **yes** | Section 7 |
| Hash routes | **no** | History addresses. Old `#/task/<id>` links are redirected by the page for one release (section 11.3) |
| The 62 browser tests (`test/browser/app/`) | **the frame yes, the assertions no** | The helpers, the fixture, the axe pass per view, the no-outside-request and no-violation checks carry. About 280 selectors name the old page's words and roles and are rewritten view by view |
| Quality gates (`ui/quality/source-rules.ts`, the coverage floor, knip) | **yes** | The source rules ("no log text as markup", no `eval`) are extended, not dropped |
| The kit page | **as a development route** | Built only in development mode; it is what the axe pass and the visual check of each component run against |

## 7. The design language against today's tokens

Today's tokens are three layers in `ui/src/styles/tokens/`: primitives (raw values), semantic
(what a value means, each a `light-dark()` pair), component (what a part uses). **The method is
kept.** The values and several meanings change. The design's token file gives light values only.

| Subject | Today | The design | What to do |
| --- | --- | --- | --- |
| Greys | Warm greys, `--ofs-grey-*` | Cool, near-neutral: page `#fdfdfd`, surface `#ffffff`, sidebar `#f7f5f8`, canvas `#edebee`, hover `#efedf0`, active `#e2e1e1` | Replace the primitive scale. The semantic names `page`, `surface`, `surface-alt` hold; add `sidebar`, `canvas`, `hover`, `active` |
| Ink | `ink`, `ink-2`, `muted`, `faint` | Six steps, 900 `#000` to 300 `#a1a1a3` | Map 900→`ink`, 700→`ink-2`, 500→`muted`, 400→`faint`. **Two steps fail contrast** as text on white (400 is about 3.9:1, 300 under 3:1; the token file says so itself). Darken 400 to pass 4.5:1 and keep 300 for lines and disabled marks only. axe is the gate |
| Lines | `line`, `line-strong` | Six line values | Keep two semantic lines plus `line-ink` for the dark rule; fold the rest |
| Accent | Amber, and only for "needs a person" | Blue `#1c68f7`, for anything you can act on; a focus ring `#4468b8` | The rule changes. `accent` becomes "interactive". "Needs a person" becomes a state colour (warn) with its word |
| States | One accent, the rest grey with words and shapes | Five state colours with backgrounds: ok, fail, run, warn, merge | New semantic group `state-*`. The rule "never by colour alone" stays: every state keeps its word, and the browser tests assert the word |
| Stage hues | none | A hue and a wash per stage kind | New component tokens for the diagram and the timeline. Decorative: never the only carrier of meaning |
| Charts | Three series told apart by solid, hatched, dashed | Five colours and a five-step heat ramp | Keep shape as the second channel (section 5, Recharts). The heat ramp needs a number in each cell, which the design shows |
| Type | System stacks, root 13px, six steps | Inter and JetBrains Mono; display 32/700 down to micro 12 and an 11 overline | Replace the scale; ship the fonts. Root size returns to the browser's default so that zoom and user settings hold |
| Spacing | Density × 4px | 4, 8, 12, 16, 24, 32 | Same base. Density as a setting is dropped: a theme sets colours only |
| Radii | 5, 7, 9, 999 | 6, 8, 10, 12, 999 | Replace |
| Shadows | One | Four (float, composer, toast, tour) | Add as component tokens |
| Sizes | none fixed | Top bar 60, sidebar 272 (56 collapsed), row 36, inspector 439 | Component tokens. The design is drawn for a wide window; what happens under about 1,100px is not drawn (question 9) |
| Dark | Every semantic token has a dark value | **No dark values** | The dark palette is derived (section 11.5) |

Light and dark are done as today: `color-scheme` on the root, every semantic token a
`light-dark()` pair, the choice (system, light, dark) kept in the browser.

Themes set colours only, as in a text editor (decided). A theme is one CSS file that gives the
colour tokens a light and a dark value, chosen by `data-theme` on the root or supplied with
`ofs ui --theme`. It cannot set type, spacing, radii, line widths, shadows or sizes, so a theme
cannot move or resize anything, and layout is tested once.

What keeps this true, each a failing check:

- No component names a primitive or a raw colour; every colour on the page is a semantic or
  component token. A chart or a highlighter that takes colours as arguments is given token values
  read from the root, not constants.
- Colour tokens are opaque. A wash or an overlay is its own token with a solid value, so the
  contrast of text on it can be computed without a browser.
- A theme file is read by the server before it is served: a declaration that is not a known
  colour token with a colour value is refused, with the line named. This also means a theme
  file cannot carry any other CSS into the page.

How themes are tested, which is what makes them cheap:

- **Contrast, for every theme in both modes, with no browser.** The repository holds one list of
  pairs that must be readable: each ink on each surface it is used on, state text on its
  background, the accent and the focus ring against what they sit on (4.5:1 for text, 3:1 for
  lines, rings and large marks). A unit test computes every pair for every built-in theme. The
  same check runs on a person's own file at start and prints what fails; it warns and does not
  refuse.
- **The whole browser suite, once:** in the default theme, light.
- **The workbench, for every theme and mode.** One page, built for tests and development and
  not part of the app: a canonical style guide that draws every component in every state, on
  each surface it may sit on, and a section of known hard cases. The hard cases start with
  washes and overlays, text on each state background, every chart series together, highlighted
  code, a diff, the diagram's nodes with their stage hues, focus rings, disabled and selected
  marks, and a toast over content. The test loads this one page per theme and mode and runs axe
  on it. axe measures contrast as drawn, so it catches a pair missing from the list; the list is
  then extended. No real screen is loaded, so the cost is one page per theme and mode however
  many screens the app has.
- **A rule that keeps the workbench honest:** a colour defect found in the app is fixed together
  with a new case on the workbench that would have caught it.
- **A sweep of the real app, off the gate.** What components in isolation cannot show is a
  combination nobody drew: a component on a surface the workbench never put it on. For that, a
  scheduled job (nightly, and before a release) loads real screens in other themes and modes
  with axe. Its coverage is a setting: the share of screens × themes × modes it visits, chosen
  by a seed it prints, so a failure can be run again exactly. At 100% it is the full matrix.
  The gate itself stays fixed and repeatable: nothing on it is sampled, so a change never passes
  or fails by chance.

What colour alone can still get wrong, and its guard: a state told by colour alone (the word is
always there, asserted in the browser suite); chart series that a theme makes alike (series also
differ by shape); a focus ring that vanishes (it is in the pair list).

## 8. The path

Three paths were asked for. The owner's later word narrows them: the new page is a new app on a
new stack, built side by side or all at once.

### 8.1 View by view, inside the old page

Replace one view at a time in `ui/`, behind the old shell.

- **What a person sees:** for months, a page in two visual languages: a new Runs list that opens
  an old task page.
- **What breaks:** the new shell (sidebar, factory switcher, top bar) is the first thing the
  design changes, and every view sits in it; there is no order in which the old shell holds new
  views well. The old kit and the new primitives ship together, with two token sets on one root.
  The router and data layer cannot be swapped under living views without touching all of them.
- **Tests:** each view's tests are rewritten as it moves, which is fine; the per-theme axe passes
  fail for every new view until each theme has values for the new tokens.
- **Risk:** high, for no gain. **Ruled out** by the change of server, router and data layer.

### 8.2 A new package beside the old, on `main` (recommended)

A new folder, `app/` (page) with its server in `src/app/server/`, built and shipped in the same
npm package. `ofs ui` starts the old page; `ofs ui --next` starts the new. When the new covers
what the old covers (after slice 13), one task makes the new the default and keeps the old as
`ofs ui --classic` for one release; the next deletes the old page, its server shell
and its browser tests.

- **What a person sees:** the old page, whole and unchanged, until the day the new one is at
  least its equal. From the first slice, anyone can run `--next` and see what exists.
- **What breaks:** nothing in the old page. The package grows by the new page's files until the
  deletion. Two servers share the API handlers, so a change to a handler serves both: an added
  field is safe; a changed or removed one must wait for the deletion, or be made under a new
  name.
- **Tests:** the 62 old browser tests stay green and untouched until deleted. The server's tests
  run against both servers by switching the one helper that starts a server (the same requests,
  the same answers), which proves the port. New browser tests are written per slice in a new folder, on the same fixture
  and helpers.
- **Fit with how this repository works:** each slice is one factory task that merges to `main`
  and is small enough to review. `api-types.ts` and the handlers change every week with the
  0.2.x work; a slice built on `main` always builds on the current ones. Only the foreman merges
  to `main`, and that is what a factory task's ship gate already is.
- **Risk:** medium-low. The cost is carrying two pages for a while: two sets of quality gates
  (coverage floor, knip, source rules) and the discipline of not fixing the old page's looks.

### 8.3 All at once, on a long-lived branch

The same new package, built on an epic branch and merged when done.

- **What a person sees:** nothing, then everything.
- **What breaks:** the branch drifts from `main` under it. The API handlers, their types, the
  fixture and the event kinds are among the most-changed files in the repository; every 0.2.x
  item that touches the page lands on the old page and must be
  carried to the branch by hand. Factory tasks would need to deliver onto the branch (a task can
  name the branch it delivers onto, so this works) and the branch would be merged up from `main`
  often.
- **Tests:** the same new tests; the old ones are deleted in the final merge, which is then a
  very large change to review at once.
- **Risk:** medium-high. The gain is a `main` that never holds two pages. It is the right choice
  only if shipping `--next` in releases is unwanted.

### 8.4 Recommendation

**8.2.** The deciding points: the files the new server shares with the runtime change weekly; the
owner reviews by use, and `--next` gives something to use after every slice; the old page's tests
keep guarding what people rely on until the moment it is replaced; and the final deletion is one
small, mechanical task instead of one enormous merge.

If the owner prefers a `main` with one page at all times, 8.3 with the same slices is the
fallback, and nothing in sections 9 to 11 changes.

## 9. The order

Each slice is one factory task. After each, `ofs ui --next` is a usable page, and `ofs ui` is
untouched until slice 14.

On size: the record of the repository's own factory (`docs/dogfood.md`) shows one whole view of
the old page as one task took 30 to 95 minutes and up to four review rounds, and the Numbers view
failed at its visit limit. The slices below are cut smaller than "a view" where a view is large.

### 9.1 To parity with today (no runtime feature needed)

Plugin support is not one late slice. The page is made ready for plugins as it is built (the
parts marked **For plugins** below, and the contract before slice 1); the runtime's plugin host
is built beside these slices (9.4); the page draws plugin content in slices 25 and 25a.

| # | Slice | Usable after | Depends on |
| --- | --- | --- | --- |
| C | **The contribution contract, version 0.** A short document, not code: the names of the slots and the schema of each view component a plugin may describe, agreed with the plugin design | Nothing to see; slices 1, 2, 5 and 10 build to it | the plugin design |
| 0 | **The proof.** New package; Hono server with every security rule of section 10 as middleware; the old API mounted unchanged; one empty page that loads each chosen library (Base UI dialog, popover, toast and select; cmdk; Recharts; Shiki; react-markdown; TanStack Virtual) and both fonts. Browser tests: no policy violation, no outside request, axe clean. The server's existing tests run against the new server too **For plugins:** every read goes through one place that knows a factory's stores, so the extension store is one more store. | A blank shell that proves the stack, or names the library to drop | none |
| 1 | **Tokens and primitives.** The three token layers with the design's values as the default theme, light and derived dark; the colour-only theme mechanism (`data-theme`, `/theme.css`, `ofs ui --theme` with the file checked), the contrast test over the pair list and the workbench page with its hard cases; button, field, select, switch, tabs, badge and state pill, table, card, dialog, popover, tooltip, toast, the "locked, here is the command" block (G2), empty and error states. The workbench shows each in each state; axe on it for every theme and mode **For plugins:** the view components a plugin may describe (text, status, statistic, table, timeline, link, charts) take plain data checked by a schema, to the contribution contract; the stale and unavailable states. | The kit route | 0 |
| 2 | **Shell and data layer.** Sidebar with the factory switcher and counts, top bar with the runner state and live badge, the toast for a gate; router with history addresses and a redirect from old hash links; the query client and the one event source that marks queries stale **For plugins:** navigation drawn from a list; live refresh by a general key, not only by task; the first named slots. | Navigation among empty pages, live counts | 1 |
| 3 | **Dashboard.** Needs you, factory cards, problems, the runner line. Read-only: actions show their command | The first real page | 2; small additions to the overview (held, queued, readiness and diagnostics counts) |
| 4 | **Runs list.** Tabs by state, filters, sort, search, empty state, the resolved mark | Find any run | 2 |
| 5 | **Run detail, timeline.** Header, facts column, the timeline by stage, gates in the timeline with the locked form, the failed and held and resolved banners, path through the blueprint **For plugins:** the timeline takes rows from more than one source; the run summary and detail slots. | Read a run end to end, copy the command to answer | 4 |
| 6 | **Run detail, depth.** The visit endpoint (9.3); stage opened in place and the stage drill-in: checks run by run, permissions, commits, turns, reviewer, activity with filters; unknown events as plain rows (G4); the address of one event (G3); virtual list for long activity | Everything today's task page shows | 5 |
| 7 | **Evidence, documents, delivery.** The Evidence and Documents tabs, the sandboxed document frame, delivery, review rounds, wait stages, conflicts as designed bodies of their events; "more details" | The run pages complete | 6 |
| 8 | **Blueprint, diagram and inspector.** The diagram in the design's placement, the overview inspector, stage, transition, gate, nested scopes, invalid files | See the factory | 2 |
| 9 | **Blueprint, the rest.** Permissions, reviewers, components, gate owners (fields added), commands and `finally`, the code view (file route), the tour | The blueprint pages complete, less checkpoints | 8 |
| 10 | **Metrics, Reliability.** The tab that today's Numbers fills, with 90 days and the previous-period values, and each number opening the runs behind it (the ids are already returned); Runs list "filtered from Metrics" **For plugins:** measures and tabs come from a registry. | Numbers in the new design | 4 |
| 11 | **Scorers and Benchmarks.** List, scorer detail, benchmark list and result, CSV export. Read-only | Measure in the new design | 2 |
| 12 | **Self-improvement, as it is today.** Today's proposals and records in the new layout, read-only | Improve in the new design | 2 |
| 13a | **Themes.** The Appearance setting (theme and colour mode); one more built-in colour theme to prove the mechanism; the scheduled sweep of real screens with its coverage setting | A second theme | 1 |
| 13b | **One set of words** (11.11): CLI and MCP names with aliases, documents, printed messages | The same words in the terminal and the page | none |
| 13 | **Workers, Factory definition, Gate history, Runs board.** From the map, the file route, answered gates and positions | Every read-only page | 9 |
| 14 | **The switch.** *Built (1176 to 4, 584).* `ofs ui` starts the new page; documents (`docs/ui.md`, `docs/cli.md`) rewritten. The old page, its server shell and its browser tests are deleted, and `--classic`, which started it for a while, is a usage error | One page | 3 to 13 |

Slices 3, 4, 8, 11 and 12 depend only on slice 2 and can run at the same time, in separate
tasks; they touch different folders. Slices 5 to 7 are a chain. The number of tasks at once is
not the constraint; review rounds are.

### 9.2 Past parity

| # | Slice | Depends on |
| --- | --- | --- |
| 15 | **The write path and the PIN (roadmap 0.3-b).** `ofs pin set`; unlock, auto-lock; the acting routes of section 10; answer a gate from the run page. The first time the page changes anything | 14; 0.3-a only if "run until" is in the form |
| 16a | **The runner from the page.** Start, drain, stop; parallel runs (11.4) | 15 |
| 16 | **Acting on a run.** Retry, cancel, accept a held run, mark resolved, start a run (New run without templates or a plan) | 15 |
| 17a | **Draft and publish factory files** (11.10): new scorer first, then automation and worker | 15 |
| 17 | **Acting elsewhere.** Label walk, queue a benchmark run, answer a proposal, register a factory, fix readiness | 15; proposal answers want SI-8 |
| 18 | **Metrics, Efficiency.** Spend by week and model, scorer spend, most expensive runs; "per merged pull request" once merges are recorded | 10; 11.6 |
| 19 | **Checkpoints** on the gate form, the run and the blueprint. Built ([`ui/task.md`](../ui/task.md), [`ui/blueprint.md`](../ui/blueprint.md)) | 0.3-a, 15 |
| 20 | **Reply, blocked, interrupt, reopen** | 0.2.10, 0.2.11, 15 |
| 21 | **Autonomy:** the assessment on a gate, the policy and its record | 0.2.12, 0.2.13 |
| 22 | **Automations** | 0.2.7 for polls; schedules and Run now are built, hooks are unplanned |
| 23 | **Self-improvement in the design's full shape** | SI-3 to SI-8 |
| 24 | **Settings** (machine, agents, limits, session) | 15; a doctor endpoint |
| 25 | **Contributions.** The contributions endpoint, the renderer for plugin views in every slot, the extension store in the fixture home, and a synthetic fixture plugin | 14; the plugin host and its store (section 14) |
| 25a | **Metrics, Productivity, as a plugin** | 25; section 14.3 |
| 26 | **First run** | 17 |
| 27 | ~~Foreman~~ | not built: the role is a session in an MCP client (11.7) |

### 9.3 What the API must gain

Read paths, in the order the slices need them. All are additions; none changes a field the old
page reads.

| Addition | For | Source |
| --- | --- | --- |
| Overview: held tasks in "needs you"; a held count and a 7-day completed count per factory; tasks waiting without a slot; readiness and diagnostics as counts | 3 | index, map readiness |
| `GET /api/task/<id>/visit/<n>`: check runs with their output references, permission requests allowed and denied, line counts of the visit's commits, turns with tool-call counts and tokens, the reviewer plan as applied, and the visit's events (paged, by kind) | 6 | the log; `git` for line counts, through the runtime's existing read of commits |
| Task: line counts of the files changed; queue position; scores for this task; what changed in a held task's factory (file list) | 5 to 7 | index, scores, `git` |
| Evidence as data (proofs, criteria, flags), beside the finished sheet; a verify endpoint (`ofs verify` as a read) | 7 | evidence, verify |
| Map: `delegates`, `personOnly`, `strayDelegateRules` on gates; per-stage median time and times sent back; per-transition times taken and last taken; source line of a stage, gate and transition | 8, 9 | config, numbers index, the YAML parser's positions |
| `GET /api/factory/<id>/files` and `/file?path=`: the list of the factory's own files and one file's text. Only files the factory definition names (the factory file, workers, stages, scorers, benchmarks), never an arbitrary path | 9, 13 | the factory folder |
| Numbers: a 90-day range (today `RangeKindView` is today, 7d, 30d, all); the previous period's value for each measure | 10 | numbers index |
| Measure: weekly pass-rate series per scorer; each scorer's sampling, stages and observer; a suite's tasks and pinned commits | 11 | scores index, scorer files |
| Numbers split by worker: quality per worker | 13 | scores index |
| Task: what started it (manual, automation, hook) | 22 | written by 0.2.7 |

### 9.4 The plugin work beside the page

Runtime work from the plugin design, in its own order. It touches no slice of the page and can
start when 0.2.5 is done.

| # | Work | Meets the page at |
| --- | --- | --- |
| P1 | The host and the SDK: install, link, enable, diagnose, disable, roll back, with a fixture plugin | Slice 25 reads what is installed and enabled (14.7) |
| P2 | Deliveries and outcomes: the extension store, sync, replay, projections | Slice 25 reads the store; the fixture home gains one |
| P3 | Views and measures: what a plugin registers, served as data to the contract of slice C | Slices 25 and 25a |
| P4 | Improvement signals from plugins | Slice 23 |
| P5 | The pull request outcomes plugin (Productivity) | Slice 25a |

P1 and P2 need nothing from the page. P3 needs the contract (slice C), which is why the
contract comes first of all.

## 10. The server: what must hold

Today's guarantees, each asserted by a test, and how each is kept on Hono:

| Guarantee | Today | On Hono |
| --- | --- | --- |
| Answers only on loopback, only to its own `Host` | `allowedHosts` in `http.ts` | The first middleware, same list, same 403. Keeps DNS rebinding out |
| One policy on every response; no CORS header ever | `SECURITY_HEADERS` | A middleware that sets them on every response, errors included. Tests read the headers of every route |
| Two narrower policies for framed content (the evidence sheet; a document, sandboxed) | `SHEET_CSP`, `DOCUMENT_CSP` | Set by those two routes; the tests in `documents.test.ts` carry over as they are |
| Serves only its own built files, by name | a fixed list of kinds | The same, with `.woff2` added; `index.html` for any page address (history routing) |
| Reads only: every store opened read-only, nothing created, a newer schema is reported and not migrated | `ReadHome`; `readonly.test.ts` checks the home byte for byte after reading everything | Unchanged; the test runs against the new server |
| **Cannot act:** the server's import graph reaches no human-only module and nothing that runs a task | `imports.test.ts` walks the imports | Kept for everything except one folder (below) |
| The API never sends a path of this machine | a test | Kept, narrowed if question 5 says so |
| GET only | 405 otherwise | Kept for every read route |

**The write path is one folder with its own rules** (slice 15). `src/app/server/act/` is the only
place that may import the runtime's human-only modules, and the import test is rewritten to say
exactly that: the read routes still reach none of them, and nothing else in the server reaches
`act/`. Its routes:

- accept `POST` only, with a JSON body checked by a zod schema shared with the page;
- require the unlocked session (a cookie that is `HttpOnly`, `SameSite=Strict`, bound to this
  server's start and port), an `Origin` header equal to the server's own, and a token the page
  reads from the unlock answer (so a form on another site cannot act even with the cookie);
- write through the same functions the CLI calls (`ofs answer`, `ofs retry`, `ofs cancel`,
  `ofs accept`, `ofs resolve`, `ofs run`), so the log records one kind of answer, marked as given
  "in this app";
- are refused when the session is locked, with the command to run instead;
- never run for a delegate or an agent: the PIN is entered by a person, and the design's rule
  ("agents on this machine can't use this session") is what 0.3-b must make true. How the PIN is
  stored and checked so that an agent with the same user's file access cannot unlock is 0.3-b's
  own design question and is not settled here.

`form-action 'none'` stays in the policy: the page acts by `fetch`, never by a form post.

## 11. What is really hard

### 11.1 The libraries under the policy

Component libraries often add a `<style>` element at run time or write `style="…"` into markup.
Either is refused by `style-src 'self'`. (Setting a style through the DOM from script, as React
does for a `style` prop, is not refused; a library that positions a popover that way is fine.)
Known or suspected: Sonner (a `<style>` element), Shiki (inline colour per token, and a
WebAssembly engine, by default),
possibly parts of Base UI and Recharts. Loosening the policy with `'unsafe-inline'` would remove
the protection against injected style on the page that shows agents' text; a nonce would need
every library to accept one. **Slice 0 exists to find out before anything is built on them.** A
library that fails is configured around the problem or replaced; the plan names the replacement
for each (section 5).

### 11.2 Rendering what agents wrote

Today, by rule and by a source check, no text from a log is ever markup and no URL from a log is
a link. The design renders Markdown in gate briefs ("Proposed scope" with a list), stage outputs,
the foreman's summary, prompts, worker files and pull request bodies, and highlights code.

The risk is not script (the policy stops it; react-markdown makes no raw HTML unless told to).
It is a link or an image that sends a person or a request somewhere: an agent's output that says
"approve at this address". The rule, as one component used everywhere:

- Markdown is rendered for **factory files** (prompts, worker and scorer files) and **accepted
  stage outputs and gate briefs**. Raw tool output, command output and unknown payloads stay
  plain text, as today.
- No raw HTML. No images (the policy already refuses any outside image). Nothing is fetched by
  rendering.
- **Links are followed** (decided). A link opens in a new tab with `rel="noopener noreferrer"`.
  Only `http:` and `https:` addresses become links; anything else stays text. Because the words
  of a link are the agent's and the address may not match them, the address shows on hover and
  focus, as a browser's status line does.
- The source rule in `quality/` is rewritten from "no log text as markup" to "log text becomes
  markup only through this component", and stays a failing check.

### 11.3 Addresses

Today's addresses are hash routes. Nothing in `src/` outside the page prints one (checked), so
no CLI output breaks. History addresses need the server to answer any page address with the
page; the Host check and the policy apply to that answer like any other. Proposed shape:
`/f/<factory>/runs`, `/f/<factory>/runs/<task>`, `/f/<factory>/runs/<task>/visits/<n>`,
`/f/<factory>/runs/<task>/events/<event>`, `/f/<factory>/blueprint`, `/f/<factory>/metrics`, and
so on, with filters and tabs as search parameters checked by zod. Old hash links are redirected
by the page for one release. Built with slice 2, without the prefix `/f` and with tasks under
`/<factory>/tasks/<task>`: [`language.md`](../design/language.md#the-frame).

### 11.4 Starting the runner from the page

The dashboard has "Start runner". The page's server is a read-only process by design; the runner
is the process that spends money and runs agents. Starting one from the other means the page's
server spawns a long-lived process that outlives it, or becomes it. Decided by the owner: the page may start and stop
the runner. How, so that the page's server stays what it is:

- Starting is an action like any other: behind the PIN, in the acting folder of section 10. The
  server launches `ofs start` as a separate, detached process with its own lock and log, exactly
  as a terminal would; it does not become the runner, and closing the page does not stop it.
- Stopping asks the runner to drain: the running stage ends at its next safe point, as the
  design says. A second, explicit choice stops at once.
- The page shows which runner it is talking to (process, since when, started from where), so a
  runner started in a terminal and one started from the page read the same.
- Changing the number of parallel runs is a write of the machine config, in the same slice.

This is slice 16a, after the PIN.

### 11.5 Dark mode with no dark design

The token file has light values only, and two of its inks fail contrast in light. The dark
palette must be made here: the semantic layer is small (about 30 values), so it is a table, not a
system. Recommended: derive it (surfaces inverted on the same cool-grey scale, state and accent
colours shifted to hold 4.5:1 on the dark surface, washes recomputed), gate it with axe in every
browser test in both schemes, and have the owner review it by use. Stage hues and the heat ramp
need the most care; they are decorative and may be muted in dark.

### 11.6 Numbers the runtime does not have

The Productivity tab and half of Efficiency count pull requests after the runtime let go of
them: merged or abandoned, when, reverted later, edited by a person before merge. The runtime
opens a pull request and, where a factory has a wait stage, polls it until it changes; then the
task ends. Counting outcomes needs a reader that visits the forge for finished tasks' pull
requests on a schedule and records what it finds. That is a runtime feature with its own
questions (which forge, whose credentials, what a revert is). It is not on the roadmap.
Recommended: build Reliability first (it is today's data), Efficiency without the "per merged"
figures next. Since decided: the forge reader is a plugin, and Productivity is its tab
(section 14.3).

### 11.7 The foreman

The design's Foreman is the product's front door: a conversation that starts runs and reports.
The runtime has nothing like it: no agent across tasks, no memory, no thread store, no rule for
what it may do without a person. It is a design of its own, in the class of the agent-messaging
and self-improvement designs, and it touches the human-only boundary (an agent that starts work
and holds runs). Decided by the owner: there is no foreman in the page. The role is taken by a session in any
MCP client, through the runtime's MCP server (`ofs mcp`, `docs/mcp.md`), which already lets an
agent list factories, start a task, read a task, its gates and its log, and which cannot answer
a gate, cancel or retry. The client supplies what the boards drew as the foreman's own: the
conversation, the memory across runs, splitting one request into several tasks, asking before
starting, the morning summary. "New run" in the page is a request box that starts a task
(slice 16).

What this asks of the MCP server and the page, to be weighed when it is taken up:

- Tools to read what a coordinator reports on and the server does not offer yet: the numbers,
  the scores, the improvement proposals.
- A way to wait for a change (a gate opened, a task ended) without polling.
- The human-only boundary stays as it is: no tool answers a gate. A session that may answer
  does so as a declared delegate, through the CLI, and is recorded as one.
- The page shows what started a task (a person in a terminal, the page, an MCP session, an
  automation), which is the "trigger" field section 3 lists as missing.

### 11.8 The diagram

Today's layout code ranks a nested graph and routes its edges; it is the hardest code in the
page (four review rounds when it was built). The design's diagram differs in direction, in how a
scope is drawn, and in gates and checkpoints being nodes. The graph and ranking code carries; the
placement and the drawing are redone. Slice 8 is the likeliest to need a second task.

### 11.9 Two pages at once

Between slice 0 and slice 14 the repository holds two pages. The rules that keep this cheap: the
old page gets fixes only for what is wrong, not for looks; a handler change is an addition; the
new package has its own coverage floor and source rules from slice 0, not added later.

### 11.10 Writing into the factory's repository

Decided by the owner: the page may create and change factory files (a scorer, an automation, a
worker), as a draft that is published, not as a direct write. A person should not need the
command line for it.

- **Draft.** The form builds the file and shows it, with the diff against the factory as it is
  and the result of validating the factory with the change. A draft lives in the app and
  touches no checkout.
- **Publish.** Behind the PIN. The runtime makes a branch from the factory repository's target
  branch in a worktree of its own (never the person's working copy), commits the file, pushes
  the branch and opens a pull request, the same way it delivers a run. Without a remote it
  leaves the branch and says so. The runtime never merges.
- **After the merge.** The factory changed, so runs that started before it are held until a
  person moves them on, as today. The page already draws this (*RunHeld*).
- **Limits.** Only files of the kinds the factory format defines, at the paths it defines.
  What measures a change cannot be changed in the same pull request as the thing measured,
  the rule the self-improvement design already has.

This is slice 17a; it needs the PIN (slice 15) and the runtime's delivery code.

### 11.11 One set of words

Decided by the owner: align the words now, because two vocabularies confuse and the cost only
grows. What is cheap to change now and what never is:

| Where the word is | Change? | Why |
| --- | --- | --- |
| The page, the documents, messages the CLI prints | yes | Read by people; no script depends on them |
| CLI commands and flags (`ofs tasks`, `--task`) | yes, with the old name kept as an alias for some releases | `ofs run` and `ofs start` already fit. Scripts keep working through the alias |
| MCP tool names (`start_task`, `list_tasks`) | yes, with the old names kept as aliases | Agent prompts and the plugin's evals name them |
| Field names in `--json` output and the API (`taskId`) | no | Every script and the page parse them; a rename breaks silently |
| Event kinds in the log (`task.created`) and ids (`t-…`) | no | They are stored in every existing log. A rename means reading both forms for ever |

So a person reads "run" everywhere, and "task" remains the name of the record underneath,
said once in the documents. The page shows an event's kind as stored where it shows raw
events. This is one task of its own, before the switch (slice 13b), since the page's words and
the CLI's should change in the same release.

### 11.12 Limits on what starts by itself

Asked for by the owner: where work can start without a person (a scheduled improvement
session; a run started by an automation), the person can turn that off, and when it is on can
bound it. One control, the same wherever it appears:

| Setting | Meaning | Default |
| --- | --- | --- |
| Automatic starting | On or off. Off: nothing starts by itself; what would have started is listed, and a person may start it | off for improvement until the person turns it on |
| At most at once | How many automatically started runs may be in progress together | 2 |
| At most per period | How many may start in a period: a day, or a number of hours | 2 a day |

- What a limit stops is not lost. It waits and starts when there is room; the page says what is
  waiting and which limit holds it.
- Runs a person starts are not counted and not limited by these settings. The machine's limit
  on parallel runs applies to everything, as today.
- The settings are per factory and per source (improvement; each automation), kept on the
  machine. The self-improvement design already has "up to 2 runs a day"; this adds the limit at
  once and the choice of period, and gives automations the same control.
- Read as applying to every kind of automatic start; if the owner meant improvement only, the
  automation rows drop out and nothing else changes.

The page shows the settings read-only from slice 12 and changes them behind the PIN (slice 24).

## 12. Proposed changes to the roadmap

Not made here. For the owner and the foreman:

1. **0.3 slice 7** ("the control room on the rebuilt page") becomes this plan's slices 0 to 14,
   and can start now: nothing in it waits for 0.2.6 to 0.2.13.
2. **0.3-b** (answering on the page behind a PIN) is built in the new server (slice 15) and
   therefore comes after slice 14, not before the rebuild. Its note "depends on the rebuilt
   page" already says so; the plan makes it concrete. If 0.3-b must ship before slice 14, it
   ships in `--next` only.
3. **0.2.7, 0.3-a, 0.2.10 to 0.2.13** each gain a page slice from 9.2 (22, 19, 20, 21), written
   against the new page only. Until slice 14 a new runtime feature needs no screen in the old
   page beyond what the generic event row gives it.
4. **SI-8** ("the page acts") follows slice 15.
5. **New items to consider:** the plugin host and its store (9.4, P1 to P5), which can start
   after 0.2.5 beside the page; the contribution contract (slice C) before the first component;
   widening the MCP server for a coordinating session (11.7); recording pull request outcomes
   (11.6), now as a plugin; a design for the foreman
   (11.7); schedules and git hooks as triggers (the design's Automations beyond 0.2.7's polls).
6. **U2 to U7** of the control-room section are taken up by slices 5 to 9 and should be checked
   against them one by one; U1 (remote access) is
   untouched by this plan and stays open. The loopback-only rule is kept.

## 13. Questions for the owner

Each with a recommendation. The first three are the ones that hold up the start.

1. **What is "standalone"?** *Decided: as recommended.* Recommended: a package and server in this repository, started by
   `ofs ui`, reading the runtime's stores through `ReadHome`, with no database of its own until a
   feature needs state the runtime does not own (the PIN session is the first candidate, and
   0.3-b decides where it lives). Not a second repository: the handlers and the fixture change
   with the runtime every week.
2. **What is in the first release of the new page?** *Decided: as recommended.* Recommended: slices 0 to 14 (parity, in the
   new design, read-only with commands to copy), then 15 and 16 (the PIN, answering and acting
   on a run). Boards that need an unbuilt feature are not stubbed: a page that is not real is not
   in the sidebar.
3. **May agents' text be rendered as Markdown?** *Decided: yes, and links are followed.* The
   rule is in 11.2.
4. **The foreman.** *Decided: not in the page; an MCP session takes the role (11.7).* As first
   put: is it the product's direction (then it needs its design soon, since "New
   run" and the dashboard lean on it), or an idea in the canvas? Recommended: a design document
   of its own; nothing in slices 0 to 26 assumes it.
5. **Paths of this machine on the page** (G5). *Decided: as recommended.* Recommended: allow paths under the state home and
   the factory's own folders, shown with `~`; never others.
6. **Actions the runtime does not have** (*decided: as recommended; a gate shows the answers its
   factory declares and nothing else*): send a gate back to
   *any* earlier stage; send a failed run back; keep the old definition for a held run. The
   reason to leave them out is not difficulty. Today the blueprint decides where a run can go:
   a gate offers the answers its factory declares, and each answer has a transition. The
   design's "Send back to…" lets a person pick any earlier stage, which goes around the
   blueprint. That needs rules the runtime does not have: which gates open again, whether visit
   limits count, what the autonomy record makes of it. Recommended: a gate shows the answers
   its factory declares and nothing else; a factory that wants "send back to spec" declares it
   as an answer. The design's forms work that way unchanged.
7. **May the page write files into the factory's repository** (new scorer, new automation, new
   worker)? *Decided: yes, as a draft that is published as a pull request* (section 11.10). The
   first recommendation was no.
8. **The words.** *Decided: align now* (section 11.11). The first recommendation was to change
   the page only.
9. **Narrow windows.** *Decided: as recommended.* The design is drawn wide (a 272px sidebar and a 439px inspector).
   Recommended: the sidebar collapses under 1,100px and the inspector becomes a sheet over the
   content; no phone layout.
10. **May the page start and stop the runner?** *Decided: yes* (11.4). The first recommendation
    was not yet.
11. **The order of 0.3-b.** *Decided: as recommended.* The rebuild does not wait for 0.3-b; it starts now. It is 0.3-b
    (answering behind the PIN) that moves: it is built in the new server, so it comes after the
    switch (slice 15) and not as the next 0.2.x item. Recommended: accept that order; the old
    page stays read-only to its end. If answering on the page is wanted sooner, slice 15 can
    follow slice 5 and ship in `--next` only, before parity.
12. **Fonts:** *Decided: ship them.* Ship Inter and JetBrains Mono in the package (about 400 KB), or keep system fonts?
    Recommended: ship them; the design's density depends on Inter's metrics.
13. **The dark palette:** *Decided: derived.* Derived here and reviewed by use (recommended), or drawn in the design
    first?
14. **Themes.** *Decided: theming stays, for colours only*, with `ofs ui --theme`. Still open:
    which colour themes ship beside the default (recommended: one, chosen in slice 13a), and
    whether the test plan of section 7 (contrast for all, the full browser suite once, the
    workbench for every theme and mode, a sampled sweep of real screens off the gate) is
    accepted.

## 14. Plugins

A design for runtime plugins has been proposed (not yet in this repository): a host inside the
runtime runs a trusted local plugin as a child process, stores what it observes after a task has
ended ("execution ends, evidence can keep arriving") in a store of its own, and lets the plugin
describe views that the control room draws with its own components. A plugin supplies data and
descriptions; never HTML, script, CSS or a request from the page.

The rebuild is the moment to take this in: the plugin design's view milestone names the kit and
the server that this plan replaces. Decided by the owner: the new page has slots from the start.

### 14.1 What changes in this plan

| Subject | Change |
| --- | --- |
| Primitives (slice 1) | The plugin design's view vocabulary (text, status, statistic, table, timeline, link, standard charts) is built once, as ordinary components with a zod schema for their properties. Core screens use them wherever they fit; plugin views are drawn through the same ones. The vocabulary is proved by the core before any plugin exists |
| Slots (slices 2, 5 to 7, 10, 12, 13) | Each of these slices adds its named slots as it builds its screen: navigation; run summary, run detail, run timeline; metrics cards, charts and tabs; improvement signals; factory settings. A slot with nothing in it draws nothing: no empty heading, no empty navigation item |
| Order within a slot | A slot holds an ordered list. The default order is fixed (core first, then plugins by id). A person may reorder and hide the entries of a slot; the choice is kept per machine. Entries do not move between slots of a different shape. This gives layout choice without a free-form dashboard |
| Metrics (slice 10) | Driven by a registry: each measure declares an id, a unit, an aggregation, its splits and the tasks behind its value. Core measures register the same way a plugin's do. `NumbersResponse.definitions` and `MeasureView.tasks` are most of this already |
| Timeline (slices 5, 6) | Merges two sources: events of the execution log, and observations from the extension store, marked as external and placed by their own time |
| Server | Reads the extension store read-only, like every other store. The live feed also announces a new projection generation, so a page refreshes when the execution log is quiet |
| Component states (slice 1) | "Stale" (the last good snapshot, with its time) and "plugin unavailable" join loading, empty and error |
| Fixture home | Gains an extension store filled from the plugin design's golden fixture |
| Workbench | Draws every contribution component in every state, so themes and plugins are checked together |

### 14.2 What already agrees

- The content security policy, kept unchanged, is what makes "no HTML, script or CSS from a
  plugin" enforceable rather than promised.
- Themes set colours only and plugin views are descriptions, so a plugin cannot break a theme and
  a theme cannot break a plugin.
- Text from a plugin is evidence from outside: it is drawn as plain text, never as Markdown.
  Links follow the rule of 11.2 (`http:` and `https:` only).

### 14.3 The Productivity tab as the reference plugin

Decided by the owner: the Productivity tab of Metrics (pull requests opened, shipped and
abandoned; throughput per day; cycle time; revert rate; merged without a person's edits) is
built as a plugin that ships with the runtime's source, as the worked example for plugin authors
and the first real demand on the contract. It replaces the forge reader that 11.6 left open.

What it asks of the contract, each a thing other plugins will want:

| Need | Asks for |
| --- | --- |
| A tab on a core page | A slot for tabs on Metrics, not only cards and charts |
| Stacked bars per day, a table with a sparkline per row, a rolling rate | These three in the standard charts |
| "↑ 12% vs previous 90 days" | The host computes a previous-period value for any measure that declares it can be compared; a plugin does not |
| Every number opens the runs behind it | Already in the design: values are per task |
| Reading the forge on a schedule | The sync job, with a credential held on the machine and read access only |
| Outcomes after delivery | Merged, closed unmerged, reverted, first review, commits by a person on the branch: each an observation attributed to a delivery |

Three cautions:

- A stock install with no plugin enabled must still be whole. Metrics then opens on
  Reliability; Productivity appears when its plugin is enabled.
- The synthetic fixture plugin of the plugin design stays: tests and continuous integration
  must not need a forge or a network. The Productivity plugin is tested on recorded fixtures.
- "Abandoned", "reverted" and "without a person's edits" each need a written rule, as the
  plugin design gives for its own example. They are the plugin's rules, not the host's.

### 14.4 What stays outside

Core screens are not rebuilt as plugin contributions. The blueprint diagram, the gate forms and
the stage drill-in need more than the view vocabulary holds; putting them through it would
either swell the contract or flatten the design. They are hand-built and share the primitives.

### 14.5 To reconcile with the plugin design

- It says the control room stays read-only; this plan adds actions behind the PIN. Proposed
  reading: plugin views are read-only, and no contribution can describe an action.
- It says an improvement session is only ever started by a person; the self-improvement design
  (draft PR 9) has a schedule. **Decided by the owner: both.** A person may start a session and
  so may the schedule. What a scheduled session may read from a plugin depends on whether the
  person has marked that plugin as trusted on this machine:
  - **Not trusted (the default):** its signals count toward the schedule's thresholds, and a
    scheduled session receives their structured fields only (kind, reason code, counts), never
    free text. Free text reaches a model only in a session a person starts, after opting in.
  - **Trusted:** its signals, with their approved excerpts, may feed a scheduled session. This
    is personal software run locally, set up by its user to talk to one known system.
  - Trust is a setting of the machine, made by the person. A plugin cannot claim it, and a
    factory checkout cannot grant it. Trusted text is still evidence and never an instruction:
    nothing in it can authorize a tool or choose the files to change. Nothing merges without
    the person's answer and the ship gate, whoever started the session.
  The plugin design and the self-improvement design should both be amended to say this.
- It names the old page's views and kit; its slot names should be those of 14.1.

### 14.6 Order

The plugin host, its store and the sync of outcomes are runtime work and run beside slices 0 to
14 without touching them. The page side is slice 25 (the renderer and a fixture plugin), right
after the switch, then 25a (Productivity). The slots themselves cost little and are in from
slice 2.

What must be done early, so that slices 25 and 25a add plugins without rework:

| When | What | Why it cannot wait |
| --- | --- | --- |
| Before slice 1 | **The contribution contract, version 0:** the names of the slots, and the schema of each view component a plugin may describe. One short document agreed between this plan and the plugin design | Slice 1 builds the components to it; every later slice names its slots from it |
| Slice 1 | The view components take data that can be written as JSON, checked by a zod schema; no function or element passed in | A component that needs code from its caller cannot be described by a plugin |
| Slice 2 | Navigation is drawn from a list, not written out; the live feed marks queries stale by a general key, not only by task | A plugin adds an item and a second source of change |
| Slices 5, 6 | The timeline takes rows from more than one source and orders them by time | Otherwise external rows need the timeline rewritten |
| Slice 10 | Metrics is drawn from a registry of measures and from tabs held in a list | Otherwise the Productivity tab has nowhere to go but core code |
| Server, slice 0 | Reads go through one place that knows the stores of a factory | The extension store becomes one more store, not a second path |

### 14.7 What the page shows about plugins

Agreed with the owner. Read-only from the first plugin release:

- **A Plugins page for the machine:** each installed plugin with its name, id, version,
  whether it is a released package or a linked development build (with its path), the
  factories it is enabled on, the permissions granted in plain words, and whether it fits this
  runtime.
- **Health per factory**, in Factory settings: last success, last attempt, how far behind,
  next retry; whether anything is syncing at all; why it is paused; coverage (linked,
  unlinked, ambiguous).
- **What a plugin adds:** the slots it fills, each a link to where it shows.
- **A source mark** on every panel, card, chart, tab and timeline row that a plugin supplies.
- **What only a person can settle:** observations that match several runs, as a list.
- **A problem on the dashboard** when a plugin is paused or far behind.
- **Commands to copy** for every lifecycle step.

Later, behind the PIN: enable and disable per factory; sync now (one sync, then it stops);
start and stop syncing (decided): syncing is a process of its own, as the plugin design has
it, so a plugin fault cannot touch a run and syncing can go on with no runner. A setting in the
machine config, "sync plugins while the runner runs", on by default, has the runner start and
stop that process with itself. The page shows one line of state (syncing with the runner,
syncing on its own, not syncing) and changes the setting;
mark a plugin as trusted for scheduled improvement (14.5), update
with approval of new permissions, settle an ambiguous observation, uninstall and purge.

Not in the page: installing a plugin (it brings code onto the machine; that stays in a
terminal), credential values, and editing a mapping.
