# The contribution contract

Status: version 0, approved by the owner on 2026-12-22. Built so far: the schema of a view, its
limits and what draws it ([The schema](#the-schema)); a plugin host that checks and keeps the views
a plugin declares, and takes and stores observations and the bodies of views
([`../plugins.md`](../plugins.md#what-a-plugin-may-answer); there an observation also has an `id`,
which the table below lacks, so that a repeated delivery replaces a row and adds none); the
places of the control room's pages that show them ([What is built](#what-is-built)); measures,
each group of them a tab on Metrics ([`../plugins.md`](../plugins.md#measures)); and signals, evidence
in the improvement report ([`../plugins.md`](../plugins.md#signals)). It says how
a plugin adds to the control room. It replaces the slot lists of
[`plugins.md`](plugins.md) (section 7) and of
[the plan of the rebuild](../history/ui-transition.md#14-plugins). While the version is 0
it is changed whenever a real plugin shows it is not enough.

It bears on Small and Extensible (few places, one set of components), Safe (no plugin code in
the page, and no action but a declared one), Robust (the page reads stored data and never calls a
plugin), Reactive (an open view updates when a plugin's data changes) and Built for developers
and for agents (the same data is returned by the command line and the MCP server).

## The shape

A plugin hands the host two kinds of thing, both as JSON the host checks against one schema
before it stores them.

**Views**, which the plugin lays out. A view attaches in one of three places:

| Attaches to | Shows as |
| --- | --- |
| a task | a summary line where tasks are listed, and a panel on the task's page |
| a factory | a summary line and a panel in the factory's settings |
| a page of the plugin's own | one item in the navigation |

**Records**, which the host lays out the way it lays out its own:

| Record | The plugin supplies | The host draws |
| --- | --- | --- |
| observation | a task, a time from the source, a kind, a status, short text, a link | a row on the task's timeline, placed by its own time and marked as external |
| measure | an id, a label, what it means, a unit, how to aggregate, which way is better, the splits it supports, a group, the stacked chart it is part of, a value per task | the card or chart on Metrics, the tasks behind a number, the range filter, the comparison with the previous period, and a table with a trend when the measure is split |
| signal | an id, a task, a time, a kind, a reason code, short text, a reference to its evidence | evidence in a pattern of the improvement report, under the thresholds that exist |

Each group of measures is a tab on Metrics, after the runtime's own.

## A view

| Field | Meaning |
| --- | --- |
| `id` | Namespaced by the plugin: `example.qa/task-quality` |
| `attach` | `task`, `factory` or `page` |
| `title` | Plain text; the navigation label of a page |
| `summary` | Optional, for a task or a factory: one status and up to two statistics. One view carries both sizes, so a summary cannot disagree with its panel |
| `body` | A tree of components: a list, drawn one below the other |
| `components` | The version of the set the view was written for; the set is at version 0 |

### The schema

- **The module**: [`src/app/view.ts`](../../src/app/view.ts) holds the view, the limits and the
  check (`checkView`); the schema of each component is beside it, in `view-components.ts`. The page and
  the command line import the same module, and so does the plugin host. Every object is strict: a
  field it does not name is refused with its path.
- **What draws it**: [`app/src/view/`](../../app/src/view), with the kit's components and no
  stylesheet of its own.
- **The command**: [`ofs view check <file>`](../cli.md#ofs-view-check-file---json) says whether a file
  is a valid view, and if not, where and why.
- **The fixtures**: every `*.view.json` in
  [`app/src/view/fixtures/`](../../app/src/view/fixtures) is drawn at `/workbench?section=views` of
  `ofs ui`. `every-component.view.json` uses each component once, with some of its fields. It
  does not have: the `gap` of a row or a grid; a plain `text`; the `empty` words of a component; the
  `to` of a row in a table or a timeline; a column or a value of the type status, link or sparkline,
  a time in a table or a number in a `keyvalue`; a stacked, line or distribution chart; a choice
  filter. `productivity.view.json` has a choice filter, a stacked chart and a sparkline column. The
  schema is the full list.

What the table below leaves open is settled so:

- A link is `{"kind": "outside", "url": …}` or `{"kind": "inside", "path": …}`.
- A filter names a `field`. It narrows each table with a column of that id, and each chart that gives,
  in its data's `fields`, one value of that name for each category. A chart is narrowed by its
  categories, not by its series, and a distribution is not narrowed. A filter that would narrow
  nothing is refused, unless the view has a component the set lacks: that may be what it narrows.
- A body whose components only hold others, and hold none, is empty.

### The components

The set belongs to the runtime. The control room's own pages are built from the same set
wherever it fits, so a component is proven before a plugin uses it.

| Component | Holds |
| --- | --- |
| `stack`, `row`, `grid`, `split` | Layout: vertical, horizontal, a grid with column spans, two panes. Sizes are steps (small, medium, large, fill), never pixels |
| `section`, `card`, `tabs`, `divider` | Grouping |
| `heading`, `text`, `keyvalue`, `badge`, `progress` | Small content. `text` is plain, or `code` with a copy button for a command |
| `status` | A word and a tone: neutral, good, warning, bad, pending |
| `stat` | A value with a unit and a label, and optionally the tasks behind it |
| `table` | Typed columns (text, number, time, status, link, sparkline); the host pages and sorts |
| `timeline` | Timed rows with a status and text |
| `link` | `http` or `https` outside, or a task or a page inside the control room |
| `chart` | Bars, stacked bars, a line, a distribution. Series are numbers; the host takes the colours from the theme |
| `filter` | A choice or a range the reader sets. It narrows what the same view's tables and charts show; the host holds the state |

### How the set grows

A component a plugin needs and the set lacks is added by a pull request to the runtime: the
component, its schema, its states and its entry in the workbench. It is accepted when a second,
unrelated plugin would use it. A plugin says which version of the set it was written for; a
control room that lacks a component draws the rest of the view and one line saying what is
missing.

Views drawn by a plugin's own code, in a frame, are held back. They are added when real plugins
have met a limit the set cannot reasonably take in, and recorded as a new mechanism in the way
`plugins.md` asks.

### Keeping free layouts of one kind

Spacing, type, colour and sizes come from the control room ([`language.md`](language.md)); a
plugin cannot set a pixel, a font or a colour. What is left to go wrong is composition, and that
is settled by review: a view is data in a file, and the workbench draws the files of the fixtures
folder. Not built: drawing a plugin's files from its own folder, and a few page templates that give
an author a starting shape that matches the control room's own pages.

## Rules every contribution follows

- **Data only.** No HTML, Markdown, script, style or request from the page. The server's content
  security policy is unchanged, which is what enforces this.
- **Only declared actions, and none in version 0.** Plugins will need to act (decided by the
  owner on 2026-12-22); the door is kept open and narrow until a real plugin needs it. When it
  opens, a view may hold a button that names an action: one the runtime already has (start a
  task, retry, answer a gate) or one the plugin declared in its manifest, which the host sends to
  the plugin's process. The host draws the button and any confirmation, checks the person's role,
  and records who did what through which plugin. No plugin code runs in the page for it. Until
  then a view changes nothing, and a command to copy is text.
- **Plain text.** Text from a plugin is evidence from outside and is drawn as written.
- **Marked.** What a plugin supplies shows which plugin supplied it, once, where it meets what the
  runtime draws itself: a view, beside its title and in each of its states; a summary, at the end of
  its line; each row a plugin adds to a timeline. A card, a chart, a section and a row of a table
  inside a view stand under the view's mark and carry none of their own (the owner's decision of
  22 December 2026: one name in a frame that already has it is enough).
- **Bounded.** 64 KB a view (as JSON without white space), 200 components, 8 levels deep, 200 rows a
  table, 366 points a series, 2,000 characters a text. The rows are one page of data from the
  plugin; the control room shows them ten at a time. A view over a limit is refused whole, and the
  refusal names the limit, the value found and the path.
- **Five states, drawn by the host.** Loading, empty, stale with the time of the last good data,
  plugin unavailable, error.
- **Ordered.** The runtime's own first, then plugins by id. A person may reorder and hide
  entries; the choice is kept on the machine.
- **Empty means absent.** A plugin with nothing to show leaves no heading and no navigation
  item.

## What is built

`GET /api/contributions?factory=<id>` ([`contributions-types.ts`](../../src/ui/server/api/contributions-types.ts)
has its answer, version 0) is the one read of what plugins add to a factory's pages. It is read from
the files the host keeps (`$OFS_HOME/plugins` and the factory's `extension.db`): it starts no
plugin and waits for none, so a plugin that is slow, failing or gone never holds a page. It names
no folder of the machine and never passes on the text of a plugin's error. Each place asks for its
own part:

| Asked with | Answers | Asked by |
| --- | --- | --- |
| nothing more | every plugin of the machine with how its deliveries stand for the factory, the views of the factory and its pages without their bodies (a view keeps its summary), and the records kept of plugins that are gone | the frame, once for a factory: its navigation, the Dashboard's card, Settings |
| `&bodies=factory` or `&bodies=page` | those views with their bodies | Factory settings; a plugin's own page |
| `&task=<id>` | the views of one task with their bodies, and what plugins observed of it, oldest first | the task's page |
| `&summaries=tasks` | one line for each task's views, the newest 200 tasks | the Tasks list |

One answer holds at most 24 views and 512 KiB of bodies, 200 summaries and 200 observations; what
is over is counted in `left`. A view is checked with `checkView` when the host takes it, again when
it is read, and a third time by the page before it is drawn.

| Place of the contract | Where it is drawn | From |
| --- | --- | --- |
| A task: summary | one line under the task's state, and a chip in the task's row of the Tasks list | a view's `summary` |
| A task: panel | in the timeline of the task's page, before its rows, the plugins by id | a view's body |
| A task: observation | "Observed by plugins" on the task's page, each row marked with the plugin it is from | observations |
| A factory: summary | one line in the factory's card on the Dashboard | a view's `summary` |
| A factory: panel | Factory settings, Integrations, under the plugins' cards | a view's body |
| A page | an item of the factory's navigation, with a plug at its end, and the page it opens | a view's body |
| A group of measures | a tab of Metrics after the runtime's own ([`../ui/metrics.md`](../ui/metrics.md#the-tab-of-a-plugin)) | the values of its measures |

The list above names the groups of each enabled plugin (`enabled.groups`), which is how Metrics knows
its tabs. The numbers of one are a read of their own, `GET /api/plugin-measures`, asked for when its tab
is opened.

What a place draws for each state of a view:

| State | When | Drawn |
| --- | --- | --- |
| fresh | the plugin's deliveries work | the view, under its title and the plugin's mark |
| stale | its deliveries fail, and it supplied the view before | the view, with "Stale" and the time its data was right |
| unavailable | its deliveries fail, and it declared the view and never supplied it | "\<plugin\> does not answer", with `ofs plugin doctor` |
| refused | the view does not pass the check | "This view could not be drawn", the plugin's name and the first problem |
| absent | the body is empty, the plugin is not enabled, or nothing was supplied | nothing, and no gap |

A component the set lacks is one line that names it, and the rest of that view is drawn; a view
that does not pass the check is refused whole. Neither touches the rest of the page. The pages are
told of new records by the live stream (`event: plugins`, sent when a factory's `extension.db`
changes), so an open page shows a plugin's answer without a reload.

**What it costs.** A factory with no plugin enabled, and no records kept, pays one request (the
list, under 1 KiB) and loads none of the renderer's code. The figures measured on the fixture home
are in [`../ui.md`](../ui.md#what-a-plugin-adds-to-a-pages-load).

**What a plugin cannot do yet**, and why: act (no action in version 0); draw with anything but the registered
components, or bring a style (the page runs no code of a plugin); supply a view but in the answer to a
delivery or a job; write to a task, or see an event that is not published.

## Not in this contract

How a plugin is installed, run and synced, and the protocol between it and the host
([`plugins.md`](plugins.md), sections 3 to 5); the layout of the extension store; the control
room's own screens that need more than the set holds (the Blueprint diagram, gate forms, a
stage's detail); steps a plugin supplies to a task.
