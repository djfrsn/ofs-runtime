# Metrics

A page of the new control room ([`ui.md`](../ui.md#the-new-control-room---next)), in
[`app/src/pages/metrics/`](../../app/src/pages/metrics).

**Metrics** of a factory (`/<factory>/metrics`) has the tab **Reliability**, laid out as the design's
board of it: how the factory's tasks ended and what they needed. It reads `GET /api/numbers` once.

- **Beside the title** are a button that says what the page is, and **Arrange**, which is not built.
- **The tabs** are Spend, Efficiency, Scorers, Autonomy and Reliability, in the board's order. Only
  Reliability is built; the others are drawn switched off, with the tooltip "Not built yet". They are
  tabs under the title, where the board has chips beside it.
- **The filters**, in one row: Repo, Automation and Worker, and at the end of the row the range
  (Today, Last 7 days, Last 30 days, Last 90 days where the page opens, All time). Worker narrows
  every number to the tasks whose last stage turn ran on that worker; Repo and Automation are drawn
  switched off. The range, the worker, the split and the tab are kept in the address
  (`?range=30d&worker=reviewer&split=model`), so a reload, a link and Back keep them.
- **Four numbers**, each on a card: Tasks finished (with how many failed and were cancelled), Median
  time to completion (with the 90th percentile), Done autonomously (with "29 of 39 completed
  tasks") and Interventions per task. Under each value is its change against the period before,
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

Two of the numbers are put together in the page from what the server sends: Tasks finished is the
server's count of tasks in the range, and Interventions per task is the sum of its four means (gate
answers, kickbacks, retries, cancels). The percentages and differences of the change are computed in
the page too, from the value and the value before.

The measures, cards and tabs come from a registry in the page ([`measures.ts`](../../app/src/pages/metrics/measures.ts)):
a measure has an id, a label, a unit, where its value is read and which direction is better; a card
has a kind and a width; a tab is its numbers and its rows of cards. A tab without cards is drawn as
not built.

Drawn and not built yet, or not as the board has them:

| What | Why |
| --- | --- |
| **Spend**, **Efficiency**, **Scorers**, **Autonomy** tabs | Each is drawn switched off. Every card of the Efficiency board is for each merged pull request (its cost, how many for $1,000, agent hours, by week, by automation, by worker, the most expensive ones with tokens, tools and compute): the numbers read has the cost of the completed tasks, and no pull request, no week and no automation. Spend, Scorers and Autonomy need series and records it does not have either |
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
| Numbers by day | The numbers read has no series over time, and the Reliability board draws none |
| The numbers of every factory together | The design's Metrics is of one factory; `ofs ui` still has the scope of all |

At 1440 pixels wide the content is 1103 wide and starts 34 from the sidebar; the cards are 16 apart,
the four numbers 264 wide each, and a card has 24 inside.
