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

| Group | Roles |
| --- | --- |
| Surfaces | page, surface, sidebar, canvas, hover, active |
| Text | ink in a few steps; the lightest steps are for lines and disabled marks, not text |
| Lines | two lines and one dark rule |
| Accent | interactive: what a person can act on, and the focus ring |
| States | ok, fail, run, warn (needs a person), merge; each with a background |
| Stage hues | a hue per kind of stage, decorative, never the only carrier of meaning |
| Charts | a series palette with shape as the second channel, and a heat ramp with a number in each cell |
| Type | a sans face for sentences, a monospace face for identifiers; one scale of sizes |
| Space and shape | a 4-pixel base with a few steps; a few radii; shadows as component tokens |

This table follows section 7 of [`ui-transition.md`](ui-transition.md), which also says how
themes are tested.

A theme sets colours only. It cannot change layout, type or spacing, so no theme can break a
page and no page can break a theme.

*To be filled in by the tokens task: the file's path and the full list of roles.*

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
- Motion is short and marks a change of state. It is switched off when the reader asks for
  reduced motion.

## How a change is checked

The workbench draws every component in every state and every theme, and draws any plugin's
views from its file. A new page or view is reviewed there, against this document.
