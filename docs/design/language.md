# The control room's design language

Status: first version, 2026-12-22. Rules for anyone, person or agent, who builds a page of the
control room or a plugin's view, written so that a reviewer can check a change against them.
The sections on tokens and components are filled in by the tasks that build them; each of those
tasks updates this document in the same change.

The design itself is a canvas kept outside this repository; this document states only what
[the plan of the rebuild](../history/ui-transition.md) recorded of it, and rules decided here.

## Character

Colour is spent on meaning. One accent marks what a person can act on; each state has its own
colour and always its word. Everything else is neutral.

## Words

Every sentence on a page is work for the person who reads it. A page is understood by looking first and
by reading last. This is a guideline to weigh for each place, not a check.

- **Show, then name, then describe.** Take the first that is enough: a visual (a mark, a number, a bar,
  a place on the page); a label, where the visual alone is not clear; a description, where a person
  needs more than the label to act. A description stands with its label and never in its place.
- **A label is a short name, formal and not conversational**: a noun or two. "Stages", not "Path
  through the blueprint". "No artifacts", not "Nothing yet. The pull request and any documents a
  stage saves show up here." In a row the label is already there, so the value does not repeat it as a
  sentence: "Started by · Agent · CLI", not "Started by · agent in a terminal".
- **A sentence has its place** where a person decides something, where something went wrong, and where a
  thing is met for the first time (`FirstUse`). What only explains how the page works goes, or into a
  tooltip when a person can do without it.
- **A tooltip is one sentence that says what the thing is**, and a second only where it would be misread
  without it: in plain words, with no name of an event or a field, no counting rule, and no heading that
  repeats the name it opens from (`app/src/kit/tooltip-words.test.ts` holds the page to it).
- The words of [`direction.md`](direction.md) are used everywhere: task, Blueprint, Metrics,
  Inbox, runner.
