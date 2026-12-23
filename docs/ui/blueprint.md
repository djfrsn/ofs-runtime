# Blueprint

A page of the new control room ([`ui.md`](../ui.md#the-new-control-room---next)), in
[`app/src/pages/blueprint/`](../../app/src/pages/blueprint).

The **Blueprint** of one factory (`/<factory>/blueprint`) is the factory's stages
as a drawing, and beside it a panel about what is chosen. It reads the factory's files as the runtime
reads them (`GET /api/factory/<id>`) and changes nothing.

- **The drawing** fills the page area, on the canvas. A task goes from top to bottom: **Start**, each
  stage as a box with its name, **End**. A stage that holds other stages (a scope) is a card around
  them, with its name and how many stages it holds on its upper edge and the worker that orchestrates
  it on its lower one. A human gate is a box under its stage, joined to it by a line that cannot be
  chosen; what leaves the stage leaves from its last gate. A transition is a line with an arrow. One
  that leads back (a rework loop) runs up the right side, and one that skips stages down the left
  side, each in a lane of its own. A stage's icon and its tint are the ones its factory's file names
  (`x-ofs.ui: { icon, tint }` on the stage, and on a gate; the names are in
  [architecture.md](../architecture.md#stage-icons-and-tints)), each key by itself. What the file
  leaves out follows the stage's name (triage and review, spec, implement, security; any other is a
  plain cube), and so does a name the control room does not have, with `ofs validate`'s warning
  among the panel's **Problems**. The tint says nothing by itself. Long names are cut, with the
  whole name as the title.
- **Where the tasks are** is asked for after the drawing is there (`/api/factory/<id>/live`): each
  stage then says how many times a task entered it ("12 visits"), and has a small square at its
  corner while a task is at it, yellow when one waits on a person there. The places are reserved, so
  nothing moves when the answer comes. If it cannot be read, the boxes stay without a count.
- **Choosing**: a press on a box, a card or a line, or Enter or Space on a box that has the focus,
  chooses it; the address then ends in `?at=<what>`, so Back returns to what was chosen before and a
  link can be sent. Escape, or a press on the canvas, lets go of it. A transition is chosen by the
  keyboard from the lists of the panel.
- **The panel** is 439 pixels wide, a card at the right. With nothing chosen it is about the whole
  blueprint: the lists **Stages** (in the order a task meets them, what a scope holds set in) and
  **Transitions**, **Problems** when the files have warnings, **To fix on this machine** when it
  cannot run the factory (a role its config does not map, an adapter it lacks, a repository with no
  checkout and the command that maps one), and under **Tasks** every task of the
  factory that is under way, each a link. For a **stage** it has three views: **Overview** (the
  prompt, as it reads and on request as it was written, the transitions in the order they are tried,
  the outputs, the human gates), **Config** (the worker, what it runs on, the session, the limits, the
  checks, inputs and outputs; first the **Icon**: the icon on its tint, their names, and whether
  the file chose them) and **Tasks** (those at the stage now, and those that entered it last).
  For a **scope** it says who orchestrates it and what it holds; for a **gate**, of which stage it
  is, when it opens, its prompt, its outputs and the answers it takes, with the way back to its stage;
  for a **transition**, where it starts, where it ends, its rule, and its place among the transitions
  of its stage, the one shown marked "Viewing"; for **Start** and **End**, the transitions that leave
  and arrive. The panel can be closed, and a button at the canvas's upper right opens it again. What it shows
  rises into place in the time of a panel (180 ms), and it goes in 120 ms; with reduced motion both
  happen at once.
- **The size**: 100% at first, made larger and smaller in steps from 25% to 200%; **Fit** brings the
  whole drawing into the window. A large blueprint scrolls in the canvas; the page does not.
- **Files that do not validate**: there is no blueprint to draw, so in its place the page lists what
  is wrong (error or warning, its code, the sentence, the file and the place in it) and the command
  that checks the files, `ofs validate .`, to be run in the factory's folder (the page does not know
  where that is). What the machine lacks is listed under it. Warnings beside a valid blueprint are the panel's **Problems**.

A box is 264 by 34. The same blueprint is always drawn the same way: the layout
(`app/src/pages/blueprint/layout/`) is tested on made-up blueprints of 3 and of 20 stages and on this
repository's `factory/` and every example under `examples/` (no box over another, every stage inside
its scope's card, no line through a box, every transition drawn).

What the design has there and the control room cannot do yet is drawn where it belongs, switched off,
with the tooltip "Not built yet":

| Control | Where | What it will do |
| --- | --- | --- |
| **Map** | Over the canvas, upper left | A small map of a large drawing |
| **Tour** | Beside it | The tour of the Blueprint |
| **Code** | The switch over the canvas | The factory's files as text |
| **Permissions**, **Reviewers**, **Components** | The panel of the whole blueprint, and of a stage | What the factory may do, who reviews, what it is built from |
| **Entry conditions**, **Exit conditions** | The panel of a stage | What a blueprint cannot declare yet |
| **Change** | The Icon of a stage, under Config | Choosing the icon and the tint from the page: it comes with editing a factory's files. Until then they are set in the file |
| **Who may answer**, **Answered so far** | The panel of a gate | The gate's owners, and its history |
| **Times taken** | The panel of a transition | How often a task went that way, and when last |

Not there, because nothing says it: how long a stage takes and how often it sends a task back; the
line of the file a transition is declared at; a condition written on a line of the drawing (the rule
is in the panel); the orchestrating worker under a box's name (it is in the panel); the panel as a
sheet in a narrow window. Nothing was added to the API for this page.
