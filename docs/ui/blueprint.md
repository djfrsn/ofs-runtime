# Blueprint

A page of the control room ([`ui.md`](../ui.md#the-page)), in
[`app/src/pages/blueprint/`](../../app/src/pages/blueprint).

The **Blueprint** of one factory (`/<factory>/blueprint`) is the factory's stages
as a drawing, and beside it a panel about what is chosen. It reads the factory's files as the runtime
reads them (`GET /api/factory/<id>`) and changes nothing.

- **The drawing** fills the page area, on the canvas. A task goes from top to bottom: **Start**, each
  stage as a box with its icon on a tile, its name and how many tasks entered it, **End**. The
  blueprint's own Start says under its name who orchestrates the whole. A stage that holds other
  stages (a scope) is a card around them, with its name and how many stages it holds on its upper
  edge and the worker that orchestrates it on its lower one; inside it the scope has a Start and an
  End of its own. A human gate is a pill in the yellow of what waits on a person, with a dashed line
  and the words "Human gate", under its stage and joined to it by a line that cannot be chosen; what
  leaves the stage leaves from its last gate. A transition is a line with an arrow. One that leads
  back (a rework loop) runs up the right side, and one that skips stages down the left side, each in
  a lane of its own. A stage's icon and its tint are the ones its factory's file names
  (`x-ofs.ui: { icon, tint }` on the stage, and on a gate; the names are in
  [architecture.md](../architecture.md#stage-icons-and-tints)), each key by itself. What the file
  leaves out follows the stage's name (triage and review, spec, implement, security; any other is a
  plain cube), and so does a name the control room does not have, with `ofs validate`'s warning
  among the panel's **Problems**. The tint says nothing by itself. Long names are cut, with the
  whole name as the title. Under the canvas at its lower left a line says that the page changes
  nothing.
- **Checkpoints** (`GET /api/factory/<id>/checkpoints`), in a factory whose file declares some
  (`x-ofs.checkpoints`): each is a tag with a flag and its name in the drawing, on the lower edge of
  its stage's last gate, of the stage where it has no gate, or of a scope's card. Of several at one
  place the first is named, with how many more. The panel of the whole blueprint then has four
  lists: **Checkpoints** (after which stage and gate each stands, before which stage, and how many
  tasks stopped at it, by the factory's files each ran under when it stopped), **Gates** (whether an approval that runs past the gate answers it, with
  which answer, from `x-ofs.preApprovable`), **How a task uses them**, and the lines of the file
  that declare them, where the factory's own file has them. The board's "Recommended", "always
  stops" and "never pre-approvable" are not drawn: a factory's file has no word for them.
- **Where the tasks are** is asked for after the drawing is there (`/api/factory/<id>/live`): each
  stage then says how many tasks entered it ("12 tasks": a task that came back counts once; the
  read gives it as `tasks` beside `entries`, which counts every visit), and has a mark at its corner
  while a task is at it: a blue dot, or a yellow square when one waits on a person there. The places
  are reserved, so nothing moves when the answer comes. If it cannot be read, the boxes stay without
  a count.
- **Choosing**: a press on a box, a card or a line, or Enter or Space on a box that has the focus,
  chooses it; the address then ends in `?at=<what>`, so Back returns to what was chosen before and a
  link can be sent. Escape, or a press on the canvas, lets go of it. A transition is chosen by the
  keyboard from the lists of the panel. While a transition is chosen its way is blue, through the
  gates it passes, the card of its scope has a dark edge, and everything else is fainter (at once,
  with nothing moving); what is fainter can still be chosen.
- **The panel** is 439 pixels wide, a card at the right. Its lists fold; each has its name, how many
  it holds, sometimes a few words about them, and a chevron at its end. With nothing chosen it is
  about the whole blueprint: a note on where it reads from, the lists **Stages** (in the order a task
  meets them, with the tasks that entered each and the mark of what is there now; what a scope holds
  stands behind a line, set in), **Transitions** and **Human gates** (after which stage each opens
  and when, and how many tasks wait at it), **Problems** when the files have warnings, **To fix on
  this machine** when it cannot run the factory (a role its config does not map, an adapter it
  lacks, a repository with no checkout and the command that maps one), and under **Tasks**, with
  their number, every task of the factory that is under way, each a link. For a **stage** it has
  three views: **Overview** (the tasks that entered it as a figure, its `description` from the
  factory's file or that it has none, its human gates, and for a stage no task has come to that it is
  so, with the transitions that lead to it), **Config** (the worker in a card, with what it runs on; the prompt, as it reads and on
  request as it was written; the transitions in the order they are tried, numbered, each with its
  rule; inputs, outputs, the human gates, the checks; the **Icon** with its names and whether the
  file chose them; **Settings** for the session, the review, the proof plan, evidence and where the
  stage comes from; at the foot the most visits and the most attempts) and **Tasks** (those at the
  stage now, and those that entered it last). For a **scope** it says who orchestrates it and what
  it holds; for a **gate**, after which stage it is and when it opens, that it pauses the task, the
  task that waits there now with the way to it, its prompt, the answers it takes, its outputs, and
  the other gates of its scope, with the way back to its stage; for a **transition**, the stage it
  starts at and the one it ends at, each with its tasks, its rule, its place among the transitions
  of its stage (the one shown marked "Viewing"), and who chooses; for **Start** and **End**, the
  transitions that leave and arrive. The panel can be closed, and a button at the canvas's upper
  right opens it again. What it shows rises into place in the time of a panel (180 ms), and it goes
  in 120 ms; with reduced motion both happen at once.
- **The size**: 100% at first, made larger and smaller in steps from 25% to 200%; **Fit** brings the
  whole drawing into the window. A large blueprint scrolls in the canvas; the page does not.
- **Files that do not validate**: there is no blueprint to draw, so in its place the page says so in
  the middle of the canvas, with how many errors the files have, and under it a card of the
  **Errors** and one of the **Warnings** (the file and the place in it, the sentence, its code), and
  the command that checks the files, `ofs validate .`, to be run in the factory's folder (the page
  does not know where that is). What the machine lacks is a card under them. Warnings beside a valid
  blueprint are the panel's **Problems**.

A stage is 232 by 36, the blueprint's Start 264 by 52, every other Start and End 168 by 36, and a
gate 28 high and as wide as its name asks. The same blueprint is always drawn the same way: the layout
(`app/src/pages/blueprint/layout/`) is tested on made-up blueprints of 3 and of 20 stages and on this
repository's `factory/` and every example under `examples/` (no box over another, every stage inside
its scope's card, no line through a box, every transition drawn).

What the design has there and the control room cannot do yet is drawn where it belongs, switched off,
with the tooltip "Not built yet":

| Control | Where | What it will do |
| --- | --- | --- |
| **Map** | Over the canvas, upper left | A small map of a large drawing |
| **Code** | The switch over the canvas | The factory's files as text |
| **Autonomy** | Under the list of human gates | How far gates answer themselves |
| **Checkpoints** | The panel of the whole blueprint, in a factory whose file declares none | Where a task can be told to stop: the lists above, once the file names a checkpoint |
| **Permissions**, **Reviewers**, **Gate owners**, **Components** | The panel of the whole blueprint (Permissions and Reviewers also of a stage) | What the factory may do, who reviews, who may answer gates, what it is built from |
| **Median time**, **Sent back** | The Overview of a stage | How long the stage takes, and how often it sends a task back |
| **Entry conditions**, **Exit conditions** | The panel of a stage | What a blueprint cannot declare yet |
| **Change** | The Icon of a stage, under Config | Choosing the icon and the tint from the page: it comes with editing a factory's files. Until then they are set in the file |
| **Tasks** (the view), **Last 30 days** (Answered, Median wait, With changes), **Who may answer** | The panel of a gate | The tasks that passed the gate, its history, and its owners |
| **Taken**, **Last taken** | The panel of a transition | How often a task went that way, and when last |
| **Validate again**, **Open in editor** | Where the files do not validate | Checking the files from the page, and opening them |

On a phone (under 640 pixels) the panel is the lower half of the page and the drawing the upper one, which
opens at its first box and scrolls in its place.

Not there, because nothing says it: the line of the file a transition or a problem is at (a problem
has its file and the place in it as a pointer), and so the lines of the file under a problem; a
condition written on a line of the drawing (the rule is in the panel); the title and the line of an
answer of a gate; a worker's description and its
tools; the panel as a sheet in a narrow window. The tour of the Blueprint is opened from the frame
in the design, so the canvas has no button for it. For this page the read of where the tasks are
gained one optional number: `tasks` for each stage.