- Where a sentence is needed it says what is so and what happens next. No praise, no exclamation marks.
- An identifier (a stage, a task's ticket, a model, a command) is set in the monospace face.
- A task is called by its title wherever it is listed, with its ticket under it; without a ticket
  there is no second line. Until it has a title the start of its request stands in, lighter and in
  the regular weight. A title without room is cut, and whole while it is pointed at or focused
  (`app/src/kit/title.tsx`); in a list whose rows have a `NowCard` it is whole on the task's page.
- A state always has its word; it is never told by colour or shape alone.
- An error names what is wrong and what a person can do. An empty view is a label for what
  is not there. The reason or the next step follows only where a person can do something about it.
- Text an agent or a plugin wrote is evidence: agents' text is drawn as Markdown with links
  followed only to `http` and `https`; a plugin's text is drawn as written.

## Tokens

Named roles only; the values are in the token files and are the one place a value is written.

The files are in [`app/src/styles/tokens/`](../../app/src/styles/tokens), one for each layer:

- `primitives.css`: raw colours and font stacks. Only the token files read them.
- `semantic.css`: what a value means: colour (each a light and a dark value), type, space, motion.
- `component.css`: the corners, shadows and sizes a part uses.
- `parts/<part>.css`: the same, for one part alone. A part that is added has its own tokens here and
  not in `component.css`; its stylesheet imports the file, and no other stylesheet names them
  (`app/src/kit/values.test.ts` holds both). `FirstUse` is the example.

Every name begins with `--ofs-`. The roles:

| Group | Roles |
| --- | --- |
| Surfaces | `surface-window`, `-card`, `-sidebar`, `-canvas`, `-node`, `-hover`, `-row` (a row of a list under the pointer, lighter than a control there), `-active`, `-muted`, `-ink` (the one black element of a view), `-wizard-blue`, `-wizard-yellow`, `-wizard-lavender`, `-avatar` (the tile of a person); `tooltip`; `backdrop` behind a dialog, drawn at `backdrop-opacity` |
| Text | `ink-900`, `-800`, `-700`, `-500`, `-400`; `ink-quiet`, for what is said in passing and what a sidebar says at rest, on every surface but a pressed one, where `ink-400` takes its place; `ink-inverse` on dark fills. `ink-chevron` (the chevron of a sidebar's groups, the icon of a hint), `ink-300` and `ink-disabled` are for lines and marks, not text |
| Lines | `line-hairline`, `-node`, `-edge`, `-group`, `-row`, `-quiet` (over the last line of a card, fainter than any other and never the only thing that parts two groups); `line-strong` is the dark rule |
| Accent | `accent` (what a person can act on, and the focus ring), `accent-ring` (a selected node), `accent-wash`, `accent-bubble` |
| Tour | `tour-bg`, `-head`, `-body`, `-button` |
| States | `status-ok`, `-fail`, `-run`, `-warn` (needs a person), `-merge`, `-held`, `-fix` (something of this machine to put right); `status-ok-bg`, `-fail-bg`, `-warn-bg`, `-held-bg`, `-fix-bg`, `-run-bg`; `status-ok-ink`, `-warn-ink`, `-fail-ink` and `-run-ink` for text on them, and for a mark where the state's own colour is too light; `status-warn-on`, a number on `status-warn` itself; `status-ok-ring`, the faint ring around the mark of something alive; for the mark at the start of a row, `status-fail-mark` (the cross) and `status-held-tile`, `-held-line` and `-held-ink` (the tile, its edge and the lock on it) |
| Banners | `banner-fix-bg` and `-ink`, and `banner-fail-bg`, `-ink` and `-link`: the fill of a `Banner`, its words, and the link at the end of one that says something is wrong. Its icon is `mark-blocked` or `mark-error`. `notice-fail-title`, `-text` and `-line` are the words and the edge of a `Notice` over a record that failed, and `gate-after` the stage a gate follows on the fill of what waits |
| Counts | `count-line` (the edge of the hollow square of what is queued) and `count-held`: the squares of `StateCounts` that have no colour of their own elsewhere; what is blocked and what failed have `mark-blocked` and `mark-error`. Beside a label, never alone |
| Tiles and marks | `tile-teal`, `-sand`, `-plum`, `-slate`, `-blue`, `-rose`, each with a `-wash`: the figure and the ground of a factory's icon, and the icon and the fill of a `Tile` before a thing's name. Decorative: a hue tells one thing from the next and says nothing by itself. `mark-blocked` (a factory this machine cannot run, tasks that are blocked) and `mark-error` (errors in its files, a task that failed), for the marks of the sidebar, the icon of a `Banner` and the squares of `StateCounts` |
| Stage hues | `stage-triage`, `-spec`, `-implement`, `-security`, each with a `-wash`; `stage-neutral`. Decorative, never the only carrier of meaning |
| Charts | `chart-purple`, `-green`, `-blue`, `-orange`, `-pink`, with shape as the second channel; `heat-1` to `heat-5`, with a number in each cell. The kinds of a record's time (`ElapsedSection`) take blue, orange and `heat-4` for work, and waiting has a pattern |
| Code | `code-line-number` (comments too), `-key`, `-value`, `-string`, `-highlight`; a constant is in `status-merge`. `kit/syntax.css` gives them to the words the one highlighter (`kit/highlighter.ts`) finds; each may sit on a card and on the tints of a diff |
| Diffs | `diff-added` and `diff-removed`, under the numbers and the sign before a line, of one weight in every theme; `diff-added-ink` and `diff-removed-ink`, the sign on them. The line itself is on `status-ok-bg` or `status-fail-bg` |
| Type | `font-sans` for sentences, `font-mono` for identifiers. Styles, as `text-<style>` with its `-size`, `-line`, `-weight` and `-tracking`: `display`, `page-title`, `section-title`, `kpi-value`, `group-title` (over the cards of one kind), `card-title`, `box-title` (over the rows of a card), `nav`, `nav-label`, `nav-group` (with `-weight-open` and `-weight-plain`), `nav-branch`, `nav-note`, `nav-count`, `nav-name`, `body`, `lead` (under a title), `secondary`, `note` (said in passing), `label`, `micro`, `overline`, `mono-title`, `mono-id`, `mono-code`, `mono-note`, `mono-micro` |
| Numbers | `numeric-in-place`, for numbers that change in place: figures of one width |
| Lines of text | `line-single`, the font's own height, for a label of one line; `line-sentence`, for a sentence in a card that may wrap |
| Space | `space-1`, `-2`, `-3`, `-4`, `-6`, `-8`: steps of 4 pixels |
| Shape | `radius-3xs` (the square before a count), `-2xs` (a pip), `-xs` (the mark at the start of a row), `-sm`, `-md`, `-lg`, `-xl`, `-2xl` (the request box of New task), `-pill`; `shadow-float`, `-composer`, `-toast`, `-tour`, `-request` and `-request-focus` (that box, at rest and with the focus in it), `-ring` (around the mark of something alive); `backdrop-opacity` |
| Sizes | `size-topbar`, `-sidebar`, `-rail` (the sidebar when it is collapsed), `-nav-row`, `-button`, `-icon-button`, `-inspector`; of every component: `size-hit` (the least a person can press), `-icon`, `-icon-line`, `-icon-line-bold` and `-icon-line-fine` (the lines of small icons drawn as the design draws them, and of a sidebar's), `-dot` (the mark of a state), `-mark` (the same at the start of a row), `-mark-place` (the place it has there), `-mark-square` and `-mark-glyph` (the square of what waits on a person, and the lock of a held one), `-tile`, `-chip`, `-pip` and `-pip-gap`, `-ring`, `-fact-gap`, `-wide-gap` and `-mono-gap` (between facts with no dot, and around the dot between two identifiers), `-count-gap`, `-dot-small` (the live dot of a note), `-hint-icon` and `-hint-gap`, `-nudge` (a banner stands this much further from the name over it), `-banner-icon`, `-row-stage` (the stage's chip in a row), `-disclosure-gap`, `-row-pill-type` (the state's words in a row of `LinkList`, a little smaller than a pill elsewhere); of the layout and the data: `size-row`, `-wait` (a row of `LinkList`), `-wait-reach` (how far its fill reaches past it), `-column-small`, `-medium`, `-large`, `-pane-small`, `-medium`, `-large`, `-list`, `-progress`, `-sparkline`, `-chart` and its parts; `chart-dash-1` to `-5`; `chart-tile-opacity`; of the controls: `size-button-dense`, `-button-small`, `-button-large`, `-switch`, `-check`, `-pill`, `-count`, `-tab` (the widest a tab may be), `-textarea`, `-popup`, `-toast`, `-dialog`; `pad-tooltip`, `pad-chip`, `pad-row-pill`, `pad-section`, `pad-box` and `pad-line` (a card of a page of cards, and one of a line or two), `pad-page`, `size-page-room` and `-page-bar` (how wide the page area is inside, and what a scrollbar takes of it: for a page in the middle, and what runs from it to the edges), `size-page-sides`, `pad-page-document` (around a document that fills the page area); of the frame: `size-nav-head`, `-nav-recent`, `-nav-dot`, `-nav-dot-ring`, `-avatar`, `-icon-small`, `-icon-micro`, `-icon-source`, `-runner-pill`, `opacity-ring`, `radius-source`, `radius-mark`, `size-mark-line`, `size-tile-line`, and its paddings `pad-nav-row`, `-nav-gap`, `-nav-rows`, `-nav-small`, `-nav-indent`, `-nav-branch`, `-nav-recent`, `-nav-pill`, `-nav-count`, `-nav-count-gap`, `-nav-foot`, `pad-topbar`, `-runner-pill`, `-runner-gap`, `-version`; of a canvas and its panel: `pad-canvas`, `pad-inspector-head`, `-body` and `-row`, `size-inspector-tile`, `size-sheet` (the paper on a canvas); of a record's page (`Record`, `StageList`, `GateForm`): `size-record-*` (its two columns, the gap, the bubble, the label of a fact), `pad-side-*`, `size-path-dot`, `-path-gap` and `-path-reach` (how far the fill of a step reaches past it), `pad-notice` and `size-notice-tile`, `pad-worked`, `pad-stage-*` and `size-stage-*`, `pad-gate-*`, `size-gate-tile` and `-gate-edge`, `pad-answer`, `size-answer-*`, `pad-gate-actions`, `size-locked-gap`, `pad-stage-attempt`, `pad-stage-settled`, `pad-record-request`, `pad-record-nothing`, `size-record-nothing*`, `pad-command-quiet`, `size-command-line`, `pad-composer` and `size-composer-text`, `size-over-text` |
| Edges | `border-width`, `border-selected` (a chosen card), `border-tab` (under the active tab), `border-mark` (the ring that marks a run); `focus-ring`, `focus-offset` |
| Motion | `duration-hover`, `-popup`, `-panel`, `-view`, `-pulse`; `ease`, `ease-pulse`; `animation-pulse` |
| A page with a long list | `status-warn-row` (the fill of a row that waits on a person; `ink-900` and `ink-quiet` may sit on it); `pad-state-tab`, `size-state-tab-gap`; `size-filter`, `pad-filter`, `pad-search`, `size-search`, `-search-least`, `-filter-icon`; `pad-segments`, `size-segment`, `pad-segment`, `size-segment-icon`, `shadow-segment`; `pad-page-action`, `size-page-action-gap`; `size-long-row`, `-long-row-reach`, `-long-fact-gap`, `-long-name`, `-long-cost`, `-long-age`, `-long-play`; `size-list-rise`, `-list-bar-gap`; `size-first-top`, `-first-picture`, `-first-text`, `pad-first-row`, `size-first-bar` and `-1` to `-3`, `-first-end`, `shadow-picture`, `size-first-title-type`, `line-first` |

- **Which colour may sit on which surface** is the list in
  [`app/src/theme/pairs.ts`](../../app/src/theme/pairs.ts). A test computes every pair in light and
  in dark: 4.5:1 for text, 3:1 for lines, rings and large marks. A pair a page needs is added there
  first.
- **No raw colour and no primitive** outside the token files, in a stylesheet or a component:
  `npm --prefix app run lint` fails on one. A component writes no size, space, radius, shadow,
  duration or easing either: `app/src/kit/values.test.ts` fails on one.
- **Sizes of text follow the reader**: they are in `rem`, and the root's size is the browser's.

A theme sets colours only. It cannot change layout, type or spacing, so no theme can break a
page and no page can break a theme. [`cli.md`](../cli.md) says what a person's own theme file may
hold: the server refuses a declaration that is not a known colour token with an opaque colour, so a
theme file carries no other CSS into the page.

**How themes are tested**, so that a theme costs no run of the browser suite:

- **Contrast, for every built-in theme in light and in dark, with no browser**: every pair of
  `pairs.ts` is computed (`app/src/styles/tokens.test.ts` for the default,
  `app/src/styles/tokens/themes/themes.test.ts` for the others, which also holds that the series of a
  chart and the states are told apart). That is why a colour token is opaque: a wash or an overlay is
  a token of its own with a solid value, and its contrast can be computed.
- **The workbench in a browser, in the default theme, in light and in dark.** axe measures contrast
  as drawn, so it catches a pair that is missing from the list; the list is then extended.
- **A colour defect found on a page is fixed together with a case on the workbench** that would have
  caught it.
- The contrast of a person's own theme file is not checked.

## Motion

The control room feels like a factory: solid, sharp and reliable.

- Motion marks a change of state, and each kind has one duration: 120 ms for a hover, a fill, a
  selection or what closes (`duration-hover`), 160 ms for a popup that appears (`duration-popup`), 180 ms for a
  panel that slides in (`duration-panel`), 240 ms for a change of view (`duration-view`).
- Everything that moves takes one easing, `ease`. It starts at speed, slows down over the whole
  duration and comes to rest at its end: no overshoot, no bounce, no spring.
- Only something live repeats: `animation-pulse`, from full to 0.4 opacity and back, 1.2 seconds a
  beat.
- The pulse is the one exception to the easing. It does not go to a place and rest there; it dims
  and brightens like a lamp. With `ease` each half would drop at once and then wait, which is a
  lurch. `ease-pulse` is symmetric, so both halves are even. Nothing else uses it.
- When the reader asks for reduced motion every duration is 0 and the pulse does not run. The
  tokens do that, so a component that takes its motion from them needs no rule of its own.

## Components

The set is the one of [`contributions.md`](contributions.md). A page of the control room and a
plugin's view are built from the same components.

They are one kit, in [`app/src/kit/`](../../app/src/kit), and `/workbench?section=<id>` draws each in
every state it has.

The tables below have the parts as they stood when each page wrote its line into them. A part that a
page brings now is described in that page's document (`docs/ui/<page id>.md`, under "Parts it
brought to the kit"), in the same three columns, so that the page's branch changes no table here;
the tables are brought up to date from those documents in a change of their own.

What holds for all of them:

- **A state has one mark and always its word.** The mark differs by shape as well as by colour: ok is
  a dot, fail a square, run a ring, warn a triangle, merge a diamond, held two bars, and a thin ring
  stands for no state. `StatusPill`, `Toast`, `ErrorNotice`, and a state in a cell or a line all use
  it. What runs is blue, as the design has it: `status-run` has the accent's value, and the pill of a
  run has `status-run-ink` on `status-run-bg`. Every mark of a run is `status-run`, whatever its shape and
  wherever it stands: the triangle in a long list, the dot in **Recents**, the square of a count. A
  failed one is `status-fail-mark` in each of them. Only the mark of a run that is live pulses. In `StateCounts` the marks are small squares that
  differ by colour alone, because each stands right before its label.
- **At the start of a row the mark has one place**, and the three states that wait for a person have
  a larger form there: warn a filled square, held a lock on a tile, fail a cross. The state's pill in
  that row then has its word alone (`bare`), so the mark is drawn once. The mark of something alive,
  as a runner, has a faint ring (`ring`).
- **Loading has one look**: the pulsing mark of a run beside the words that say what loads. It is the
  same in `Loading`, a button at work, a statistic, a chart, a table and a timeline.
- **Loading holds the size.** `Loading` is as large as what it is given as `sizedBy`; `Table`,
  `Timeline` and `Stat` are told by `holds` what will come. A chart has one height under its title,
  whatever it says or draws: its sentence takes two lines at most, and what is drawn takes the room
  that the sentence and the legend leave. Only opening its table makes it taller.
- **In a card the loading line stands where the empty line will**: at the same left edge and as high,
  so nothing moves when the data comes and is empty. The kit gives it that room in a `Section` with a
  box and in a `MetricCard`; a page adds none. A line of the head whose words are awaited keeps its
  room in a `Held`.
- **Content outlasts its states.** What a reader set in it (a tab, a sort, a page, a half-typed range)
  is still there after it was loading or stale, when one `Content` draws it in each of these states.
- **The focus has one ring**, of `focus-ring` and `focus-offset`. Where a box cuts what passes its
  edge, as a table does, the same ring is drawn inside. The page area is the one exception: the
  frame puts the focus there when a new page is shown, so that the keyboard goes on from its top,
  and draws no ring around the whole of it then; it draws the ring, inside, for who came by
  **Skip to the page**.
- **A row of tabs is one stop for the keyboard**: Tab comes to the tab that is shown, and the arrow
  keys, Home and End go from one to the next, to one that is off too, where its tooltip says "Not
  built yet". Tab alone never comes to a tab that is off (`roving.ts`, used by `StateTabs` and the
  side tabs of `Record`; the `Tabs` of a page do the same).
- `data-force="hover"`, `"pressed"` or `"focus"` on an element draws every component in it in that
  state. It is for the workbench and the tests only.

### Layout and data

They take plain data, and each stands on the window or on a card.

| Component | What it is for | When not to use it |
| --- | --- | --- |
| `Stack` | Parts one below the other, with a gap of a step: none, small, snug, medium, large | For the lines of one text, which are one `Text` |
| `Row` | Short parts side by side, which go to a next line when they do not fit. An `Item` in it has a size: small, medium, large, or fill. With `apart` the last stands at the end | To line things up under each other: that is a `Grid` or a `Table` |
| `Grid` | Cards and statistics on equal columns; an `Item` spans one or more, and never more than there are. Cards in one row have one height | For rows of values with a heading: that is a `Table` |
| `Split` | A list beside the detail of one of its entries. The first pane has a size, the second fills | For two parts that do not depend on each other, or inside another `Split` |
| `Heading` | The name of what follows. The level is its place in the outline, the look its type style; without words nothing is drawn | To make words in a sentence large or bold |
| `Text` | A sentence, or an identifier as `code`, as it was written. With `figures` the digits of a sentence are of one width, for a number that changes in place. It is quieter as a `lead` under a title and as a `note`. A `Hint` is a short note after a small info icon, with more in its title | For Markdown an agent wrote, for a state, or for a label with its value. For a command to run: `Command`, which copies it |
| `KeyValue` | A few facts about one thing, each a label and a typed value | For the same facts of many things: a `Table`. For the one number that matters: a `Stat` |
| `Progress` | How much of a known amount is done: a bar, or a segment for each of up to 24 steps. Without a total it says that the total is not known | For something that only runs: that is a state with its word. For a share that is not on its way to be complete |
| `Link` | A place in the control room, or an `http` or `https` address, which opens in a new tab. Any other address is drawn as text and not followed. `small` in a line of small text | For something that changes anything: that is a button |
| `Stat` | One number a reader looks for first, with its unit, its change with the word up, down or unchanged, and the tasks behind it. In place of a number it can have a `name` (the one thing among several that the number is of), a `note` of one line under the value, and with `notBuilt` it is a dash, switched off, for a number of the design that nothing counts yet | For more than a handful in a view, or for a number that needs its history: a `Chart` |
| `Table` | Many things with the same typed facts. It sorts by a column's header, pages, and a row may be a link. A column is at least as wide as its header, which is never cut. Long text in a cell is cut, and a button shows all of it: it wraps in its cell, and the columns get narrower before the table scrolls sideways | For one thing (`KeyValue`), or for what happened in order (`Timeline`) |
| `Kpi` | One of the few numbers at the top of a page of measures: its label, behind a small icon what it means, the value as written, its change against the period before (an arrow, the word up or down, and a colour only where a direction is better), and one quiet line. The value may be a link to what was counted. Its height is the same with and without a value | For a number in a view that is not about measures: a `Stat` |
| `MetricCard` | A card of a page of measures: a heading, a line under it, at the end of the heading's line a choice, and a quiet foot. Inside it `Figures` (numbers side by side), `Shares` (one bar of the parts of a whole, with each part's count and share), `BarRows` (counts by name, each with a bar against the largest), `FigureTable` (a few rows of numbers, no order to choose and no pages) or `OpeningRows` (a name, its count, and behind the row a few of what was counted). `MetricNote` is one line under all cards. A link of the design that is not built is `NotBuiltWords`, dotted, with the tooltip | For many rows: a `Table`. For a number over time: a `Chart` |
| `FilterRow` | What a page of measures is narrowed by, as pills in one row (`FilterPill`: its name, a dot, what is chosen, and a menu), and at the end of the row the range. A pill that is `notBuilt` is off and says so. `Segments` is a choice of a few ways to cut one card, all of them in sight | For the filters of a list of things: the Tasks page's. For views of a page: `Tabs` |
| `LinkList` | Things that wait, each row a link: the mark of its state, its name alone, its state in words, where it stands (`place`), who or what started it (`start`, a `StartChip`), what it belongs to (`of`, left out where all belong to the same), and how long ago, with the full time as the title. After the link stands the button that acts on it, where the page gives one (`act`); a row without one has it switched off, not built yet. A long name is cut; its title is `title`, all it is known by, or the name. A long list scrolls in place. `narrow` puts what stands beside the name under it. With none it is one line of text | For things that are sorted, compared or paged: a `Table` |
| `TrendNumbers` | The two or three numbers a place leads with, each with its small line over the same days. As `bar` the label stands over its number, for the Dashboard's top bar; `slim` is that in one line at any width, for the top bar of a factory's pages: each number has the same room whatever it says, and where its place sets `--ofs-trend-short` it has the short label and neither line nor range; as `line` before it, for the last line of a card, with the range said once at the end. Pointing at one, the keyboard on it or a press says what it is. A number that is not here yet keeps its place, and one that does not exist is a word with no line (`none`) | For the numbers of a page of measures: `Kpi`. For a figure with no line: a `Stat` |
| `PageHead`, `FactLine` | The head of a page that draws its own, because it has places of its own in the top bar: the way back over the title when it is one thing, the title, what the page is about, what stands beside the title, and under them lines of small facts with a point between two, an icon before the first and a state or a kind before that (`parted` sets a point after them) | On a page whose title the frame draws: `about` and `Action` of its module |
| `WithAside` | A column of cards with narrower cards beside it (300 wide, 24 apart), which go under it where there is no room | For parts of equal weight: `Split` or `Grid` |
| `CaseList`, `CasesDone`, `KindBadge`, `CaseStatus` | Cases that each have a page, a row each in a `Section` of `rows`: a tile for its kind, its name as the link, its state in a pill of 20, a line with the kind's badge and what it is made of, a line for how it came to be and how long ago, and at the end a button of 32 that leads to the page. `CasesDone` is a card of the ones that are over, closed until it is asked for; its rows rise into place | For rows with one line: `LinkList` |
| `MeterList`, `AmountList`, `PairList` | Small lists for a card beside the page's own. A meter: what is counted as an identifier, its kind, a bar of 6 for how far it is towards a threshold with words at both ends, what follows from it and a quieter note. An amount: a label, the amount set stronger, and what kind of figure it is; one that nothing adds up keeps its place, off, with a dash. A pair: a label of 96 and what a record says, a line each in a card of its own | In the wide column: `Progress`, `Stat`, `KeyValue` |
| `EntryList` | What stands behind a thing, a row each in a `Section` of `rows`: its name, which may lead on or be an identifier, at the end of its line an identifier or a time, and a sentence or two, each with what it says of | For rows of typed facts: `Table` |
| `PullMark`, `PullTally`, `PullNamed` | A pull request wherever a page names one: its number behind a mark whose shape or corner sign, and whose colour, say one of seven states, with a card on hover and focus; its checks as a ring and a count of one width, in the colour of the worst, which lists them; and both together. What is not known is left out | For the page of one task's checks, with their steps and links: `PullChecks`, whose line has the ring and the count as `ChecksCount`. Inside another link: it stands beside it |
| `StateCounts` | How many of a thing are in each state, zeros too, so that the counts of several things line up. They stand in a line, which wraps when they do not fit, or in two `columns` in a narrow place. With `to` a count is a link to the list of what it counts. A count nobody can say is "not available", and one of a state that is `notBuilt` is a dash, switched off, with the tooltip "Not built yet" for the pointer and the keyboard. Each count has a small square in its state's colour, hollow for no state, and a hairline parts two counts | For a figure a view is about: that is a `Stat` |
| `Facts` | Short facts side by side, with a mid dot between two, or with `between` a gap (`gap`, or `wide`) and no dot; they wrap when they do not fit. A `Fact` has a label, a value that is set stronger, a `unit` after the value, and a mark when it is a state, with a ring when it is `alive`; `SlotsFact` has a pip for each of up to eight slots, filled with the accent when in use and an empty outline when free, beside the words that say how many | For facts under each other: `KeyValue` |
| `Banner` | What stops the thing a card is of, with the way to where it is put right. `fix` for something of this machine, `fail` for something that is wrong. One that leads on as a whole ends with an arrow in a place a hand can press, and is higher for it; one with a link at its end is as high as its line | For news (`Toast`), or for a fault of the control room (`ErrorNotice`) |
| `Disclosure` | A row that opens in place to say more, for what few readers need, in a dashed outline, with a note at its end | For what a person must know, or for a choice |
| `Timeline` | What happened, oldest first, each row with its time and its state's word; a row from a plugin names it. A long list scrolls in place, and a row that arrives is added at the end | For things that are compared or sorted: a `Table` |
| `Record` | The page of one thing that has a history (a task): `RecordHead` (the way back, the name with the pencil that changes it in its place (`RecordName`), its state, who started it and its ticket), `PlainPill` (a state with an edge and no fill), `NothingYet`, `QuietLine` and `Strip` (before anything happened), `SideCard` with `SideTabs`, `FactRows` and `PathList` (each step a dot in its state), `Notice` (what stopped it, over both columns, with what can be done) and `OverCard` (a form that opens under the notice). `FactName` is a fact a person copies, as a branch: one line that keeps its end, with a copy button. Two columns, which become one where there is no room. With `window` it is as high as the page area: one part in it scrolls, and the rest stays. In a low window the page scrolls, and what is written or answered stays at its bottom | For a list of things: a `Table` or a `LinkList`. For a few facts in a card of another page: `KeyValue` |
| `FollowWindow`, `ScrollWindow` | The part of a `Record` that scrolls: a list that grows at its end, which it opens at and follows. Who scrolled up stays there, and a button says how many rows came and leads to the newest. A row may hold such a window itself: while that is in sight, what arrives moves nothing. `ScrollWindow` is the same place for what does not grow at its end | For a list in a page that scrolls as a whole, or a block of text in a card |
| `RequestLine` | What a record was asked for, as one line under its name; a press opens the whole of it over what is under the line | For a list, or for what may push the rest down when it opens: `LineFold` |
| `StageList` | What happened to a record, stage by stage: `WorkedFor`, `StageRow` (a tile with the icon and the hue of the stage's kind, the name, what became of it, and with `to` the arrow `StageGo` to its page), `StageWorkers` with a `WorkerTalk` for its worker (a line that opens the conversation under itself, which can fill the page; `WorkerQuiet` where there is none), or several `WorkerRow`s (a mark and a name, all of it the link to the stage) in a `WorkersFold`, and the `AttemptLine`s of the visit, `SettledLine` (what a person settled afterwards), `StartingLine` and `StartingCard` (before the first stage), `GateLine` (a gate that was answered), `EventLine` (what belongs to no stage; one from a plugin names it), `StagesBefore` (how many stages came before those that are listed, as a row that brings them back and takes them away), `StageStrip` (the one line over a completed record). A row says one thing and takes the rest as `facts`; which visit of its stage it is stands beside the name (`StageAgain`). A line without anything to open to is switched off | For events with their times, oldest first: a `Timeline` |
| `ElapsedSection` | Where a record's time went, at the end of a card: its name, the total and a bar divided by kind, whose parts are pressed; opened, each kind with its time under Work and Waiting. `StageTime` is the bar and the kinds under a stage's row, and `Waterfall` with its `FallStrip` the stages on one time axis | For values over days or against each other: a chart |
| `Question` | What a record waits for a person to say, in the place where a message is written: the question as the largest text, a `QuestionRow` for each thing that is known (closed to one line, or plain where the line is all there is), and at the foot a `QuestionNote` and the answers, the main one last. `tone` is `ask`, `fail` for a record that failed and `stop` for one at a checkpoint. It is never higher than half of the window: the rows scroll, the question and the answers do not | For a question that blocks everything else: a `Dialog`. For what stops a record and asks nothing: `Notice` |
| `GateForm` | The form of a gate where many are listed: `AnswerCards` (one card for each answer), `GateActions` (the row at the form's end) over a quiet `Command` and a `LockedNote`. `HoldCard` is what holds a record. | For a form that is sent: the controls. The control room sends none |
| `Chart` | How numbers relate: bars, stacked bars, a line over time, a distribution. It always has a sentence and a table with the same numbers. At most five series are drawn; the table has all of them | For one or two numbers (`Stat`), or where the exact value matters more than the course (`Table`) |
| `Scatter` | Named things by two numbers: a point each in its colour on a grid whose scales come from the numbers, with its name and its two numbers beside it. A point may have the line of its likely range. A table that is not drawn has the same numbers. At most six points are drawn; the table has all | For a course over time (`Chart`), or for more than a handful of things (`Table`) |
| `Heatmap`, `HeatLegend` | A share for each pair of a row and a column, as a cell in one of five steps with its number written in it, as a percent or a decimal; a pair without a number is a dash, and a `marked` one has a `*`, which the legend under several of them explains beside the five steps. A cell may have `words` in place of the number ("3 of 3"), a row a `warn` sign, and the head a second line (`under`); `named` as `title` gives titles the wider column | For one row or one column (`Chart`, bars), or where the numbers are not shares |
| `ThingHead` | The head of a page that is of one thing: the way back, the name (`mono` for an identifier), its state beside it, or the ways to the one before and the one after (`ThingSteps`), what it is, lines of facts, and what can be done at its end | For the title of a card (`Panel`), or on a page the frame names |
| `ScoreKpi` | One of a row of numbers as the boards of Scorers and Benchmarks have them: a label with an "i" that says more, the value with its unit, a note of one line. `small` for a row of lesser ones; `notBuilt` is a dash, switched off | Where a number has a change or tasks behind it: `Stat` |
| `Panel`, `Group`, `Panels`, `PanelLines` | A card with a title, a `note` beside it, a line under it, something at the title's end and a foot; `snug` with less room, `close` where its body follows the title at once, `flush` where a table reaches its edges. A `Group` is a heading over cards, `Panels` two cards side by side (13 to 8, or even), `PanelLines` lines of a name with its numbers at the end | For a card that is a link (`LinkCard`) |
| `LinkCard` | A card that is one link as a whole, with a ring when it has the focus: a name, a value at its end, lines, and a foot under a line | For a card with a button in it: a link holds no button |
| `Trend` | One or several shares over time as lines, on a scale that begins under the lowest. With `several`: a chip for each line that takes it away, and each line's name at its end. The pointer and the arrow keys show every value of a time; a table that is not drawn has them all | For bars or a distribution (`Chart`) |
| `Rows` | A table as the boards have it: quiet headers, a row that is a link, a second line under a name, a dot of a series, a pill, and rows that open to `RowFacts`. `wide` on the window; `whole` where the second line is a sentence | For a table that sorts or pages: `Table` |
| `RunCard` | What a run found: what is recommended, facts in three columns, and one number at its end behind a line. What is not known is a dash that says why | For facts of anything else: `KeyValue` |
| `ResultCard`, `ResultLead`, `LeadRange`, `ResultFacts`, `ResultPick` | What a comparison came to: what is named first with its number and a sentence, or that nothing is; the line that shows how far a difference may go either way; six facts with a line under each; and at the side what else is named and why | For a run that names nothing by rule: `RunCard` |
| `FileText` | The text of a file as it is written, named by its path, read-only | For Markdown that should be drawn as such |
| `Choices`, `OffFilter`, `FilterSign` | A few ways to look at what is under them, one pressed: `segments` at the end of a card's title, `chips` with counts over a table. `OffFilter` is a filter the design has and the control room cannot work yet | For the states of a long list (`StateTabs`), or a filter that works (`FilterMenu`) |
| `Notice`, `FootCard` | A line with an info icon on a tint, for where what follows comes from, or with `warn` what a person should look at, on the fill of a warning; a card at the foot of a page with an icon, a sentence and a button | For what stops a thing (`Banner`) |
| `MarkPill` | Whether a thing is validated: a tick or a triangle with a word, and more of it after a dot | For the state of a task or a run (`StatusPill`) |
| `StateTabs` | The states a long list is narrowed by, side by side over it; one is shown. A state may say how many are in it (not at zero), and one that waits on a person has the yellow square before its count. The arrow keys, Home and End go from one to the next and show it at once. One that is `notBuilt` is off, with the tooltip "Not built yet", and the keyboard still reaches it. The row wraps when it is too long | For the parts of one thing: `Tabs` |
| `ListBar`, with `SearchField`, `FilterMenu`, `FilterSwitch`, `Segments` | The bar over a long list: a search that narrows as it is typed, each thing the list is narrowed or ordered by behind a button that names it and says its value, a switch for what the list also shows, and at the far end the ways to look at the list. Between the two is room for a note, which moves nothing when it comes or goes. `PageActions` holds the buttons beside the page's title, and `ListPage` sets the tabs, the bar and the list at the design's distances | For a filter in a view: `Filter`. For a choice in a form: `Select` |
| `Board` | The things of a long list as cards in columns side by side, by where each stands. A column has its name, how many are in it and room for one line; one with nothing in it folds to a strip with its name down its side. A card says what its row in `LongRows` says, with the same marks and words, and has the same card over it. The columns scroll sideways by themselves, and never the page | For things in one order, or of which each is read against the next: `LongRows` |
| `LongRows` | Any number of things, each row a link: the mark of its state (a yellow square for what waits on a person, two bars for a held one, a triangle for one under way, a clock for a queued one, a check in a circle, a cross, a dash), its name, then at the end of the row how often it was sent back, its state in words, where it stands, how it began, how far it is in the states of its factory (`StateMarks`), its cost and how long ago, the last two in columns. A row that waits on a person has a faint yellow fill. Only the rows near what is seen are in the document; the list is as high as all of them and scrolls with its page. In a narrow place what stands beside the name goes under it. A line stands under each row. While a row is pointed at or has the focus, one card for the whole list (`RowTip`) is over it, with what the page says of that row (`says`), a `NowCard` | For a few things that wait, with a button each: `LinkList`. For things compared by column: a `Table` |
| `FirstUse` | A page whose list never had anything in it: a picture of the rows that will be there, what is so, what fills the list, the ways on, and one line about what will do the work, with the mark of its state | For a list that is empty now and was not before, or that a filter emptied: `Empty` |
| `Diagram` | Cards, frames around them and lines between them, on the canvas, at places the page gives; it lays nothing out. A card has its icon on a tile, its name in as many lines as it is given, and at its end its marks, an icon or a shape with a count each: tasks there, tasks that wait on a person, ways that skip ahead, ways back. A strip in it says that a person decides. A frame has no fill, and at its head its name with a button that closes it right after. Closed, it is a card without a tile: its name, a few quiet words (`note`, beside the name or under it) and a hand when a person decides inside (`decidesInside`). A group (`drawn: "group"`) is a filled frame, or a card while it is closed, and one button in both: a press opens or closes it (`spread`, `gather`) and never chooses it. A `tag` is a few small words over a card. Every card and head is a button, called by all its marks; a mark says its words to the pointer, and the focus on the card shows them all. A line is of the path, beside it, or another way; `strong` is one of what is chosen, `pointed` the one that is pointed at, and dashed one that is taken only at a limit. Lines cannot be chosen: a list beside the drawing says what they are. A switch (`all`) has a row over it, so that it hides no card; the buttons for its size and what the page puts at its corner float | For a chart of numbers (`Chart`), or for a list (`Table`, `LinkList`) |
| `Workspace`, `Filled`, `CanvasPaper` | A canvas with a panel at its right, for a page that fills the page area (`fill`); the line over it that says since when it is stale; and the paper on the canvas where there is nothing to draw | On a page of cards |
| `Inspector` | The panel beside a canvas, about what is chosen there: a tile, the name, a line under it, the way back to what holds it, and a button that closes it. What it shows rises into place when it changes. In it: `Fold` (a list that opens in place, with its count; `FoldLater` for one that is not built yet), `PickRow` (a row that chooses something, leads to a task, or only says something), `FieldCard` (one labelled value), `Written` (a prompt, as it reads or as its source), `Finding` (something the files get wrong), `PanelNote`, `StageTile` | For a dialog, or for the detail of a row of a list: `Split` |
| `InfoNote`, `Stats`, `Part`, `WayRow`, `Answers`, `Step`, `Callout`, `WorkerCard`, `Overline`, `Chip` | The cards and rows of an `Inspector`: a note about the whole in a grey card; figures side by side (one without a value is off, "Not built yet"); a part under its label; one way of a stage with where it leads and its condition, which tells the page when it is pointed at or has the focus (`WayRow`); what a person can answer at a gate; one of the numbered ways out of a stage (`Step`); what a gate is, or that a task waits at it (`CalloutLink` leads to it; `RowEnd` ends a row that leads on, with how many wait); a worker with what it runs on | Outside an `Inspector`: `Card`, `Kpi`, `Callout` of the page kit |
| `CanvasNotice`, `NoticeCard`, `NoticeFinding`, `NoticeRows` | On the canvas in place of a drawing that cannot be made: what happened, in the middle, with its buttons, and under it cards of what is wrong | Where there is a drawing (`Finding` in the panel), or for an empty list (`EmptyState`) |
| `IconField` | The icon of one thing as a field of the panel: the icon on its tile, what the icon and the tint are called, a quiet line that says where the choice comes from, and at the end a button. A stage's tile, its box in the drawing and its row in a list take, beside the four hues of the design's stages, the six tints of a tile (`tile-teal` … `tile-rose`) when a factory chose one. |
| `ChoiceFilter`, `RangeFilter` | What a reader narrows the tables and charts of the same view by: one of a few options, or two bounds. The view holds the value | For a setting that is kept, or for something that reaches beyond the view |
| `Composer` | Where a person writes what a task should do: a box for the text whose edge says that the focus is in it, with a row of small controls under the text (`RequestTool`, `RequestPick`, `RequestSend`), the marks of what was added over it (`RequestMark`), and `Suggestions` under it. `Stage` puts it in a column in the middle of a page, under a title, over a drawing of a factory. A control that is `off` keeps its place and the focus and says "Not built yet" | For a field of a form: that is a `TextArea`. More than once on a page |

Rules they share:

- **A value that is missing is not a zero.** A cell shows a dash and says "not recorded" to a screen
  reader; a chart leaves a gap.
- **The data names a state by its tone** (`contributions.md`): good is drawn with the mark of ok, bad
  with that of fail, pending of run, warning of warn, neutral of no state. Without a word the name of
  the tone is shown.
- **Series are told apart twice**, by colour and by a pattern (bars) or a dash (lines), in the same
  order everywhere.
- **What moves:** a hover, a selection and the fill of `Progress` take `duration-hover`, the values
  of a chart under the pointer `duration-popup`, the first drawing of a chart `duration-view`. A
  press and a change of state take no time.

### Controls

| Component | What it is for | When not to use it |
| --- | --- | --- |
| `Button` | Something a person does. `primary` is the one main action of a view or a dialog, `secondary` any other, `ghost` one that should stay quiet beside them, `link` one in a line of text on the window or a card. `dense` in a bar, `small` in a card or a row, `large` beside the title of a page, `row` (32 high) at the end of a row of a card. Give `loading` (false, then true) when its work takes time: its width holds and a second click is refused. With `aria-pressed` it stays on until the next press | To go to another page: that is a link. Two primaries side by side |
| `ButtonLink` | The way from a card to a page, with the look of a button | In a sentence or a line of text: `Link` |
| `NotBuiltYet` | A button of the design for what the control room cannot do yet, at its place. It is off, takes the focus, and its tooltip says "Not built yet" | Where there is a command to copy: a `Button` that opens a `Popover` with it |
| `IconButton` | An action whose icon everybody knows, where a label has no room. Its `label` is its name | When the icon needs explaining: use a `Button` with the word |
| `TextField`, `TextArea` | Text a person types: one line, or several. The hint says what to type, the error what is wrong and how to put it right | For one of a few known values: `RadioGroup` or `Select` |
| `Select` | One of several known values in a form, in the browser's own list. A value that cannot be chosen stays in the list, off, with why after its name. With `off` the whole control is off: it takes the focus, and its tooltip says why | For two to five values that should all be seen: `RadioGroup`. For something done at once: `Menu` |
| `Switch` | A setting that takes effect at once | In a form that is sent later: `Checkbox` |
| `Checkbox` | Yes or no in a form, or several of a list | For something that takes effect at once: `Switch` |
| `RadioGroup` | One of two to five values, all of them seen | For on and off: `Switch` |
| `OptionCards` | One of a few choices that each need a sentence to be understood | When the labels say enough: `RadioGroup` |
| `Tabs` | Views of one thing, one of them shown. `underline` for the parts of a page, `pill` for ways to look at the same data, `segments` for a few choices of one width that fill their place, the chosen one raised: the answers to one thing. A tab that is off says why with `hint`, as a tooltip and to a screen reader. A tab may say how many its view holds (`count`), quiet after its name. The arrow keys move and show at once. A label is one line, cut when it is long, with the whole of it as its title; the row scrolls sideways | For steps in an order, for going to another page, or to set a value |
| `StatusPill` | A state (ok, fail, run, warn, merge, held) with its word. `live` only while something is happening now. `detail` is more of it, as its title. `bare` is the word without the mark, in a row that begins with it; `mark="dot"` is a dot in the colour of the state, round and for `warn` square, where the design has one for every state | For a word that is no state: `Badge`. In a cell or a list of values, whose own type for a state draws the mark and the word without a box |
| `Badge` | A short word about a thing, such as "Draft"; `mono` for an identifier, such as the name of a stage | For a state, or for anything that can be clicked |
| `CountPill` | How many, beside the name of what is counted. With `most` a higher number is written as `99+`. It holds the width of three digits, so that a count that grows moves nothing; beside the heading of a `Section` it is as wide as its figure | For a figure a view is about: that is a `Stat` |
| `SourcePill` | Where a thing came from: a plugin, a forge | For the state of that source |
| `Chip` | A fact of a thing as an identifier with square corners; `detail` is its title | For a state (`StatusPill`), for a stage (`Badge` with `mono`), or for who started a thing (`StartChip`) |
| `StartChip`, `StartName`, `StarterChip` | Who or what started a thing: the mark of a person, an agent or an automation, and a short name; the whole of it is the title. The chip among the facts of a row, the name in a line of text. `StarterChip` is the name alone beside the state of the one thing a page shows, whole however long, with how on hover, focus and a press. A screen reader hears the kind before the name | For who did something later: words |
| `NowCard`, `NowLine` | What happens in a thing at this moment: the mark and the word of its state and how long it has lasted, what happens, and who does it. The card has one width, is as high as the lines it has, and is filled only where the thing waits on the reader; the line is the same words without who, in a row that has its name already, and the page gives it only the state and its time where the rest is in the row's card. What is not known is left out | For a state alone: a `StatusPill`. For a few words on a control: a `Tooltip` |
| `Tile` | An icon on a tinted tile, before the name of one thing among several; `tintOf` chooses one of the six hues from the thing's id, as a factory's icon in the sidebar does, so it keeps its hue | To say anything: a tint is never the only way to tell two things apart, the name is |
| `AgentMark`, `ModelMark`, `AgentBox` | Before the name of an agent or a model, in its line: the mark of its owner, or a plain tile with two letters. `AgentBox` is the same in a box, before a row | Without the name beside it: a mark is hidden from a screen reader. Where a harness's name has no room, `AgentAlone` is its mark, which says the name |
| `ModelLine`, `ModelWords` | A model with its mark, by its everyday name; a line of words in which each model is called by that name. The id is the title | A file that is shown or a command that is copied: the id stays there |
| `NavLink`, `NavButton`, `NavOff` | A row of a sidebar: an icon, its words, and at its end a count or a mark. The link leads to a page and marks where the reader is, the button does something, and `NavOff` is a row of what is not built: greyed, no link, with a tooltip that says why. As a `rail` only the icon has room, and the words are a tooltip; a link with `waiting` then has the number on the corner of its icon. A link with `beside` has a button of its own at the end of its row: a press anywhere else on the row is one on the link. A link with `keys` says its shortcut after its words, in its tooltip. `Icon` draws the design's icons, at `size` `small` or `micro` and with the `fine` line of a sidebar | Outside a sidebar: `Link` or `Button` |
| `Menu` | One of several things to be at, behind the button that says which it is now. Choosing one is done at once | In a form, or for a value that is sent later: `RadioGroup` |
| `Tooltip` | A few words more about a control, on hover and on focus: over it, or beside it (`side="right"`) for one of a column. `within` names where it is drawn, for a control in a list that may hold only its own kind. With `facts` it is a small card of labels with their values | For anything a person must know: a finger cannot hover. For anything that can be clicked: `Popover` |
| `SaysMore`, `LineFacts` | A line that says one thing, with everything else known of it in a card: each fact a label with its value, never values with dots between them. The card is there on hover, on focus and after a press. `LineFacts` is the list alone, under a line that is open. A line that is a control of its own takes `facts` instead (`LineFold`, `StageRow`, `GateLine`) | For what a person must know to act: say it on the line |
| `Popover` | A little content or a few controls that belong to one button, with the page still in use | For a decision that must be made first: `Dialog` |
| `StatesPill`, `StateLines`, `StateMarks` (`states.tsx`) | How far a record is in the states its own factory names, by one mark for each: as a pill whose press lists them in a `ListPopover`, as the lines of that list, and as small marks with the name of the last one reached in a row of `LongRows`. A mark is that of `StateMark`, and never alone: the name stands beside it, or the group of the marks has a label with every name and how it stands. `RoundCards` with `WhyRow` hold the earlier rounds and why the last began | For the state of a thing that has only one: `StatusPill` |
| `PathGroups` | The steps of a `PathList` under the states they lead to: a row for each state, which opens its steps; the one the record is in is open | For a record without states: `PathList`, which folds what is neither first nor current |
| `ListPopover` with `PopoverRows` | A few links behind the button that counts them, with a link to the page that lists them all at the end. The arrow keys move in it; a long list scrolls inside it and a long title is cut. It may change while it is open: the focus stays in it, at the same place | For several things to choose one from in a form: `Select`. For content that is not a list of links: `Popover` |
| `Dialog` | A decision that has to be made before going on. It holds the focus, Escape closes it, and the focus returns to its button. One that no button opens (the list of the shortcuts) is given `shown`, and the focus returns to where it was | For news (`Toast`), or for content a person compares with the page |
| `Toast` | News of something that just happened, with the word of its state. It goes by itself. Five are shown at once: with more, the oldest are hidden until there is room. One with the `id` of another replaces it whole. With `inSight` its time runs only while a person can see it, also behind another window, and only the pointer or the keyboard focus on that one toast stops it. It may have one link, to where the thing itself stays | For anything that needs an answer or must not be missed: that is a gate, or an `ErrorNotice` in its place |
| `Card` | One thing among others like it; a `line` for a line or two over the full width | Around a whole page, or inside another card |
| `Section` | A named part of a page, with a heading and what belongs to all of it at the end of the heading's line. On a page of cards it is a `list` over rows, or a `thing`, one of several, with a quieter line under its name and, `before` it, its tile, a picture; `to` makes the name a link; as `rows` it has no padding of its own, a line under its head and between its children, which reach from edge to edge (what is no row stands in a `Words`); `foot` is one quiet line under all of it, or with `footLook="sentence"` a sentence that may wrap. A `group` is a heading over several cards, with no box of its own | Without a name for it: `Card`, or only space |
| `Divider` | Two groups in one box that space alone does not part; `tight` between two lines, `quiet` over the last line of a card | Between cards, or between the rows of a list |
| `Loading` | Data that is not here yet. It takes the content's own components as `sizedBy` and is exactly as large as they are | For an action that is under way: the `loading` of its button |
| `Empty` | There is data and it holds nothing. A label says what is not there; why, and what fills it, only where a person can do something about it | For data that could not be read: `Unavailable` or `ErrorNotice` |
| `Stale` | The last good data, still shown, under the time it was good | When there is no data from before: `Unavailable` |
| `Unavailable` | The source of the data does not answer, and nothing is left from before | For a fault of the control room's own: `ErrorNotice` |
| `ErrorNotice` | Something went wrong: what, and what a person can do | For one field's error: the field says it |
| `Command` | A command to run in one's own terminal, with a button that copies it. `look="quiet"` is the lower block under a form the page cannot send: the command on the fill of what is read, with a small button at the end of its first line | For something the page can do itself: `Button` |

Rules they share:

- **The states of data are complete**: `Unavailable` and `ErrorNotice` do not compile without what is
  so and what comes next.
- **What closes fades and does not move.** A popup, a dialog and a toast fade out over
  `duration-hover` and take no click from the first frame, so the page under them answers the next
  one.
- **A pressed control answers in the same frame**: its look has no transition while it is pressed.
- **A field answers a pointer with its edge**, `line-strong`, and keeps its fill: a grey fill means
  disabled. A button answers with its fill.
- **What a person typed outlives a reload**: a text input for words that take a while to write has `keep`,
  which names its draft ([a field that keeps its draft](../ui/new-task.md#a-field-that-keeps-its-draft)).
- **A run's word is in ink** and its colour is on the mark beside it: the colour is too light to be
  read as text.
- **The arrow of what opens in place points right while it is closed and down while it is open**, by
  a quarter turn; one that opens a menu or a list over the page points down.
- **What can be pressed has the pointer of a hand**; a control that is off keeps the arrow.
- **A place that changes its words is as wide as the longest of them**: a button that loads, the
  copy button, the word of a switch.

## Layout

1. **The accent means interaction**, never decoration.
2. **What needs a person comes first**, as a state with its word, and looks the same wherever it
   appears.
3. **Sizes come from tokens**: rows, paddings and gaps are spacing steps, never a number in a
   component.
4. **Three starting shapes**: a list with a detail pane, a dashboard of cards, a single record.
   A page that needs another shape says why in its pull request.
5. **Depth is limited**: a view nests as far as `contributions.md` allows and rarely needs it.

*The design's own rules of composition are added with the owner's word, with the tokens.*

## The frame

Every page stands in one frame, [`app/src/shell/`](../../app/src/shell): a sidebar at the left, a top
bar, and the page area under it.

- **Sizes**: the sidebar is `size-sidebar` wide, or `size-rail` when it is collapsed; the top bar is
  `size-topbar` high, and higher where a page has something of its own in it (the Dashboard's totals) and the window is under 1220 pixels
  wide (`--ofs-bar-two`): that then stands on a second line; a row of the navigation is `size-nav-row` high, and the head of a factory `size-nav-head`. The sidebar is on
  `surface-sidebar`; the top bar and the page are on `surface-window`, with a hairline at their left
  and one under the top bar.
- **The sidebar** is the Dashboard and the buttons beside it, then what scrolls (the factories and
  the recent tasks), then who is here, over a hairline. A row at rest is `ink-quiet`; where the
  reader is, it is `ink-800` on `surface-active`. Nothing in the sidebar is blue but what runs.
- **A factory is a group**: a head that opens and closes it (`aria-expanded`), and under it, when
  it is open, the branch its files are read from and its pages, set in from its name with a rule at
  their left. The groups are an accordion: the factory the reader is in is open, a click on another
  head opens that one instead, and a click on the open head closes it. The icon of a factory is a
  tile made from its id (three to six wedges, squares or bars around a dot or a ring, in one of six
  hues on a wash of the same hue), which says nothing by itself; the dot at its corner is the
  factory's state: `status-ok` when this machine can run it, `mark-blocked` when it cannot,
  `mark-error` when its files have errors, `ink-disabled` when its state cannot be read. The same
  is said in words at the end of the head, open or closed, and on a closed head the two counts of
  its tasks come after them. An open group draws its rows at one size, whichever factory the reader is in:
  a click on a row changes the fill of the row the reader is at and moves nothing. What can be
  pressed has the pointer of a link; what is not built keeps the plain one.
- **The tasks of a factory are two counts**, always in this order: a dot in `accent` and the number
  that run in `status-run-ink`, then a square in `status-warn` and the number that wait for a person
  on `status-warn-bg`. A zero is not drawn, and there are no words but for who does not see the marks
  ("3 running, 1 waiting on you"). They stand on the Tasks row of an open group and at the end of
  the name of a closed one, never at both. On the Tasks row the number that run is a button of its
  own, on `status-run-bg` while it is pointed at or open: it opens a `ListPopover` that hangs from a
  fixed place of the row, so that a count which changes does not move the list. The count at
  Self-improvement is plain, in a bordered pill.
- **The marks of a task** in Recents are the design's: a square in `status-warn` for one that waits
  for a person, a dot in `accent` for one that runs, a cross in `mark-error` for one that failed;
  and, where the design draws none, a dot in `status-ok` for one that completed and in
  `ink-disabled` for one that is queued or cancelled. Each has its word for who does not see it.
- **What is not built yet is drawn where it will be**, as `NavOff`: it is in the order of the
  keyboard, says "Not built yet", and leads nowhere. `docs/ui.md` lists what is drawn so.
- **The page area scrolls by itself**, under a sidebar and a top bar that stay, and is a container whose height a page may take (`Record`: there one part of the page scrolls); in a low window the
  factories and the recent tasks scroll in the sidebar too. Only the width of the sidebar moves the
  page area: a count, or other words in the top bar, do not.
- **Collapsed**, the sidebar is a rail: the button that expands it, the Dashboard, and the icon of
  every factory with its dot, each with its words as a tooltip. A factory where tasks wait for a
  person has their number in `status-warn-on` on `status-warn`, on the upper right of its icon; what
  runs is not said there. Its width goes from one to the other in
  `duration-panel`, and what is in it is cut, never squeezed. The browser remembers the choice. In
  a window under 1100 pixels wide the sidebar is collapsed until it is opened there, which is not
  remembered.
- **On a phone** (a window under 640 pixels wide) the rail stays, and an opened sidebar lies over the page and
  is a rail again at the next address. The top bar says the factory over the name of the page ("Tasks"
  over the title of a task), has no numbers of a factory, and
  leaves out the version, which is in the settings. See "A window of a phone" below.
- **The top bar** says the factory and the page, or the page alone where the page is of no one
  factory. The way to a task leaves the factory out ("Tasks / its title"). On every page of a factory
  its three numbers of the last 30 days stand before the runner, in one line; the way to the page is
  cut to make room for them, and a step that is cut is whole while it is pointed at or focused. At its right is a pill that says whether a runner is online, with a green dot in a ring
  of the same green, or a grey dot; pressed, it says more and shows the command that starts one.
  Then the runtime's version. While the page's own stream is not connected, words
  before the pill say so ("Paused since 10:42 · retrying", "Never connected · retrying"), and the
  pill and the version stay where they are; live, the bar says nothing of it.
- **A gate that opens while the page is open** is one toast with the name of its task and a link to
  it; several that open together are one toast with their number and a link to the Inbox. There is never
  more than one: a newer one takes its place. It goes after a person could see it for six seconds
  (while the pointer or the keyboard focus is on it, and in a tab that is not visible, the time stands
  still; behind another window it runs), and at once when none of its gates is open any more. What
  stays is the count in the sidebar.
- **A page that cannot be loaded** is its title, one sentence that says what happened, and one button,
  "Reload" (`CannotLoad` of `page-missing.tsx`): no badge, no command, and nothing a person would
  have to do to the server.
- **It acts in one thing**: the pill of the runner starts and stops it. For the rest, and for a reader
  who may not, it shows the command (`ofs start`).

**The pages of a factory are one list**, `navigation()` in
[`navigation.ts`](../../app/src/shell/navigation.ts), in the order of the design. An item has an id,
a label, an icon and, where something waits there, a count, which is `99+` over 99. An item without
an address is not built yet. A page of the runtime is a line of `OWN_PAGES`, its id in `PAGES` of
`address.ts`, a line of the list in `navigation.ts`, and an icon in the kit. A plugin's view that
attaches to `page` is an item before Factory definition, by id, from `pluginPages` of the shell's
services, with a mark that says which plugin it is from; the pages that a factory's plugins gave are added
to the list of that factory, and only while the reader is in it (`usePluginPages`). What the sidebar says of each factory is put together in
[`groups.ts`](../../app/src/shell/groups.ts).

**The data of the frame** is read through one module, [`reads.ts`](../../app/src/data/reads.ts),
which knows the addresses of the API it reads; a page has its own reads, built on the same `Ask`. Two
things are asked for elsewhere: the live stream, opened in `main.tsx`, and the colours of a theme, read in
`theme/theme.ts`. A query names in `meta.follows` the changes that make it stale, each a factory and a
kind. A message of the live stream marks `tasks`, `task:<id>`, `gates`, `proposals`, `polls` or `plugins`
(`live.ts`). A factory that became readable marks everything (`stale.ts`), and so does a stream that begins
after the page has read: one that came back, or one that was late. The first reads of a page wait for the
stream to begin, so they are made once (`firstReads`); when it fails or has not begun within a second they
go without it, and are made again once it is there. A
query may also follow `plugin:<id>`, but no message names one plugin, so only what marks everything
refreshes it. No event tells that a runner died or a proposal was made, so the runner is also asked
for every 30 seconds and the proposals every minute. The frame's own reads are `/api/frame` (the
version, who is here, the tasks that changed last), `/api/frame/proposals` (how many proposals of
the factory await an answer) and `/api/frame/factories` (the branch and the state of each factory).
All are asked for only once the overview has answered. The three numbers (`/api/headlines`) come last: when
no read of the page is without its first answer (`after-page.ts`). The last loads every factory's files, so it
is asked for again only when the stream connects again or a factory becomes readable, and otherwise every five minutes.

### A window of a phone

Every page reads at 390 x 844. A part says itself what it does there, at the end of its own
stylesheet, in one `@container style(--ofs-phone: 1)`. The token is set under 640 pixels, in
`component.css`, and nowhere else, so over that width nothing of it applies and a wide layout cannot
change by it. A browser without style queries draws the wide layout. In it:

- a name, a title and a line of words are whole: they take the lines they need;
- what stands beside a name (a state, a cost, a button) goes under it, and begins where the name does;
- the parts of a `Grid` stand one under the other;
- facts in a line are parted by their gap alone, as a dot would begin a line;
- what cannot be narrower (a table of many columns, a file, the drawing of the Blueprint) scrolls in
  its own box, and never the page.

`test/browser/next/phone-width.test.ts` holds this for every page. A page that is added has its most
crowded state in the list there.

### Adding a page

A page is one folder, `app/src/pages/<page id>/`, and files of its own beside it. It adds no line to
any list: what the folder holds is found, so two branches that each build a page do not meet in a
file. The Dashboard ([`dashboard/`](../../app/src/pages/dashboard)) is the example.

The folder has:

- **its entry**, `page.ts`, which exports `PAGE`: the page's id (the folder's name) and `load`, which
  imports the page's code when it is first opened. It imports nothing else, because the entry is in
  the code every page starts with. A page without an entry says that it is not built yet.
  What the frame must know before the code is there is said here too: `places: true` for a page
  whose address has parts of its own (Self-improvement), and `bare: true` for a page whose design has
  its own title in the middle of it (New task): the frame then draws no title, and the page draws
  the one `h1` itself.
  The page of one thing of a list (a task) is a page of its own, in a folder of its own: its entry
  has the list's id and says `of` what it is (`id: "tasks", of: "task"`), and its states and its
  documents go by the folder's name.
- **the component**, in a module that exports it as `Page`. It gets the factory of the address, and the
  task and the event where the address names them; it takes the rest from `useServices()`. The frame
  draws the title over it, and with the title what the module may export besides: `about`, a line under
  it (`About`, a component, where the line depends on what the page reads), and `Action`, what stands
  beside it. `Top` is what the page has in the top bar, before the runner. It may also export `crumbs(props)`: the steps after the
  factory in the top bar (`{ label, to? }` each, the last where the reader is and the window's title), in place of the
  name the frame has for the page. The frame calls it at every drawing of the page, never under a
  condition, so it may read what the page reads, as a hook does. `LiveFact` of the frame says in a page whether it is live.
  A module that exports `fill` as true takes the whole page area, as the Blueprint does for its
  canvas: the frame then draws no title over it and gives it no padding. One that exports `crumbs`
  says where the reader is in the top bar, and draws its own head.
- **its reads**, `reads.ts`: a schema with the fields it uses, and queries that take `Ask`, name in
  `meta.follows` what makes them stale, and do not ask again by time. What the overview has is
  selected from `overviewAnswer`, so the page and the frame ask once and show the same moment.
- **its made-up answers**, for each state it can be in, and `<page id>.bench.ts`, which exports the
  states as `BENCH`: the made-up server answers for them, and the workbench lists them under the
  page's name. A state of a deeper address, such as a task's, gives it in `at`.
- **its tests.**

**What a page branch changes**, and nothing else:

| Files | What they are |
| --- | --- |
| `app/src/pages/<page id>/` | The page, as above |
| `app/src/kit/<part>.tsx`, `.css`, `.bench.tsx`, `.test.tsx` | A part the kit lacks, as new files. `<part>.bench.tsx` exports `SECTIONS`, its sections of the workbench: no list names them, and one without an `order` stands after those that have one, by its id |
| `app/src/styles/tokens/parts/<part>.css` | The sizes, paddings and shadows of that part alone, which its stylesheet imports. Only that stylesheet may name them. A page has no stylesheet, and so no tokens, of its own |
| `test/browser/next/sections-<page id>.ts` | What the workbench must draw of the page and of its parts, written out by name and exported as `SECTIONS` |
| `test/browser/next/<page id>*.test.ts`, `<page id>-support.ts` | Its tests in a browser |
| `docs/ui/<page id>.md`, `docs/decisions/<page id>.md` | What the page shows, with the parts it brought to the kit, and what was decided for it |
| `src/ui/server/api/<name>.ts`, `test/ui/<name>.test.ts` | A route it reads, where the server has none yet |

A test fails when a folder under `app/src/pages/` has no entry, no states or no document, and when
one of the files that find them names a page (`app/src/pages/registry.test.tsx`,
`test/docs.test.ts`).

**What is shared**, and so goes to main by itself in a small change before the page that needs
it: these are files every page reads, and two branches that change one must merge.

- an icon (`app/src/kit/icon.tsx`). The names of the icons are a type that the kit, the navigation
  and the pages check their icons against, so they stay one list;
- a colour (`semantic.css`, `primitives.css`, `app/src/theme/pairs.ts`,
  `src/app/server/colour-tokens.ts`): the colours are what a theme may set, and the server knows
  each by name;
- a step of a scale that the workbench draws (a radius, a shadow or a size of `component.css`, with
  its line in `app/src/workbench/scales.tsx`);
- a change to a part the kit has, or to the frame: a new thing the frame does for a page
  (`app/src/shell/page.tsx`, `app/src/pages/registry.ts`) is rare, and is decided with the owner;
- a field of an answer that another page reads too (`src/ui/server/api-types.ts`).

**What a page must not touch**: the frame (`app/src/shell/`), the shared reads (`app/src/data/`),
another page's folder, and the files above that find the pages. It uses the kit and writes no size
and no colour of its own; what the kit lacks is added to the kit, with its state on the workbench. It
reads with a GET, and what it changes goes through the acting routes alone
([Acting from the page](../ui.md#acting-from-the-page)). Its id, its label and its icon are already in the navigation.

## Behaviour

- A view updates when its data changes, without a reload.
- Every view draws five states: loading, empty, stale, unavailable, error.
- Everything a pointer can do, the keyboard can do, and focus is always visible.
- Light and dark are both designed; neither is the other inverted.

## How a change is checked

The workbench draws every component in every state and every theme, and draws a plugin's
views from their files. A new page or view is reviewed there, against this document. So far it draws
the tokens (`/workbench` of `ofs ui`) and the components listed above, each at
`/workbench?section=<id>`, with a link to each at the top. `/workbench?section=views` draws the view
files of [`app/src/view/fixtures/`](../../app/src/view/fixtures), each whole and as its summary, in
every state; it is built with the page, so a file put there shows after a build.
`/workbench?section=shell` lists the states of the frame. Each is a page of its own,
`/workbench/shell?state=<id>`, over a made-up server (`app/src/shell/seed.ts`) that the tests use too,
with buttons that open gates and break the stream. A page that is built has a section of its own
(`?section=dashboard`), and its states are at `/workbench/shell?state=<page id>/<id>`. A component's section is a file beside it,
`<component>.bench.tsx`, which exports it in `SECTIONS`; `app/src/workbench/sections.ts` finds every such file.
