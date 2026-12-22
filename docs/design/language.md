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
| Surfaces | `surface-window`, `-card`, `-sidebar`, `-canvas`, `-node`, `-hover`, `-active`, `-muted`, `-ink` (the one black element of a view), `-wizard-blue`, `-wizard-yellow`, `-wizard-lavender`; `tooltip`; `backdrop` behind a dialog, drawn at `backdrop-opacity` |
| Text | `ink-900`, `-800`, `-700`, `-500`, `-400`; `ink-inverse` on dark fills. `ink-300` and `ink-disabled` are for lines and disabled marks, not text |
| Lines | `line-hairline`, `-node`, `-edge`, `-group`, `-row`; `line-strong` is the dark rule |
| Accent | `accent` (what a person can act on, and the focus ring), `accent-ring` (a selected node), `accent-wash`, `accent-bubble` |
| Tour | `tour-bg`, `-head`, `-body`, `-button` |
| States | `status-ok`, `-fail`, `-run`, `-warn` (needs a person), `-merge`; `status-ok-bg`, `-fail-bg`, `-warn-bg`; `status-ok-ink` and `-warn-ink` for text on them |
| Stage hues | `stage-triage`, `-spec`, `-implement`, `-security`, each with a `-wash`; `stage-neutral`. Decorative, never the only carrier of meaning |
| Charts | `chart-purple`, `-green`, `-blue`, `-orange`, `-pink`, with shape as the second channel; `heat-1` to `heat-5`, with a number in each cell |
| Code | `code-line-number`, `-key`, `-value`, `-string`, `-highlight` |
| Type | `font-sans` for sentences, `font-mono` for identifiers. Styles, as `text-<style>` with its `-size`, `-line`, `-weight` and `-tracking`: `display`, `page-title`, `section-title`, `kpi-value`, `card-title`, `nav`, `body`, `secondary`, `label`, `micro`, `overline`, `mono-title`, `mono-id`, `mono-code`, `mono-micro` |
| Numbers | `numeric-in-place`, for numbers that change in place: figures of one width |
| Space | `space-1`, `-2`, `-3`, `-4`, `-6`, `-8`: steps of 4 pixels |
| Shape | `radius-sm`, `-md`, `-lg`, `-xl`, `-pill`; `shadow-float`, `-composer`, `-toast`, `-tour`; `backdrop-opacity` |
| Sizes | `size-topbar`, `-sidebar`, `-nav-row`, `-button`, `-icon-button`, `-node`, `-inspector`; of the components: `size-row`, `-hit` (the least a person can press), `-focus`, `-mark`, `-icon`, `-column-small`, `-medium`, `-large`, `-pane-small`, `-medium`, `-large`, `-list`, `-progress`, `-sparkline`, `-chart` and its parts; `chart-dash-1` to `-5`; `chart-tile-opacity` |
| Motion | `duration-hover`, `-popup`, `-panel`, `-view`, `-pulse`; `ease`, `ease-pulse`; `animation-pulse` |

- **Which colour may sit on which surface** is the list in
  [`app/src/theme/pairs.ts`](../../app/src/theme/pairs.ts). A test computes every pair in light and
  in dark: 4.5:1 for text, 3:1 for lines, rings and large marks. A pair a page needs is added there
  first.
- **No raw colour and no primitive** outside the token files, in a stylesheet or a component:
  `npm --prefix app run lint` fails on one.
- **Sizes of text follow the reader**: they are in `rem`, and the root's size is the browser's.

A theme sets colours only. It cannot change layout, type or spacing, so no theme can break a
page and no page can break a theme. [`cli.md`](../cli.md) says what a person's own theme file may
hold; section 7 of [`ui-transition.md`](ui-transition.md) says how themes are tested.

## Motion

The control room feels like a factory: solid, sharp and reliable.

- Motion marks a change of state, and each kind has one duration: 120 ms for a hover, a fill or a
  selection (`duration-hover`), 160 ms for a popup that appears (`duration-popup`), 180 ms for a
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

