# Metrics

A page of the control room ([`ui.md`](../ui.md#the-page)), in
[`app/src/pages/metrics/`](../../app/src/pages/metrics).

**Metrics** of a factory (`/<factory>/metrics`) has three tabs, each laid out as the design's board
of it: **Reliability**, how the factory's tasks ended and what they needed, which reads
`GET /api/numbers` once; and **Spend** and **Efficiency**, what the agents' turns cost, which read
`GET /api/spend` once ([below](#spend-and-efficiency)). The page opens on Reliability. After them
stands a tab for each group of measures of a plugin that is enabled for the factory
([below](#the-tab-of-a-plugin)).

- **The head** is one line: the title, the tabs, and a button that says what the page is. In a narrow
  window it wraps.
- **The tabs** are Spend, Efficiency, Productivity, Scorers, Autonomy and Reliability, in the board's
  order: buttons with an edge, the open one filled. Productivity, which the design gives to a plugin
  and marks as one, Scorers and Autonomy are drawn switched off, with the tooltip "Not built yet"; Scorers only while
  [experimental features](../ui.md#experimental-features) are on. The
  tabs of plugins come after them, each marked as a plugin's.
- **The filters**, in one row: Repo, Automation and Worker, and at the end of the row the range
  (Today, Last 7 days, Last 30 days, Last 90 days where the page opens, All time). **Automation**
  narrows every number of every tab to the tasks that automation started, and **Worker** to those whose
  last stage turn ran on that worker; with both, to the tasks that are both. Each offers All and the names of
  the whole factory, whatever is chosen: All alone where there is none. It is off only with an older
  server, which sends no names. Repo is drawn switched off.
  The range, the automation, the worker, the split and the tab are kept in the address
  (`?range=30d&automation=dependencies&worker=reviewer&split=model`), so a reload, a link and Back
  keep them. Where no task that matches the filters has ever finished, Reliability says so and offers
  **Show every task**.
- **Compare**, before the range on this tab alone, puts the period before beside the numbers
  (`?compare=previous`); its menu turns it off. All time has no period before it, so there it is off.
- **Done autonomously**, with "268 of 420 tasks that ended", is the first of four numbers. **Needed
  you** is how often a person had to step in because the factory was stuck, with its mean for each
  task that ended, or what each was when there were three or fewer. **You steered** stands
  beside it on a grey ground, marked "Not counted": how often a person redirected work that was not stuck. It lowers nothing and is never compared. **Mean
  work between interrupts** is how many tasks ended for each one that failed or needed a person.
  Compared, each of the other three says how far it is from the period before, green for the better
  and red for the worse, with an arrow and the words "up" and "down" for who does not see the
  colour. The icon after a label says what the number is, in a sentence or two.
- **Fewer than 30 tasks** and a line over the numbers says that one task moves the share by so many
  points, with a link to a wider range. The share, the mean and the chart are then grey, and no
  count is divided by the tasks.
- **Done autonomously and times it needed you, by day**: the line is the share over the seven days that end
  with each day (`cleanWeek`), and the bars how often a person was needed (`hands`). A day on which
  no task ended is a gap in the line and says "No tasks". Pointing at a day, or the arrow keys, says
  its numbers; a table that is not drawn holds them all. Where the days are too narrow for their
  names, only those that have room are written. Compared, a dashed line is the period before.
- **What it needed you for** and **How you steered**: a bar and a count for each kind. An answer at a
  limit, a retry, a merge by hand and work taken over (`take`, `push`, `worktree`) are always there;
  a resolved task, a check run again and changed settings only when they happened. When nobody was
  needed the card says so, and that a failed task was left. Every underlined count is a link to the
  factory's Tasks page narrowed to exactly those tasks (`/<factory>/tasks?ids=…`), here and below.
- **Returned by QA** is drawn with no number and its link switched off: nothing records it yet.
- **Finished tasks**: one bar of the completed, failed and cancelled, and each count with its
  share. **Time to completion**: the median and the 90th percentile of the completed tasks, and
  **Show the slowest**, a link to the Tasks page with those tasks as a list, the slowest first.
- **Rework by stage**: a bar for each stage
  that was visited more than once.
- **Failed checks by name**: a bar for each check, counted once for each task, and **Tasks by stage**, a
  link to the Tasks page with the tasks that failed a check, those of one stage together.
- **Reviews at high risk**: how many ran on the escalation and how many had none to run on. **What made
  tasks high risk**: a bar for each of the factory's rules, most tasks first, with what it matched, and
  one for the tasks that no rule made high. They are the numbers of
  [`ofs reviews`](../cli.md#ofs-reviews---factory-f---since-time---json): they count reviews by their
  verdict, so also those of a task that has not finished.
- **Permission denials**: each kind of refused request with its count and its tasks, and behind a row
  that opens the reasons of the refusals, each with how many it refused, and up to three of the
  requests as they were asked, a shell command in the colours of its words. No row is open at
  first.
- **Tasks by adapter**: a table of the tasks by adapter, worker or model, or of all in one row
  (None), chosen from the keys beside the heading, with a small bar of how each group's tasks ended. An
  adapter has its [mark](workers.md#marks) before its name; "not recorded" has none. A worker is
  [named by words](workers.md#icons-and-names) ("Lifecycle worker"), in every tab and in the filter.

A range in which nothing finished shows no number, those of high risk neither: it says so, how many tasks have finished in the
factory in all, and offers the next wider range that has one as a button. A factory in which nothing
has finished shows the command that starts a task, and one whose state cannot be read says why.

What `GET /api/numbers` gained for the page, each optional in the answer so that the page reads an
older server:

| Field | What it is |
| --- | --- |
| `range=90d` | The last 90 days |
| `previous` (`from`, `to`, `tasks`, `total`, `denials`) | The same report over the period before: as many whole calendar days as the range, ending where the range starts. Absent for all time |
| `worker=<name>` in the request, `worker` in the answer | Only the tasks whose last stage turn ran on that worker, in the range and in the period before |
| `automation=<name>` in the request, `automation` in the answer | The same for the tasks that automation started. With `worker` as well, the tasks that are both |
| `automations` | The names of the automations that started a task of the factory, as `workers` |
| `workers` | The names of the workers the factory's tasks ran on, whatever the range and before `worker` narrows them: what the filter offers. Without it the filter is off |
| `hands`, `changesOfMind`, `notes` (of `total`, of each group and of `previous.total`) | How often the factory needed a person, how often a person steered, and the notes: each a count with its tasks, and its mean for each task that ended |
| `workBetweenInterrupts` (`mean`, `failed`, `assisted`; in the same places) | The tasks that ended for each interrupt, and the two kinds of interrupt it divides by. `mean` is null when there was none |
| `handKinds`, `mindKinds` (in the same places) | The same acts by kind, most first, each a count with its tasks: `limit`, `retried`, `reopened`, `resolved`, `take`, `push`, `merge`, `rerun`, `config`, `worktree`; and `rework`, `cancelled`, `message` |
| `highRisk` | The reviews at high risk with a verdict in the range, as `ofs reviews --json` has them, narrowed by `worker` and `automation`. Only for one factory, and not for the period before |
| `previous.days` | The points of the period before, as `days` |
| `days` | One point for each UTC day the range touches: `day`, `tasks`, `completed`, `failed`, `cancelled`, `withHand`, `hands`, `changesOfMind`, `clean`, `cleanWeek` and `workBetweenInterrupts`; `clean` and the last are null on a day no task ended. `cleanWeek` is the share over that day and the six before it, those before the range included, and null when no task ended in them. Of the whole range, whatever the split, and narrowed by `worker` and `automation` |

The notes are not drawn. What each number means is in the answer's `definitions` and in
[`ui.md`](../ui.md). **Done autonomously** (`clean`) is the share of the tasks that ended that
completed without needing a person; a task that checks the merged change of another one
(`ofs qa check`) is not among them. Work sent back at a gate is a person steering and does not lower it
(`766`).

The measures, cards and tabs come from a registry in the page ([`measures.ts`](../../app/src/pages/metrics/measures.ts)):
a measure has an id, a label, a unit, where its value is read and which direction is better; a card
has a kind and a width; a tab is its rows of cards, and Reliability has its first section before them (`autonomy.tsx`). A tab without cards is drawn as
not built; Spend and Efficiency have bodies of their own (`spend.tsx`, `efficiency.tsx`).

Drawn and not built yet, or not as the board has them:

| What | Why |
| --- | --- |
| **Scorers** and **Autonomy** tabs | Each is drawn switched off: they need series and records the reads do not have |
| **Productivity** tab | It comes from a plugin, such as the example [pull request outcomes](../plugins.md#a-third-example-pull-request-outcomes). While no enabled plugin has a group of that name it is drawn switched off, with the mark of a plugin; one that has takes its place. The example has no "merged without human edits" |
| **Arrange** | Not there: the owner dropped it |
| **Repo** filter | A task's record has no repository apart from its factory's. Drawn switched off, saying "All" |
| "Show the 19 slowest" | "Show the slowest": the list has every completed task of the range, the slowest first. With more tasks than an address holds there is no link (below) |
| The stage after a failed check's name ("npm test · implement"), and "7 tasks at security-check" | A failed check is counted by its name only. The row has the name; the link says "Tasks by stage", and the stage is the one each task stands at or stood at last, not the one whose check failed |
| The card "Tasks that finished" | It is named "Finished tasks": the owner's departure from the board's words |
| "Counted once per task, whether or not a retry passed", under Failed checks by name | It says "Counted once per task": the owner's departure from the board's words |
| The first kind of Permission denials, open | Every row is shut at first: the owner's departure from the board |
| Tasks by adapter without marks | An adapter has its mark, as on the Workers page: the owner's addition |
| "Every number opens the tasks behind it" | Only a count does, so the line under the cards says "An underlined count opens the tasks behind it" |
| Where the Tasks page came from ("7 tasks behind: failed checks", "Back to Reliability") | A count leads to the Tasks page narrowed by `?ids=`; that page does not yet say which number it came from or lead back |
| The words under the split's card | The board says the adapter of the implement stage; the runtime counts a task by its last stage turn, and the card says that |
| The tasks behind a time, a share or a rate | Only a count is a link; a median has no list of tasks |
| A link from a number with a great many tasks, and "Show the slowest" and "Tasks by stage" of as many | An address longer than 6,000 characters is not written, since a reload of it would be refused; the count then stands without a link, and the two links under the cards are left out |
| Failed tasks resolved by hand, rejected outputs, the cost of the completed tasks, what each table's number means, the days a range covers | The runtime has them and the board has no place for them, so they are off this page; `GET /api/numbers` answers them |
| Markers on the chart for a change to the factory's files or the runtime, the card of the weeks around one, and "See the change" | Nothing serves the days on which either changed. The legend has the marker, switched off, and the line under the chart's title says what the line is |
| **Returned by QA**: its number, its tasks with their findings, and "All in QA cycles" | Nothing records a task that QA sent back, and there is no page of QA cycles. The card is drawn with a dash and the link switched off |
| "This week" and "Last 14 days" as ranges | The numbers read has neither; the range has the page's own five |
| "None" and "It never needed you in this range" under Mean work between interrupts when nobody was needed and tasks failed | A failed task is an interrupt too, so there is a number then; the words are there only when no task failed either |
| The link to a wider range without a line under it | It has one: in a sentence, colour alone does not tell a link from the words |
| The numbers of every factory together | The design's Metrics is of one factory; `GET /api/numbers` without a factory answers for all |

At 1440 pixels wide the content is 1103 wide and starts 34 from the sidebar; the cards are 16 apart,
the four numbers 264 wide each, and a card has 24 inside.

## The tab of a plugin

A tab for one group of a plugin's [measures](../plugins.md#measures)
([`plugin-tab.tsx`](../../app/src/pages/metrics/plugin-tab.tsx)). Which groups there are is in the list
of what plugins add (`GET /api/contributions?factory=<id>`), which the frame of every page asks for;
without one the page asks for nothing more. The tab is named by the group, or by the group and the
plugin where another tab has that name, and its address is `?tab=<plugin>/<group>`.

It reads `GET /api/plugin-measures?factory=<id>&plugin=<id>&group=<name>`, with the page's `range`,
`split`, `automation` and `worker` ([`plugin-measures.ts`](../../src/ui/server/api/plugin-measures.ts)). The numbers
are made in [`src/numbers/plugin-measures.ts`](../../src/numbers/plugin-measures.ts) of the values the
host stored: no request starts or waits for a plugin.

- **A number for each measure**, with its change against the period before, how many tasks are in it and
  how many "had no value". The change is green or red only when the plugin said which way is
  better. All time has no period before it.
- **The tasks behind a number** are listed on the tab when it is opened (`?measure=<id>`, and
  `&row=<name>` for a row of a split): each with its value, the time it is counted at, and why it has
  none where it has none. Under the list stands what the values come to.
- **Stacked bars**, one chart for each `stack` the measures name: a bar for each UTC day, or for each week
  from Monday when the range has more than 92 days.
- **Rates**: a line for each share, each day over the seven that end with it, those before the range
  included. A gap is a time without a value.
- **The table** has a row for each measure, with the period before and a small trend; or, split by
  worker, model or adapter, a row for each of them with every measure that has the split, and a line
  that names those that do not. The trend is by day up to 14 days, and by seven days, counted back from
  the last, in a longer range.
- **The last line** says which plugin the values are from and when it last answered. When its
  deliveries or jobs fail, or it is paused, the tab says "Stale" with that time, and the line gives
  `ofs plugin doctor`. When the numbers cannot be read the tab says so and the other tabs are whole.

The board's table of the Productivity tab has a row for each repository. A task's record has no
repository apart from its factory's, so a measure is not split by it.

## Spend and Efficiency

Both tabs read `GET /api/spend?factory=<id>&range=…&automation=…&worker=…` ([`spend.ts`](../../src/ui/server/api/spend.ts),
types in `spend-types.ts`), whose every number is summed in
[`src/numbers/spend-report.ts`](../../src/numbers/spend-report.ts) from what
[`spend.ts`](../../src/numbers/spend.ts) folds of each task: its `turn.completed` events (cost,
tokens, model, worker, kind, time taken), its `deliver.pull_request` and its merge. The answer carries
the whole definition of each number (`definitions`), for who reads the API. The icon after a label says the page's own
sentence of what the number is, and one more where it has a `≥` or a `≤` for a cost that some turns did not report.
The range, the automation, the worker and the tab are kept in the address (`?tab=efficiency&range=30d&worker=reviewer`).

**Cost is what was reported, and a lower bound where something was not.** As everywhere in the
runtime (decision 362), a cost an adapter reported (`usage.costUsd`) and one the runtime estimated
from tokens (`usage.estimatedCostUsd`) are never added. A number shows the reported sum; where any
turn behind it has no reported cost it is written `≥ $4.86`, and a chip under the first number says
what is left out: `plus ~$19.24 estimated over 68 turns · 34 turns reported no cost`. A number that
falls as the cost rises (pull requests for $1,000) is written `≤`. A sum with no reported cost is
"Not recorded" on a card and `~$0.20` or "not reported" in a row, never `$0`.

**A turn counts with its own share.** The first turn after a loaded session was once recorded with
the whole total of its session ([`harness.md`](../harness.md)). The report counts such a turn with
the total less what the session had cost before it, the rule the harness uses for turns today, and
the answer says so for a period that has any: `ownShares: { turns, lessUsd }`, how many turns were
read so and how much lower the reported spend is for it. The page does not show it. Only this
report and `scripts/correct-models.mjs`, which counts as it does, read the share; the other cost numbers of
the runtime add up the cost as it was recorded.

**Two rules place a number in the range.** Spend is counted by the time a *turn* returned, whatever
became of its task. A cost for each task or merge is counted by the time the *task* ended, over
every turn the task ever had. Weeks start on Monday where the server is, and the answer names each by that day (`2026-03-02`), which the page writes as it stands.

**A merge** is read where a factory records it: a stage's accepted output with `result: merged`
(`output.accepted`), as this repository's landing stage writes once the forge has merged the pull
request. The runtime asks no forge itself, so a factory without such a stage records no merge: the
numbers for each merged pull request then say "Not recorded" and "No merge recorded", and the cost
for each completed task still stands. `deliver.synced` with the outcome `merged` is the task's branch
taking its target in, and a delivered task is not a merged one; neither is counted.

**Spend** has three numbers (Reported spend with its change, Daily average over the days of the
range, Scorer spend: the turns of kind `judge`, apart, which is left out when experimental features are off and
no such turn is in the range with a cost or without a reported one), **Spend by week** as columns with the
running week lighter, and **Spend by model** as bars, a model by its [everyday name](task.md#the-name-of-a-model), with the id each turn's event has as the title, or as
a later correction of the turn does ([`scripts/correct-models.mjs`](../cli.md#correcting-the-model-of-past-turns)):
a name without a digit (`opus`) is an alias and its row says "version not recorded" under it, a model with only estimated cost is striped and marked `~`, one whose turns reported nothing has their
count in place of an amount (the board has one row for all such turns, which hid whose they were), and under the rows **Rework** says how often the tasks that finished were sent
back (counted as the task list counts it, not as the Reliability tab's visits by stage), and what the
stage turns of those tasks cost in every visit of a stage after its first.

**Efficiency** has Cost per merged PR, PRs merged per $1K and Agent hours / merged PR (the time the
turns of the merged tasks say they took) in one row, and under them **Agent hours**
([below](#agent-hours)) and Cost per completed task; **Cost per merged PR** by week
as a line, a week without a merge being a gap; the same **by automation** (the automation whose
trigger started the task; "Manual tasks" for the others) and **by worker** (what each worker's turns
in the merged tasks reported, for each merge); and **Most expensive tasks**: the five finished tasks
that reported the most, each with its pull request by its mark
([Pull requests in a list](../ui.md#pull-requests-in-a-list)), its title with the ticket under it as a link to the task's page, the model that reported the most of its
cost, and the tokens its turns reported (`12.57m` from a million on, `128k` from a thousand on, as on the page of a task).

### Agent hours

How long the agents worked in the range: the sum of `durationMs` over the turns the spend counts,
which are all that returned in it, of tasks that finished and of tasks that did not, judge turns
included. Tool calls are part of a turn; waiting at a gate is not. Under it stands "over 3 days · 66
tasks completed": the calendar days on which a turn returned, and the tasks that ended as completed in
the range. It is written as `38m` under an hour and `119.1h` above. It is the agents' time: the page
does not say, or estimate, how long a person would have taken.

A turn with no recorded duration is never taken as zero. Older logs have none, and neither has the turn of
a scorer (`ofs score`) today, whose time is therefore not in the total. The number is then written
`≥ 119.1h`, and a chip says `12 turns recorded no time`, and when it is pointed at that the real time may be higher; the icon after the label does not. When no turn has a time the card says "Not
recorded", and a range without a turn also says "No turn in this range", with the completed tasks when there are any.

The answer has it as `agentTime`:

| Field | What it is |
| --- | --- |
| `ms` | The sum, in milliseconds; null when no turn recorded a time |
| `toolMs` | How much of it was inside tool calls, never more than a turn took; null when no turn says. A turn that does not say adds none |
| `turns`, `notRecorded` | The turns that returned in the range, and how many of them recorded no time |
| `days` | The calendar days, where the server is, on which a turn returned |
| `byStage` | The first four fields again for each `stage`, most time first; `stage` is null for turns whose event names none. Not drawn yet |

The tasks completed are `completed.tasks`, as for the cost of each. The period before (`previous`) has no
`agentTime`, so the number has no change under it.

Drawn and not built yet in the two tabs, or not as the boards have them:

| What | Why, and what record it would need |
| --- | --- |
| The bar "Tokens / tools / compute" of a task and its legend | Not there: the owner dropped it, since nothing records how a cost is split. The column says the tokens that are recorded |
| A pull request's title | In the card of its mark, and only while this server keeps a reading of it. `deliver.pull_request` records the number and the address, not the title |
| "Most expensive PRs" | Named "Most expensive tasks": it lists finished tasks, merged or not, since most factories record no merge |
| "excludes 6 cut turns" on the chip | A turn has no record of having been cut at a limit. The chip says what the log does hold: the estimated cost and the turns with none |
| "Estimated spend", "Weekly, estimated", "Lower bound, estimated locally" | The sums are reported cost, so the words say "Reported spend", "Reported cost" and "A lower bound: reported cost only" |
| A fourth number, Cost per completed task | Not on the board. It was asked for, and it is the one number a factory without a landing stage has |
| A fifth number, Agent hours, and a second row of numbers | Not on the board: the owner asked for the total. The board's three numbers keep one row, and the two that are not on it stand under them, where the line under each is not cut |
| "Review rounds" under Spend by model | Named "Rework": how often the finished tasks were sent back, and the cost of their later visits |
| "Observers grading 84 sampled tasks" | "Judges scoring N tasks": the tasks whose log holds a judge's turn in the range |
| The lighter column of the running week | The series colour at half strength, where the board has a lighter violet of its own |
| **Repo** filter, **Arrange** | As on the Reliability tab: the first drawn switched off, the second not there |
| The numbers' typeface weight, and 2 pixels under each card's heading | The cards are the kit's, as the Reliability tab has them |

At 1440 pixels wide Spend has three numbers 357 wide and its two cards 624 and 464 wide (520 and 360
and an even share of the rest, as the board divides them); Efficiency has three numbers 357 wide and
two under them 544 wide, its plot 200 high, rows of bars 32 high and 4 apart, and table rows 49 apart.
