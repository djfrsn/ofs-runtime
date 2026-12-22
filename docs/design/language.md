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
| Sizes | `size-topbar`, `-sidebar`, `-nav-row`, `-button`, `-icon-button`, `-node`, `-inspector`; of the controls: `size-hit` (the least a control may measure), `-button-dense`, `-switch`, `-check`, `-dot`, `-icon`, `-pill`, `-count`, `-tab` (the widest a tab may be), `-textarea`, `-popup`, `-toast`, `-dialog`; `pad-tooltip`, `pad-section` |
| Edges | `border-width`, `border-selected` (a chosen card), `border-tab` (under the active tab); `focus-ring`, `focus-offset` |
| Motion | `duration-hover`, `-popup`, `-panel`, `-view`, `-pulse`; `ease`, `ease-pulse`; `animation-pulse` |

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

### Controls

They are in [`app/src/kit/`](../../app/src/kit), and the workbench draws each in every state.

| Component | What it is for | When not to use it |
| --- | --- | --- |
| `Button` | Something a person does. `primary` is the one main action of a view or a dialog, `secondary` any other, `ghost` one that should stay quiet beside them. `dense` in a bar. Give `loading` (false, then true) when its work takes time: its width holds and a second click is refused | To go to another page: that is a link. Two primaries side by side |
| `IconButton` | An action whose icon everybody knows, where a label has no room. Its `label` is its name | When the icon needs explaining: use a `Button` with the word |
| `TextField`, `TextArea` | Text a person types: one line, or several. The hint says what to type, the error what is wrong and how to put it right | For one of a few known values: `RadioGroup` or `Select` |
| `Select` | One of many known values, where the list is too long to show | For two to five values, which `RadioGroup` shows at once; for on and off, which is a `Switch` |
| `Switch` | A setting that takes effect at once | In a form that is sent later: `Checkbox` |
| `Checkbox` | Yes or no in a form, or several of a list | For something that takes effect at once: `Switch` |
| `RadioGroup` | One of two to five values, all of them seen | For more values: `Select` |
| `OptionCards` | One of a few choices that each need a sentence to be understood | When the labels say enough: `RadioGroup` |
| `Tabs` | Views of one thing, one of them shown. `underline` for the parts of a page, `pill` for ways to look at the same data. The arrow keys move and show at once. A label is one line, cut when it is long, with the whole of it as its title; the row scrolls sideways | For steps in an order, for going to another page, or to set a value |
| `StatusPill` | A state (ok, fail, run, warn, merge) with its word. `live` only while something is happening now | For a word that is no state: `Badge` |
| `Badge` | A short word about a thing, such as "Draft" | For a state, or for anything that can be clicked |
| `CountPill` | How many, beside the name of what is counted | For a figure a view is about: that is a statistic |
| `SourcePill` | Where a thing came from: a plugin, a forge | For the state of that source |
| `Tooltip` | A few words more about a control, on hover and on focus | For anything a person must know: a finger cannot hover. For anything that can be clicked: `Popover` |
| `Popover` | A little content or a few controls that belong to one button, with the page still in use | For a decision that must be made first: `Dialog` |
| `Dialog` | A decision that has to be made before going on. It holds the focus, Escape closes it, and the focus returns to its button | For news (`Toast`), or for content a person compares with the page |
| `Toast` | News of something that just happened, with the word of its state. It goes by itself. Five are shown at once: with more, the oldest are hidden until there is room. One with the `id` of another replaces it whole | For anything that needs an answer or must not be missed: that is a gate, or an `ErrorNotice` in its place |
| `Card` | One thing among others like it | Around a whole page, or inside another card |
| `Section` | A named part of a page, with a heading and at most one control for all of it | Without a name for it: `Card`, or only space |
| `Divider` | Two groups in one box that space alone does not part | Between cards, or between the rows of a list |
| `Loading` | Data that is not here yet. It takes the content's own components as `sizedBy` and is exactly as large as they are | For an action that is under way: the `loading` of its button |
| `Empty` | There is data and it holds nothing. It says why, and what fills it | For data that could not be read: `Unavailable` or `ErrorNotice` |
| `Stale` | The last good data, still shown, under the time it was good | When there is no data from before: `Unavailable` |
| `Unavailable` | The source of the data does not answer, and nothing is left from before | For a fault of the control room's own: `ErrorNotice` |
| `ErrorNotice` | Something went wrong: what, and what a person can do | For one field's error: the field says it |
| `Command` | A command to run in one's own terminal, with a button that copies it | For something the page can do itself: `Button` |

What holds for all of them:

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
- `data-force="hover"`, `"pressed"` or `"focus"` on an element draws every control in it in that
  state. It is for the workbench and the tests only.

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
the tokens (`/workbench` of `ofs ui --next`) and the controls, each at `/workbench?section=<id>`,
with a link to each at the top. A component's section is a file beside it,
`<component>.bench.tsx`, and one line in `app/src/workbench/sections.tsx`.