They are in [`app/src/kit/`](../../app/src/kit) and take plain data. Each stands on the window or on
a card, and `/workbench?part=<id>` draws each in every state it has.

### Layout and data

| Component | What it is for | When not to use it |
| --- | --- | --- |
| `Stack` | Parts one below the other, with a gap of a step: none, small, medium, large | For the lines of one text, which are one `Text` |
| `Row` | Short parts side by side, which go to a next line when they do not fit. An `Item` in it has a size: small, medium, large, or fill | To line things up under each other: that is a `Grid` or a `Table` |
| `Grid` | Cards and statistics on equal columns; an `Item` spans one or more, and never more than there are | For rows of values with a heading: that is a `Table` |
| `Split` | A list beside the detail of one of its entries. The first pane has a size, the second fills | For two parts that do not depend on each other, or inside another `Split` |
| `Heading` | The name of what follows. The level is its place in the outline, the look its type style; without words nothing is drawn | To make words in a sentence large or bold |
| `Text` | A sentence, or a command or an identifier as `code`, as it was written | For Markdown an agent wrote, for a state, or for a label with its value |
| `KeyValue` | A few facts about one thing, each a label and a typed value | For the same facts of many things: a `Table`. For the one number that matters: a `Stat` |
| `Progress` | How much of a known amount is done: a bar, or a segment for each of up to 24 steps. Without a total it says that the total is not known | For something that only runs: that is a state with its word. For a share that is not on its way to be complete |
| `Link` | A place in the control room, or an `http` or `https` address, which opens in a new tab. Any other address is drawn as text and not followed | For something that changes anything: that is a button |
| `Stat` | One number a reader looks for first, with its unit, its change with the word up, down or unchanged, and the tasks behind it | For more than a handful in a view, or for a number that needs its history: a `Chart` |
| `Table` | Many things with the same typed facts. It sorts by a column's header, pages, and a row may be a link. Long text is cut, and a button shows all of it | For one thing (`KeyValue`), or for what happened in order (`Timeline`) |
| `Timeline` | What happened, oldest first, each row with its time and its state's word; a row from a plugin names it. A long list scrolls in place, and a row that arrives is added at the end | For things that are compared or sorted: a `Table` |
| `Chart` | How numbers relate: bars, stacked bars, a line over time, a distribution. It always has a sentence and a table with the same numbers. At most five series are drawn; the table has all of them | For one or two numbers (`Stat`), or where the exact value matters more than the course (`Table`) |
| `ChoiceFilter`, `RangeFilter` | What a reader narrows the tables and charts of the same view by: one of a few options, or two bounds. The view holds the value | For a setting that is kept, or for something that reaches beyond the view |

Rules they share:

- **Loading holds the size.** `Table`, `Timeline` and `Stat` are told by `holds` what will come. A
  chart has one height under its title, whatever it says or draws: its sentence takes two lines at
  most, and what is drawn takes the room that the sentence and the legend leave. Only opening its
  table makes it taller.
- **A value that is missing is not a zero.** A cell shows a dash and says "not recorded" to a screen
  reader; a chart leaves a gap.
- **The word is always there.** A state without a word shows the name of its tone. The mark beside it
  differs by shape as well as by colour, and only the mark of something live pulses.
- **Series are told apart twice**, by colour and by a pattern (bars) or a dash (lines), in the same
  order everywhere.
- **What moves:** a hover, a selection and the fill of `Progress` take `duration-hover`, the values
  of a chart under the pointer `duration-popup`, the first drawing of a chart `duration-view`. A
  press and a change of state take no time.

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

## Behaviour

- A view updates when its data changes, without a reload.
- Every view draws five states: loading, empty, stale, unavailable, error.
- Everything a pointer can do, the keyboard can do, and focus is always visible.
- Light and dark are both designed; neither is the other inverted.

## How a change is checked

The workbench draws every component in every state and every theme, and draws any plugin's
views from its file. A new page or view is reviewed there, against this document. So far it draws
the tokens (`/workbench` of `ofs ui --next`) and the components listed above
(`/workbench?part=<id>`); it does not yet draw a plugin's views.
