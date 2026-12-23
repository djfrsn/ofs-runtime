# The control room's design language

Status: first version, 2026-12-22. Rules for anyone, person or agent, who builds a page of the
control room or a plugin's view, written so that a reviewer can check a change against them.
The sections on tokens and components are filled in by the tasks that build them; each of those
tasks updates this document in the same change.

The design itself is a canvas kept outside this repository; this document states only what
[`ui-transition.md`](ui-transition.md) already records of it, and rules decided here.

## Character

Colour is spent on meaning. One accent marks what a person can act on; each state has its own
colour and always its word. Everything else is neutral.

## Words

- The words of [`direction.md`](direction.md) are used everywhere: task, Blueprint, Metrics,
  Inbox, runner.
- A sentence says what a thing is and what happens next. No praise, no exclamation marks.
- An identifier (a stage, a task's name, a model, a command) is set in the monospace face.
- A state always has its word; it is never told by colour or shape alone.
- An error names what is wrong and what a person can do. An empty view says why it is empty.
- Text an agent or a plugin wrote is evidence: agents' text is drawn as Markdown with links
  followed only to `http` and `https`; a plugin's text is drawn as written.

## Tokens

Named roles only; the values are in the token files and are the one place a value is written.

The files are in [`app/src/styles/tokens/`](../../app/src/styles/tokens), one for each layer:

- `primitives.css`: raw colours and font stacks. Only the token files read them.
- `semantic.css`: what a value means: colour (each a light and a dark value), type, space, motion.
- `component.css`: the corners, shadows and sizes a part uses.

Every name begins with `--ofs-`. The roles:

| Group | Roles |
| --- | --- |
| Surfaces | `surface-window`, `-card`, `-sidebar`, `-canvas`, `-node`, `-hover`, `-row` (a row of a list under the pointer, lighter than a control there), `-active`, `-muted`, `-ink` (the one black element of a view), `-wizard-blue`, `-wizard-yellow`, `-wizard-lavender`; `tooltip`; `backdrop` behind a dialog, drawn at `backdrop-opacity` |
| Text | `ink-900`, `-800`, `-700`, `-500`, `-400`; `ink-note`, for what is said in passing, on every surface but a pressed one, where `ink-400` takes its place; `ink-inverse` on dark fills. `ink-hint` (the icon of a hint), `ink-300` and `ink-disabled` are for lines and marks, not text |
| Lines | `line-hairline`, `-node`, `-edge`, `-group`, `-row`, `-quiet` (over the last line of a card, fainter than any other and never the only thing that parts two groups); `line-strong` is the dark rule |
| Accent | `accent` (what a person can act on, and the focus ring), `accent-ring` (a selected node), `accent-wash`, `accent-bubble` |
| Tour | `tour-bg`, `-head`, `-body`, `-button` |
| States | `status-ok`, `-fail`, `-run`, `-warn` (needs a person), `-merge`, `-held`, `-fix` (something of this machine to put right); `status-ok-bg`, `-fail-bg`, `-warn-bg`, `-held-bg`, `-fix-bg`; `status-ok-ink`, `-warn-ink` and `-fail-ink` for text on them, and for a mark where the state's own colour is too light; `status-ok-ring`, the faint ring around the mark of something alive; for the mark at the start of a row, `status-fail-mark` (the cross) and `status-held-tile`, `-held-line` and `-held-ink` (the tile, its edge and the lock on it) |
| Banners | `banner-fix-bg`, `-ink` and `-mark`, and `banner-fail-bg`, `-ink`, `-mark` and `-link`: the fill of a `Banner`, its words, its icon, and the link at the end of one that says something is wrong |
| Counts | `count-line` (the edge of the hollow square of what is queued), `count-blocked`, `count-held`, `count-fail`: the squares of `StateCounts` that have no state colour of their own. Beside a label, never alone |
| Tiles | `tile-1` to `tile-6`, each with a `-wash`: the icon and the fill of the tile before a thing's name. Decorative: a tint tells one thing from the next and says nothing by itself |
| Stage hues | `stage-triage`, `-spec`, `-implement`, `-security`, each with a `-wash`; `stage-neutral`. Decorative, never the only carrier of meaning |
| Charts | `chart-purple`, `-green`, `-blue`, `-orange`, `-pink`, with shape as the second channel; `heat-1` to `heat-5`, with a number in each cell |
| Code | `code-line-number`, `-key`, `-value`, `-string`, `-highlight` |
| Type | `font-sans` for sentences, `font-mono` for identifiers. Styles, as `text-<style>` with its `-size`, `-line`, `-weight` and `-tracking`: `display`, `page-title`, `section-title`, `kpi-value`, `group-title` (over the cards of one kind), `card-title`, `box-title` (over the rows of a card), `nav`, `body`, `lead` (under a title), `secondary`, `note` (said in passing), `label`, `micro`, `overline`, `mono-title`, `mono-id`, `mono-code`, `mono-note`, `mono-micro` |
| Numbers | `numeric-in-place`, for numbers that change in place: figures of one width |
| Lines of text | `line-single`, the font's own height, for a label of one line; `line-sentence`, for a sentence in a card that may wrap |
| Space | `space-1`, `-2`, `-3`, `-4`, `-6`, `-8`: steps of 4 pixels |
| Shape | `radius-3xs` (the square before a count), `-2xs` (a pip), `-xs` (the mark at the start of a row), `-sm`, `-md`, `-lg`, `-xl`, `-pill`; `shadow-float`, `-composer`, `-toast`, `-tour`, `-ring` (around the mark of something alive); `backdrop-opacity` |
| Sizes | `size-topbar`, `-sidebar`, `-rail` (the sidebar when it is collapsed), `-nav-row`, `-button`, `-icon-button`, `-node`, `-inspector`; of every component: `size-hit` (the least a person can press), `-icon`, `-icon-line`, `-icon-line-bold` and `-icon-line-fine` (the lines of small icons drawn as the design draws them), `-dot` (the mark of a state), `-mark` (the same at the start of a row), `-mark-place` (the place it has there), `-mark-square` and `-mark-glyph` (the square of what waits on a person, and the lock of a held one), `-tile`, `-chip`, `-pip` and `-pip-gap`, `-ring`, `-fact-gap`, `-wide-gap` and `-mono-gap` (between facts with no dot, and around the dot between two identifiers), `-count-gap`, `-dot-small` (the live dot of a note), `-hint-icon` and `-hint-gap`, `-nudge` (a banner stands this much further from the name over it), `-banner-icon`, `-row-stage` (the stage's chip in a row), `-disclosure-gap`, `-row-pill-type` (the state's words in a row of `LinkList`, a little smaller than a pill elsewhere); of the layout and the data: `size-row`, `-wait` (a row of `LinkList`), `-wait-reach` (how far its fill reaches past it), `-column-small`, `-medium`, `-large`, `-pane-small`, `-medium`, `-large`, `-list`, `-progress`, `-sparkline`, `-chart` and its parts; `chart-dash-1` to `-5`; `chart-tile-opacity`; of the controls: `size-button-dense`, `-button-small`, `-button-large`, `-switch`, `-check`, `-pill`, `-count`, `-tab` (the widest a tab may be), `-textarea`, `-popup`, `-toast`, `-dialog`; `pad-tooltip`, `pad-chip`, `pad-row-pill`, `pad-section`, `pad-box` and `pad-line` (a card of a page of cards, and one of a line or two), `pad-page`, `pad-topbar` |
| Edges | `border-width`, `border-selected` (a chosen card), `border-tab` (under the active tab), `border-mark` (the ring that marks a run); `focus-ring`, `focus-offset` |
| Motion | `duration-hover`, `-popup`, `-panel`, `-view`, `-pulse`; `ease`, `ease-pulse`; `animation-pulse` |
| A page with a long list | `status-warn-row` (the fill of a row that waits on a person; `ink-900` and `ink-note` may sit on it); `pad-state-tab`, `size-state-tab-gap`; `size-filter`, `pad-filter`, `pad-search`, `size-search`, `-search-least`, `-filter-icon`; `pad-segments`, `size-segment`, `pad-segment`, `size-segment-icon`, `shadow-segment`; `pad-page-action`, `size-page-action-gap`; `size-long-row`, `-long-row-least`, `-long-row-gap`, `-long-row-reach`, `-long-fact-gap`, `-long-name`, `-long-cost`, `-long-age`, `-long-play`; `size-list-rise`, `-list-bar-gap`; `size-first-top`, `-first-picture`, `-first-text`, `pad-first-row`, `size-first-bar` and `-1` to `-3`, `-first-end`, `shadow-picture`, `size-first-title-type`, `line-first` |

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
hold; section 7 of [`ui-transition.md`](ui-transition.md) says how themes are tested.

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

What holds for all of them:

- **A state has one mark and always its word.** The mark differs by shape as well as by colour: ok is
  a dot, fail a square, run a ring, warn a triangle, merge a diamond, held two bars, and a thin ring
  stands for no state. `StatusPill`, `Toast`, `ErrorNotice`, and a state in a cell or a line all use
  it. Only the mark of a run that is live pulses. In `StateCounts` the marks are small squares that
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
- **Content outlasts its states.** What a reader set in it (a tab, a sort, a page, a half-typed range)
  is still there after it was loading or stale, when one `Content` draws it in each of these states.
- **The focus has one ring**, of `focus-ring` and `focus-offset`. Where a box cuts what passes its
  edge, as a table does, the same ring is drawn inside.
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
| `Stat` | One number a reader looks for first, with its unit, its change with the word up, down or unchanged, and the tasks behind it | For more than a handful in a view, or for a number that needs its history: a `Chart` |
| `Table` | Many things with the same typed facts. It sorts by a column's header, pages, and a row may be a link. A column is at least as wide as its header, which is never cut. Long text in a cell is cut, and a button shows all of it: it wraps in its cell, and the columns get narrower before the table scrolls sideways | For one thing (`KeyValue`), or for what happened in order (`Timeline`) |
| `LinkList` | Things that wait, each row a link: the mark of its state, its name alone, its state in words, where it stands (`place`), how it began (`start`, a `Chip`), what it belongs to, and how long ago, with the full time as the title. After the link stands the button that will act on it, which is not built yet. A long name is cut; its title is `title`, all it is known by, or the name. A long list scrolls in place. `narrow` puts what stands beside the name under it. With none it is one line of text | For things that are sorted, compared or paged: a `Table` |
| `StateCounts` | How many of a thing are in each state, zeros too, so that the counts of several things line up. They stand in a line, which wraps when they do not fit, or in two `columns` in a narrow place. A count nobody can say is "not available", and one of a state that is `notBuilt` is a dash, switched off, with the tooltip "Not built yet". Each count has a small square in its state's colour, hollow for no state, and a hairline parts two counts | For a figure a view is about: that is a `Stat` |
| `Facts` | Short facts side by side, with a mid dot between two, or with `between` a gap (`gap`, or `wide`) and no dot; they wrap when they do not fit. A `Fact` has a label, a value that is set stronger, a `unit` after the value, and a mark when it is a state, with a ring when it is `alive`; `SlotsFact` has a pip for each of up to eight slots, filled with the accent when in use and an empty outline when free, beside the words that say how many | For facts under each other: `KeyValue` |
| `Banner` | What stops the thing a card is of, with the way to where it is put right. `fix` for something of this machine, `fail` for something that is wrong. One that leads on as a whole ends with an arrow in a place a hand can press, and is higher for it; one with a link at its end is as high as its line | For news (`Toast`), or for a fault of the control room (`ErrorNotice`) |
| `Disclosure` | A row that opens in place to say more, for what few readers need, in a dashed outline, with a note at its end | For what a person must know, or for a choice |
| `Timeline` | What happened, oldest first, each row with its time and its state's word; a row from a plugin names it. A long list scrolls in place, and a row that arrives is added at the end | For things that are compared or sorted: a `Table` |
| `Chart` | How numbers relate: bars, stacked bars, a line over time, a distribution. It always has a sentence and a table with the same numbers. At most five series are drawn; the table has all of them | For one or two numbers (`Stat`), or where the exact value matters more than the course (`Table`) |
| `StateTabs` | The states a long list is narrowed by, side by side over it; one is shown. A state may say how many are in it (not at zero), and one that waits on a person has the yellow square before its count. The arrow keys, Home and End go from one to the next and show it at once. One that is `notBuilt` is off, with the tooltip "Not built yet", and the keyboard still reaches it. The row wraps when it is too long | For the parts of one thing: `Tabs` |
| `ListBar`, with `SearchField`, `FilterMenu`, `Segments` | The bar over a long list: a search that narrows as it is typed, each thing the list is narrowed or ordered by behind a button that names it and says its value, and at the far end the ways to look at the list. Between the two is room for a note, which moves nothing when it comes or goes. `PageActions` holds the buttons beside the page's title, and `ListPage` sets the tabs, the bar and the list at the design's distances | For a filter in a view: `Filter`. For a choice in a form: `Select` |
| `LongRows` | Any number of things, each row a link: the mark of its state (a yellow square for what waits on a person, two bars for a held one, a triangle for one under way, a clock for a queued one, a check, a cross, a dash), its name, then at the end of the row how often it was sent back, its state in words, where it stands, how it began, its cost and how long ago, the last two in columns. A row that waits on a person has a faint yellow fill. Only the rows near what is seen are in the document; the list is as high as all of them and scrolls with its page. In a narrow place what stands beside the name goes under it | For a few things that wait, with a button each: `LinkList`. For things compared by column: a `Table` |
| `FirstUse` | A page whose list never had anything in it: a picture of the rows that will be there, what is so, what fills the list, the ways on, and one line about what will do the work, with the mark of its state | For a list that is empty now and was not before, or that a filter emptied: `Empty` |
| `ChoiceFilter`, `RangeFilter` | What a reader narrows the tables and charts of the same view by: one of a few options, or two bounds. The view holds the value | For a setting that is kept, or for something that reaches beyond the view |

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
| `Button` | Something a person does. `primary` is the one main action of a view or a dialog, `secondary` any other, `ghost` one that should stay quiet beside them, `link` one in a line of text on the window or a card. `dense` in a bar, `small` in a card or a row, `large` beside the title of a page. Give `loading` (false, then true) when its work takes time: its width holds and a second click is refused. With `aria-pressed` it stays on until the next press | To go to another page: that is a link. Two primaries side by side |
| `ButtonLink` | The way from a card to a page, with the look of a button | In a sentence or a line of text: `Link` |
| `NotBuiltYet` | A button of the design for what the control room cannot do yet, at its place. It is off, takes the focus, and its tooltip says "Not built yet" | Where there is a command to copy: a `Button` that opens a `Popover` with it |
| `IconButton` | An action whose icon everybody knows, where a label has no room. Its `label` is its name | When the icon needs explaining: use a `Button` with the word |
| `TextField`, `TextArea` | Text a person types: one line, or several. The hint says what to type, the error what is wrong and how to put it right | For one of a few known values: `RadioGroup` or `Select` |
| `Select` | One of many known values, where the list is too long to show | For two to five values, which `RadioGroup` shows at once; for on and off, which is a `Switch` |
| `Switch` | A setting that takes effect at once | In a form that is sent later: `Checkbox` |
| `Checkbox` | Yes or no in a form, or several of a list | For something that takes effect at once: `Switch` |
| `RadioGroup` | One of two to five values, all of them seen | For more values: `Select` |
| `OptionCards` | One of a few choices that each need a sentence to be understood | When the labels say enough: `RadioGroup` |
| `Tabs` | Views of one thing, one of them shown. `underline` for the parts of a page, `pill` for ways to look at the same data. The arrow keys move and show at once. A label is one line, cut when it is long, with the whole of it as its title; the row scrolls sideways | For steps in an order, for going to another page, or to set a value |
| `StatusPill` | A state (ok, fail, run, warn, merge, held) with its word. `live` only while something is happening now. `detail` is more of it, as its title. `bare` is the word without the mark, in a row that begins with it | For a word that is no state: `Badge`. In a cell or a list of values, whose own type for a state draws the mark and the word without a box |
| `Badge` | A short word about a thing, such as "Draft"; `mono` for an identifier, such as the name of a stage | For a state, or for anything that can be clicked |
| `CountPill` | How many, beside the name of what is counted. With `most` a higher number is written as `99+`. It holds the width of three digits, so that a count that grows moves nothing; beside the heading of a `Section` it is as wide as its figure | For a figure a view is about: that is a `Stat` |
| `SourcePill` | Where a thing came from: a plugin, a forge | For the state of that source |
| `Chip` | How a thing came to be, as an identifier with square corners: by hand, or the name of an automation; `detail` is its title | For a state (`StatusPill`), or for a stage (`Badge` with `mono`) |
| `Tile` | An icon on a tinted tile, before the name of one thing among several; `tintOf` chooses one of the six tints from the thing's id, so it keeps its tint | To say anything: a tint is never the only way to tell two things apart, the name is |
| `NavLink`, `NavButton` | A row of a sidebar: an icon, its words, and a count or a key at its end. The link leads to a page, the button does something. As a `rail` only the icon has room, and the words are a tooltip; a link with `waiting` then has a dot on its icon | Outside a sidebar: `Link` or `Button` |
| `Menu` | One of several things to be at, behind the button that says which it is now. Choosing one is done at once | In a form, or for a value that is sent later: `Select` |
| `CommandList` | A list over the page, to go somewhere by typing a part of its name | For a choice that is a part of the page: `Select` or `Menu` |
| `Tooltip` | A few words more about a control, on hover and on focus: over it, or beside it (`side="right"`) for one of a column | For anything a person must know: a finger cannot hover. For anything that can be clicked: `Popover` |
| `Popover` | A little content or a few controls that belong to one button, with the page still in use | For a decision that must be made first: `Dialog` |
| `Dialog` | A decision that has to be made before going on. It holds the focus, Escape closes it, and the focus returns to its button | For news (`Toast`), or for content a person compares with the page |
| `Toast` | News of something that just happened, with the word of its state. It goes by itself. Five are shown at once: with more, the oldest are hidden until there is room. One with the `id` of another replaces it whole. It may have one link, to where the thing itself stays | For anything that needs an answer or must not be missed: that is a gate, or an `ErrorNotice` in its place |
| `Card` | One thing among others like it; a `line` for a line or two over the full width | Around a whole page, or inside another card |
| `Section` | A named part of a page, with a heading and what belongs to all of it at the end of the heading's line. On a page of cards it is a `list` over rows, or a `thing`, one of several, with a quieter line under its name and, `before` it, its tile; `foot` is one quiet line under all of it, or with `footLook="sentence"` a sentence that may wrap. A `group` is a heading over several cards, with no box of its own | Without a name for it: `Card`, or only space |
| `Divider` | Two groups in one box that space alone does not part; `tight` between two lines, `quiet` over the last line of a card | Between cards, or between the rows of a list |
| `Loading` | Data that is not here yet. It takes the content's own components as `sizedBy` and is exactly as large as they are | For an action that is under way: the `loading` of its button |
| `Empty` | There is data and it holds nothing. It says why, and what fills it | For data that could not be read: `Unavailable` or `ErrorNotice` |
| `Stale` | The last good data, still shown, under the time it was good | When there is no data from before: `Unavailable` |
| `Unavailable` | The source of the data does not answer, and nothing is left from before | For a fault of the control room's own: `ErrorNotice` |
| `ErrorNotice` | Something went wrong: what, and what a person can do | For one field's error: the field says it |
| `Command` | A command to run in one's own terminal, with a button that copies it | For something the page can do itself: `Button` |

Rules they share:

- **The states of data are complete**: `Empty`, `Unavailable` and `ErrorNotice` do not compile
  without what is so and what comes next.
- **What closes fades and does not move.** A popup, a dialog and a toast fade out over
  `duration-hover` and take no click from the first frame, so the page under them answers the next
  one.
- **A pressed control answers in the same frame**: its look has no transition while it is pressed.
- **A field answers a pointer with its edge**, `line-strong`, and keeps its fill: a grey fill means
  disabled. A button answers with its fill.
- **A run's word is in ink** and its colour is on the mark beside it: the colour is too light to be
  read as text.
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
  `size-topbar` high; a row of the navigation is `size-nav-row` high. The sidebar is on
  `surface-sidebar`, the top bar on `surface-window` with a hairline under it.
- **The page area scrolls by itself**, under a sidebar and a top bar that stay; in a low window the
  navigation scrolls in the sidebar too. Only the width of the sidebar moves the page area: a count,
  or other words of the runner or the badge, do not.
- **Collapsed**, the sidebar shows the icons, each at the place it had, with its words as a tooltip.
  An item whose count is above zero has a dot in `status-warn-ink` on the upper right of its icon. The dot
  says only that something waits; how many is in the tooltip, and is read to who does not see it.
  The browser remembers the choice. In a window under 1100 pixels wide the sidebar is collapsed until
  it is opened there, which is not remembered.
- **The top bar** says the factory and the page, whether a runner is alive and how many of its slots
  are in use, and whether the page is live: "Live · updated just now", "Paused since 10:42 ·
  retrying", or "Never connected · retrying". The badge is about the page's own stream, not the runner.
- **A gate that opens while the page is open** is one toast with the name of its task and a link to
  it; several that open together are one toast with their number and a link to the Inbox.
- **It only reads.** Where a person would act, it shows the command (`ofs start`).

**The navigation is one list**, `navigation()` in
[`navigation.ts`](../../app/src/shell/navigation.ts). The sidebar and the search are both drawn from
it. An item has an id, a label, an icon, an address and, where something waits there, a count, which
is `99+` over 99. The counts are those of the factory in the address. A page of the runtime is a line
of `OWN_PAGES`, its id in `PAGES` of `address.ts`, and an icon in the kit. A plugin's view that
attaches to `page` is an item after them, by id, from `pluginPages` of the shell's services; nothing
fills that list until there is a plugin host.

**The data of the frame** is read through one module, [`reads.ts`](../../app/src/data/reads.ts),
which knows the addresses of the API it reads; a page has its own reads, built on the same `Ask`. Two
things are asked for elsewhere: the live stream, opened in `main.tsx`, and the colours of a theme, read in
`theme/theme.ts`. A query names in `meta.follows` the changes that make it stale, each a factory and a
kind. A message of the live stream marks `tasks`, `task:<id>`, `gates`, `proposals` or `polls`
(`live.ts`), and a new connection or a factory that became readable marks everything (`stale.ts`). A
query may also follow `plugin:<id>`, but no message names a plugin yet, so only what marks everything
refreshes it. No event tells that a runner died or a proposal was made, so the runner is also asked
for every 30 seconds and the proposals every minute.

### Adding a page

A page is one folder, `app/src/pages/<page id>/`, and one entry in each of three lists. The Dashboard
([`dashboard/`](../../app/src/pages/dashboard)) is the example.

The folder has:

- **the component**, in a module that exports it as `Page`. It gets the factory of the address, and the
  task and the event where the address names them; it takes the rest from `useServices()`. The frame
  draws the title over it, and with the title what the module may export besides: `about`, a line under
  it, and `Action`, what stands beside it. `LiveFact` of the frame says in a page whether it is live.
- **its reads**, `reads.ts`: a schema with the fields it uses, and queries that take `Ask`, name in
  `meta.follows` what makes them stale, and do not ask again by time. What the overview has is
  selected from `overviewAnswer`, so the page and the frame ask once and show the same moment.
- **its made-up answers**, for each state it can be in, and `<page id>.bench.ts`, which names the
  states. A state of a deeper address, such as a task's, gives it in `at`.
- **its tests.**

The entries, each added at the end:

| File | What the entry does |
| --- | --- |
| `app/src/pages/registry.ts` | The page is drawn at its address. Its code is loaded when it is first opened. A page without a line says that it is not built yet |
| `app/src/pages/benches.ts` | The made-up server answers for it, and the workbench lists its states |
| `test/browser/next/sections.ts` | The browser test of the workbench expects those states, written out by name |

**What a page must not touch**: the frame (`app/src/shell/`), the shared reads (`app/src/data/`),
another page's folder, and the lines of other pages. It uses the kit and writes no size and no colour
of its own; what the kit lacks is added to the kit, with its state on the workbench. It sends no request
but a GET. Its id, its label and its icon are already in the navigation.

## Behaviour

- A view updates when its data changes, without a reload.
- Every view draws five states: loading, empty, stale, unavailable, error.
- Everything a pointer can do, the keyboard can do, and focus is always visible.
- Light and dark are both designed; neither is the other inverted.

## How a change is checked

The workbench draws every component in every state and every theme, and draws a plugin's
views from their files. A new page or view is reviewed there, against this document. So far it draws
the tokens (`/workbench` of `ofs ui --next`) and the components listed above, each at
`/workbench?section=<id>`, with a link to each at the top. `/workbench?section=views` draws the view
files of [`app/src/view/fixtures/`](../../app/src/view/fixtures), each whole and as its summary, in
every state; it is built with the page, so a file put there shows after a build.
`/workbench?section=shell` lists the states of the frame. Each is a page of its own,
`/workbench/shell?state=<id>`, over a made-up server (`app/src/shell/seed.ts`) that the tests use too,
with buttons that open gates and break the stream. A page that is built has a section of its own
(`?section=dashboard`), and its states are at `/workbench/shell?state=<page id>/<id>`. A component's section is a file beside it,
`<component>.bench.tsx`, and one line in `app/src/workbench/sections.ts`.
