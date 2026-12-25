# Workers

A page of the control room ([`ui.md`](../ui.md#the-page)), in
[`app/src/pages/workers/`](../../app/src/pages/workers).

The workers of one factory at `/<factory>/workers`, and one worker at
`/<factory>/workers/<worker id>`, built to the owner's boards. Both only read. They ask what the
Blueprint asks, the factory's map (`GET /api/factory/<id>`), and with it the numbers of thirty days
split by worker (`GET /api/numbers?factory=&range=30d&split=worker`) and the factory's tasks
(`GET /api/tasks?factory=`). A worker's file comes from the file route
([Factory definition](definition.md#the-file-route)). No read was added to a store, and none is
made per task.

## The list

Under the title and what workers are, **New worker** is off. Then how many workers there are and
how many extend a shared one, and that definitions are read-only here. The table has a row for
each worker of the map, in the map's order:

- **Worker**: a tile, the name as the link to its page, its description under it, and the mark
  **Custom** on a worker of this factory that extends a shared one.
- **Model** and **Harness** (the adapter), as the factory's files name them, each after its
  [mark](#marks).
- **Stages**: the stages of the blueprint it is the worker of, each in the stage's own colour and
  icon and each a link to that stage on the Blueprint; two are shown and the rest counted. A
  worker that drives the task says "Whole task"; one on no stage says so.
- **Tasks (30d)** and **Cost / task**: the count of the tasks whose last stage turn ran on it and
  that ended in the 30 days, however they ended, and the median cost of the completed ones that
  reported a cost, from the numbers. The two are not of the same tasks, so the cost says what it
  is of in its title: "Median, 38 of 41 tasks in 30 days"; where some turns of those tasks
  reported no cost it is a lower bound and is written `≥ $0.42`; where none of the tasks was
  completed with a cost it says "No data", and why. A worker no task ran on has "No data" in
  both.
- **Quality**: off. Nothing records a quality per worker.

Under the table two cards tell a stage of the Blueprint from a worker, as on the board.

A factory without a worker says so; one whose files do not load says that, and that Factory
definition has what is wrong with them.

## One worker

The head has the way back, the name, the description, and what is so of it: what it extends, the
name of its file in the factory's folder, and whether the factory's files are valid as far as
this file goes ("Valid", "1 warning", "2 errors": the findings of the map that name this file).
**Copy path** copies the file's name in the factory's folder, which is no path of a machine.
**Open in editor** is off: the page runs in a browser and starts no program.

Three views, named in the address (`?tab=definition`, `?tab=tasks`):

- **Overview**. *Configuration*: model and reasoning level, harness (both with their marks), what it extends, the session
  of the stages it staffs, and its role, with a note when the role is not mapped on this machine.
  **Runner** is off: the map does not say which runner a worker's turns ran on. *Tools and
  permissions*: the rules that allow and those that refuse, which are the factory's policy and
  the same for every worker; the card says so, since the runtime has no permissions per worker.
  *Shared instructions*: the body of the worker's file, drawn as Markdown with every safeguard
  the task page's Markdown has (text nodes only, links not followed). *Staffed on*: its stages,
  each a link to the Blueprint. *Scorer results*: the median cost per task from the numbers, in the same words as the list
  (a lower bound is marked `≥` and said under it; "No data" stands over "None of 6 tasks in 30
  days was completed with a reported cost", never over "Median");
  **Quality**, **Defects** and **View scorers** are off. *Recent tasks*: up to six tasks that
  stand at one of its stages, newest change first, each a link to the task.
- **Definition**: the file as it is written, with line numbers, as on the Factory definition page.
  A shared worker has no file in this factory, and the tab is off and says that.
- **Tasks**: up to fifty of the same tasks as a table: the task, its stage, cost and when its
  state last changed. **Attempts** is off: the list of tasks does not carry them.

"Tasks of a worker" are the tasks whose stage is one this worker staffs. The list of tasks names
a task's stage and not the worker of each of its turns, and reading that per task would be a
store read per row.

A worker the factory does not have, a file that is not listed or cannot be shown, a worker on no
stage, long names and a narrow window each have a state on the workbench
(`/workbench/shell?state=workers/<state>`).

## Marks

An agent and a model have a mark before their name, here, on
[Metrics](metrics.md), [Settings](settings.md) and the result of a [benchmark](benchmarks.md):

| Mark | Before |
| --- | --- |
| Claude's | the agent `claude-code` |
| Anthropic's | Anthropic's models: those of `claude-code`, and an id that begins with `anthropic/` or `claude-` |
| OpenAI's | the agent `codex`, its models, and an id that begins with `openai/` or `gpt-` |
| A plain tile with two letters | any other: `oc` for `opencode`, `ag` for `antigravity`, `ge` for a Gemini model, else the first two letters of the name |

The marks are trademarks of their owners and only name what they stand before. A screen reader is
given the name alone. Claude's mark keeps its own colour, a step darker on the light side of the
themes a reader may choose; the others have the colour of the text.

## What it brought to the kit

[`worker-parts`](../../app/src/kit/worker-parts.tsx): the plain table of the boards with its facts
line, a worker's name cell, the chips of stages and the two cards that explain.
[`worker-card`](../../app/src/kit/worker-card.tsx): the head of a worker with its pills, the two
columns of cards, rows of configuration, lines of rules, the rows of stages and of tasks, the
figures, and the link at the end of a card. Both are drawn in the sections `worker-parts` and
`worker-head` of the workbench. A task's mark is the one the list of tasks has
(`RowStateMark` of `long-rows`). [`agent-mark`](../../app/src/kit/agent-mark.tsx) draws the marks, in
the section `agent-mark`.

Three parts the kit had took an option, each off unless asked for: `PageHead` takes `lead` (its
sentence a step smaller and broken at 600, as these boards have it), `Tabs` of a `page` takes
`of="place"` (a page's tabs right under a head, with more room under them), and `Section` takes
`inset` (`rows` or `even`: 16 at the sides where a board has that). [`file-view`](../../app/src/kit/file-view.tsx) is described with
[Factory definition](definition.md#what-it-brought-to-the-kit).

Where the boards and the kit differ, the kit's part is used as it is: the page's title, which
stands two higher than the boards', and buttons. A control that is off is grey, also where a
board has it filled. The numbers beside a file's lines are darker than the board's, whose grey
does not reach the 3:1 the kit holds a mark to.
