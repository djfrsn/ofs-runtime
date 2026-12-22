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
| Sizes | `size-topbar`, `-sidebar`, `-nav-row`, `-button`, `-icon-button`, `-node`, `-inspector` |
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

*To be filled in by the components task: for each component, what it is for and when not to use
it.*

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
the tokens: `/workbench` of `ofs ui --next`.
