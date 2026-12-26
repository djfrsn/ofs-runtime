# Workers

A page of the control room ([`ui.md`](../ui.md#the-page)), in
[`app/src/pages/workers/`](../../app/src/pages/workers).

The workers of one factory at `/<factory>/workers`, and one worker at
`/<factory>/workers/<worker id>`, built to the owner's boards. Both only read. They ask what the
Blueprint asks, the factory's map (`GET /api/factory/<id>`), and with it the numbers of thirty days
split by worker, for each worker's own turns (`GET /api/numbers?factory=&range=30d&split=worker`) and the factory's tasks
(`GET /api/tasks?factory=`). A worker's file comes from the file route
([Factory definition](definition.md#the-file-route)). No read was added to a store, and none is
made per task.

## The list

Under the title and what workers are, **New worker** is off. Then how many workers there are and
how many extend a shared one, and that definitions are read-only here. The table has a row for
each worker of the map, in the map's order:

- **Worker**: its [icon](#icons-and-names) at 32 px, the name as the link to its page, its description
  under it, and the mark **Custom** on a worker of this factory that extends a shared one.
- **Model**: its [everyday name](task.md#the-name-of-a-model) after its [mark](#marks), with its id as the
  title. The column grows for an id that has no such name, as far as the table has the room.
- **Harness** (the adapter): its [mark](#marks) alone, in the middle of its column. It says its name under
  the pointer, with the focus of the keyboard and to a screen reader. One that has no mark has two letters
  and its name.
- **Stages**: the stages of the blueprint it is the worker of, each in the stage's own colour and
  icon and each a link to that stage on the Blueprint; two are shown and the rest counted. A
  worker that drives the task says "Whole task"; one on no stage says so.
- **Tasks (30d)** and **Cost / task**: the tasks the worker took at least one turn in during the 30
  days, finished or not, and what its own turns in them reported, divided by those tasks. Both are
  the `workerTurns` of the numbers ([`ui.md`](../ui.md#the-numbers-of-a-range)), not the groups of
  the split, which put a whole task and all its cost under the worker of the last stage turn. The
  title of the cost says what it is of: "Its own 311 turns in 165 tasks in 30 days". Where some of
  the turns reported no cost it is a lower bound and is written `≥ $0.42`; where none did, it is the
  runtime's estimate, `~$0.37`, or "Not reported" without one. Where some turns have no estimate
  either, the title says how many. Only a worker with no turn in the 30 days has "No data", in both.
- **Quality**: off. Nothing records a quality per worker.

On a phone each worker is a few lines, with the name of a number before it, and nothing scrolls sideways.

Under the table two cards tell a stage of the Blueprint from a worker, as on the board.

A factory without a worker says so; one whose files do not load says that, and that Factory
definition has what is wrong with them.

## One worker

The head has the way back, the [icon](#icons-and-names) at 48 px, the name, the description, and what is so of it: what it extends, the
name of its file in the factory's folder, and whether the factory's files are valid as far as
this file goes ("Valid", "1 warning", "2 errors": the findings of the map that name this file).
**Copy path** copies the file's name in the factory's folder, which is no path of a machine.
**Open in editor** is off: the page runs in a browser and starts no program.

Three views, named in the address (`?tab=definition`, `?tab=tasks`):

- **Overview**. *Configuration*: model and reasoning level, harness (both with their marks), what it extends, the session
  of the stages it staffs, its role, with a note when the role is not mapped on this machine, and which icon it has and why
  ("Lifecycle, from its role"), which is changed in the worker's file.
  **Runner** is off: the map does not say which runner a worker's turns ran on. *Tools and
  permissions*: the rules that allow and those that refuse, which are the factory's policy and
  the same for every worker; the card says so, since the runtime has no permissions per worker.
  *Shared instructions*: the body of the worker's file, drawn as Markdown with every safeguard
  the task page's Markdown has (text nodes only, links not followed). *Staffed on*: its stages,
  each a link to the Blueprint. *Spend*: the cost per task of the worker's own turns, in the same words as the list, with
  what it is of under it;
  while [experimental features](../ui.md#experimental-features) are on the card is *Scorer results*, and
  **Quality**, **Defects** and **View scorers** stand in it, off. *Recent tasks*: up to six tasks that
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

## Icons and names

Every worker has an icon with nothing to set up: the one its file names, else the one of its role,
else the robot ([Worker icons](../architecture.md#worker-icons) has the names, the roles and the rules
of a picture of one's own). The server chooses it, in one function that `ofs validate` asks too
([`worker-icon.ts`](../../src/resolve/worker-icon.ts)), and gives it to the page with the worker
(`icon` in the answer of the map). A worker's own picture comes from
`GET /api/factory/<id>/worker-icon?worker=<worker id>`.

The icon stands beside the name, with no tile behind it and no tint. A screen reader is given the
worker's name and not the icon's. The Workers item of the sidebar and the card "Worker" under the list
keep the line icon: they are of workers and not of one.

A worker is named by its id in words, "Lifecycle worker" for `lifecycle-worker`, here, on
[Metrics](metrics.md) and on [Settings](settings.md) (its roles), by the rule a stage has
([`stage-words.ts`](../../app/src/kit/stage-words.ts)); the id is the title of the name on the Workers
pages and in the rows of the numbers. A path, the YAML and a reference such as `@ofs/core/triage` keep the spelling
of the file.

## Marks

An agent and a model have a mark before their name, here, on
[Metrics](metrics.md), [Settings](settings.md) and the result of a [benchmark](benchmarks.md):

| Mark | Before |
| --- | --- |
| Claude's | the agent `claude-code` |
| Anthropic's | Anthropic's models: those of `claude-code`, and an id that begins with `anthropic/` or `claude-` |
| OpenAI's | the agent `codex`, its models, and an id that begins with `openai/` or `gpt-` |
| Gemini's | an id that begins with `google/` or `gemini-` |
| Antigravity's | the agent `antigravity` |
| OpenCode's | the agent `opencode` |
| A plain tile with two letters | any other: the first two letters of the name |

A model has the mark of its maker, whichever agent runs it. The marks are trademarks of their owners and
only name what they stand before. A screen reader is
given the name alone. Claude's mark keeps its own colour, a step darker on the light side of the
themes a reader may choose; Anthropic's and OpenAI's have the colour of the text. Gemini's, Antigravity's and OpenCode's are
their owners' files, unchanged (`app/src/kit/agent-marks/`), drawn as images from this server. OpenCode's has a file for
light and one for dark, and is 16 by 20 px and never smaller: on a line that is too low for it the name
stands without it.

## What it brought to the kit

[`worker-parts`](../../app/src/kit/worker-parts.tsx): the plain table of the boards with its facts
line, a worker's name cell, the chips of stages and the two cards that explain.
[`worker-card`](../../app/src/kit/worker-card.tsx): the head of a worker with its pills, the two
columns of cards, rows of configuration, lines of rules, the rows of stages and of tasks, the
figures, and the link at the end of a card. Both are drawn in the sections `worker-parts` and
`worker-head` of the workbench. A task's mark is the one the list of tasks has
(`RowStateMark` of `long-rows`). [`agent-mark`](../../app/src/kit/agent-mark.tsx) draws the marks, in
the section `agent-mark`, and [`worker-icon`](../../app/src/kit/worker-icon.tsx) a worker's icon at 16,
32, 48 or 64 px, in the section `worker-icon`: the one part that draws one, wherever it stands. Given
`alone`, the worker's name, it says that name where no name stands beside it.

Three parts the kit had took an option, each off unless asked for: `PageHead` takes `lead` (its
sentence a step smaller and broken at 600, as these boards have it), `Tabs` of a `page` takes
`of="place"` (a page's tabs right under a head, with more room under them), and `Section` takes
`inset` (`rows` or `even`: 16 at the sides where a board has that). [`file-view`](../../app/src/kit/file-view.tsx) is described with
[Factory definition](definition.md#what-it-brought-to-the-kit).

Where the boards and the kit differ, the kit's part is used as it is: the page's title, which
stands two higher than the boards', and buttons. A control that is off is grey, also where a
board has it filled. The numbers beside a file's lines are darker than the board's, whose grey
does not reach the 3:1 the kit holds a mark to.
