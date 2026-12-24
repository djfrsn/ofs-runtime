# Metrics

A page of the new control room ([`ui.md`](../ui.md#the-new-control-room---next)), in
[`app/src/pages/metrics/`](../../app/src/pages/metrics).

**Metrics** of a factory (`/<factory>/metrics`) has three tabs, each laid out as the design's board
of it: **Reliability**, how the factory's tasks ended and what they needed, which reads
`GET /api/numbers` once; and **Spend** and **Efficiency**, what the agents' turns cost, which read
`GET /api/spend` once ([below](#spend-and-efficiency)). The page opens on Reliability.

- **Beside the title** are a button that says what the page is, and **Arrange**, which is not built.
- **The tabs** are Spend, Efficiency, Scorers, Autonomy and Reliability, in the board's order. Scorers
  and Autonomy are drawn switched off, with the tooltip "Not built yet". They are
  tabs under the title, where the board has chips beside it.
- **The filters**, in one row: Repo, Automation and Worker, and at the end of the row the range
  (Today, Last 7 days, Last 30 days, Last 90 days where the page opens, All time). Worker narrows
  every number to the tasks whose last stage turn ran on that worker; Repo and Automation are drawn
  switched off. The range, the worker, the split and the tab are kept in the address
  (`?range=30d&worker=reviewer&split=model`), so a reload, a link and Back keep them.
- **Four numbers**, each on a card: Tasks finished (with how many failed and were cancelled), Median
  time to completion (with the 90th percentile), Done autonomously (with "29 of 48 tasks
  that ended") and Interventions per task. Under each value is its change against the period before,
  with an arrow: a count by its percentage ("↑ 17% vs previous 90 days"), a time by the time
  between, a share by its points, a rate by the difference. Green is a change for the better and
  red one for the worse, and the arrow and the words "up" and "down" say the direction without the
  colour. A count that had none before is "new", with no percentage; a value that did not move, or
  one that was not recorded in either period, has a dash; all time has no period before it and no
  such line. The icon after the label says what the number means and what it was in the period
  before. Tasks finished is a link to the factory's Tasks page narrowed to exactly those tasks
  (`/<factory>/tasks?ids=…`), as is every underlined count below.
- **Finished tasks**: one bar of the completed, failed and cancelled, and each count with its
  share. **Time to completion**: the median and the 90th percentile of the completed tasks.
- **Human interventions**: gate answers by a person and by a script, kickbacks, retries and cancels,
  each with its count and its mean for each finished task. **Rework by stage**: a bar for each stage
  that was visited more than once.
- **Failed checks by name**: a bar for each check, counted once for each task.
  **Permission denials**: each kind of refused request with its count and its tasks, and behind a row
  that opens up to three of the requests as they were asked; the first row is open.
- **Tasks by adapter**: a table of the tasks by adapter, worker or model, or of all in one row
  (None), chosen from the keys beside the heading, with a small bar of how each group's tasks ended.

A range in which nothing finished shows no number: it says so, how many tasks have finished in the
factory in all, and offers the next wider range that has one as a button. A factory in which nothing
has finished shows the command that starts a task, and one whose state cannot be read says why.

What `GET /api/numbers` gained for the page, each optional in the answer so that the page reads an
older server:

| Field | What it is |
| --- | --- |
| `range=90d` | The last 90 days |
| `previous` (`from`, `to`, `tasks`, `total`, `denials`) | The same report over the period before: as many whole calendar days as the range, ending where the range starts. Absent for all time |
| `worker=<name>` in the request, `worker` in the answer | Only the tasks whose last stage turn ran on that worker, in the range and in the period before |
| `workers` | The names of the workers the factory's tasks ran on, whatever the range and before `worker` narrows them: what the filter offers. Without it the filter is off |
| `hands`, `changesOfMind`, `notes` (of `total`, of each group and of `previous.total`) | The times it needed you, the acts that may be a change of mind, and the notes: each a count with its tasks, and its mean for each task that ended |
| `workBetweenInterrupts` (`mean`, `failed`, `assisted`; in the same places) | The tasks that ended for each interrupt, and the two kinds of interrupt it divides by. `mean` is null when there was none |
| `days` | One point for each UTC day the range touches: `day`, `tasks`, `completed`, `failed`, `cancelled`, `withHand`, `changesOfMind`, `clean` and `workBetweenInterrupts`; the last two are null on a day no task ended. Of the whole range, whatever the split, and narrowed by `worker` |

The page does not draw the last three rows yet. What each number means is in the answer's
`definitions` and in [`ui.md`](../ui.md). **Done autonomously** (`clean`) is the share of the tasks
that ended that completed without a person stepping in. Work sent back at a gate is a change of mind and does not
lower it (`D-hands-1`).

Two of the numbers are put together in the page from what the server sends: Tasks finished is the
server's count of tasks in the range, and Interventions per task is the sum of its four means (gate
answers, kickbacks, retries, cancels). The percentages and differences of the change are computed in
the page too, from the value and the value before.

The measures, cards and tabs come from a registry in the page ([`measures.ts`](../../app/src/pages/metrics/measures.ts)):
a measure has an id, a label, a unit, where its value is read and which direction is better; a card
has a kind and a width; a tab is its numbers and its rows of cards. A tab without cards is drawn as
not built; Spend and Efficiency have bodies of their own (`spend.tsx`, `efficiency.tsx`).

Drawn and not built yet, or not as the board has them:

| What | Why |
| --- | --- |
| **Scorers** and **Autonomy** tabs | Each is drawn switched off: they need series and records the reads do not have |
| **Productivity** tab | It comes from a plugin; with none enabled the board has no such tab, and it is not drawn |
| Tabs as chips beside the title | They are the kit's underline tabs under the title |
| **Arrange** | The cards cannot be moved or hidden. Drawn switched off |
| **Repo** and **Automation** filters | A task's record has no repository apart from its factory's, and there are no automations. Drawn switched off, saying "All" |
| "Show the 19 slowest" | The numbers read names no tasks by their time. Drawn as "Show the slowest", switched off |
| The stage after a failed check's name ("npm test · implement"), and "7 tasks at security-check" | A failed check is counted by its name only. The row has the name; the link is drawn as "Tasks by stage", switched off |
| The change line on the cards | The Reliability board has none; the board's other tabs have it, and it was asked for here. It is drawn as on those tabs |
| The card "Tasks that finished" | It is named "Finished tasks": the owner's departure from the board's words |
| The number "Done with no extra help" | It is named "Done autonomously": the owner's departure from the board's words |
| "Counted once per task, whether or not a retry passed", under Failed checks by name | It says "Counted once per task": the owner's departure from the board's words |
| "Every number opens the tasks behind it" | Only a count does, so the line under the cards says "An underlined count opens the tasks behind it" |
| Where the Tasks page came from ("7 tasks behind: failed checks", "Back to Reliability") | A count leads to the Tasks page narrowed by `?ids=`; that page does not yet say which number it came from or lead back |
| The words under the split's card | The board says the adapter of the implement stage; the runtime counts a task by its last stage turn, and the card says that |
| The tasks behind a time, a share or a rate | Only a count is a link; a median has no list of tasks |
| A link from a number with a great many tasks | An address longer than 6,000 characters is not written, since a reload of it would be refused; the count then stands without a link |
| Failed tasks resolved by hand, rejected outputs, the cost of the completed tasks, what each table's number means, the days a range covers, whether the page is live | The runtime has them and the board has no place for them, so they are off this page; `ofs ui` shows them under Numbers |
| Numbers by day | The numbers read has them (`days`); the Reliability board draws none |
| The numbers of every factory together | The design's Metrics is of one factory; `ofs ui` still has the scope of all |

At 1440 pixels wide the content is 1103 wide and starts 34 from the sidebar; the cards are 16 apart,
the four numbers 264 wide each, and a card has 24 inside.

## Spend and Efficiency

Both tabs read `GET /api/spend?factory=<id>&range=…&worker=…` ([`spend.ts`](../../src/ui/server/api/spend.ts),
types in `spend-types.ts`), whose every number is summed in
[`src/numbers/spend-report.ts`](../../src/numbers/spend-report.ts) from what
[`spend.ts`](../../src/numbers/spend.ts) folds of each task: its `turn.completed` events (cost,
tokens, model, worker, kind, time taken), its `deliver.pull_request` and its merge. The answer carries
the definition of each number, which the icon after a label shows; the page words none of its own.
The range, the worker and the tab are kept in the address (`?tab=efficiency&range=30d&worker=reviewer`).

**Cost is what was reported, and a lower bound where something was not.** As everywhere in the
runtime (decision 362), a cost an adapter reported (`usage.costUsd`) and one the runtime estimated
from tokens (`usage.estimatedCostUsd`) are never added. A number shows the reported sum; where any
turn behind it has no reported cost it is written `≥ $4.86`, and a chip under the first number says
what is left out: `plus ~$19.24 estimated over 68 turns · 34 turns reported no cost`. A number that
falls as the cost rises (pull requests for $1,000) is written `≤`. A sum with no reported cost is
"Not recorded" on a card and `~$0.20` or "not reported" in a row, never `$0`.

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
range, Scorer spend: the turns of kind `judge`, apart), **Spend by week** as columns with the
running week lighter, and **Spend by model** as bars, a model named as each turn's event names it:
a model with only estimated cost is striped and marked `~`, the turns that reported nothing are one
row with their count, and under the rows **Rework** is the cost of the stage turns of a visit above
one, in the tasks that finished (the visits counted as the Reliability tab counts them).

**Efficiency** has Cost per merged PR, PRs merged per $1K, Agent hours / merged PR (the time the
turns of the merged tasks say they took) and Cost per completed task; **Cost per merged PR** by week
as a line, a week without a merge being a gap; the same **by automation** (the automation whose
trigger started the task; "Manual tasks" for the others) and **by worker** (what each worker's turns
in the merged tasks reported, for each merge); and **Most expensive tasks**: the five finished tasks
that reported the most, each with its pull request (a link to the forge when its address is
`https`) and whether it merged, a link to the task's page, the model that reported the most of its
cost, and the tokens its turns reported.

Drawn and not built yet in the two tabs, or not as the boards have them:

| What | Why, and what record it would need |
| --- | --- |
| The bar "Tokens / tools / compute" of a task and its legend | Drawn switched off, "Not built yet", with the tokens that are recorded under it. A turn records one cost and its tokens; splitting a cost needs the cost of tool calls and of compute on `turn.completed` |
| A pull request's title | The row has its number, and whether it merged. `deliver.pull_request` records the number and the address, not the title |
| "Most expensive PRs" | Named "Most expensive tasks": it lists finished tasks, merged or not, since most factories record no merge |
| "excludes 6 cut turns" on the chip | A turn has no record of having been cut at a limit. The chip says what the log does hold: the estimated cost and the turns with none |
| "Estimated spend", "Weekly, estimated", "Lower bound, estimated locally" | The sums are reported cost, so the words say "Reported spend", "Reported cost" and "A lower bound: reported cost only" |
| A fourth number, Cost per completed task | Not on the board. It was asked for, and it is the one number a factory without a landing stage has |
| "Review rounds" under Spend by model | Named "Rework", after the runtime's count of visits above one, and it is their cost |
| "Observers grading 84 sampled tasks" | "Judges scoring N tasks": the tasks whose log holds a judge's turn in the range |
| The lighter column of the running week | The series colour at half strength, where the board has a lighter violet of its own |
| **Repo** and **Automation** filters, **Arrange** | As on the Reliability tab: drawn switched off |
| The numbers' typeface weight, and 2 pixels under each card's heading | The cards are the kit's, as the Reliability tab has them |

At 1440 pixels wide Spend has three numbers 357 wide and its two cards 624 and 464 wide (520 and 360
and an even share of the rest, as the board divides them); Efficiency has its plot 200 high, rows of
bars 32 high and 4 apart, and table rows 49 apart.
