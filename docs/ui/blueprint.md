# Blueprint

A page of the control room ([`ui.md`](../ui.md#the-page)), in
[`app/src/pages/blueprint/`](../../app/src/pages/blueprint).

The **Blueprint** of one factory (`/<factory>/blueprint`) is the factory's stages
as a drawing, and beside it a panel about what is chosen. It reads the factory's files as the runtime
reads them (`GET /api/factory/<id>`) and changes nothing.

- **The normal path** goes down the page: **Start**, a card for each stage of it, **End**. It is
  followed from the start: at each stage the routes that go back are left out, the route without a
  condition is taken (the one the runtime takes when no other holds), and where each has one, the
  route with the fewest steps to the end. Nothing in a factory's file corrects it.
- **Beside the path**: a **detour**, a stage that a route from the path leads to, is a smaller card
  with thinner lines at the right of the path, between the stage it leaves and the one it
  joins again. Two detours of one stage share the line out of it, and the one with fewer other routes is
  nearer to the path. A stage that no forward route from the start leads to is under **Other starts**, below End,
  with where it goes next.
- **The other routes** are a mark on the card with their number: a return arrow for those that go back,
  a double arrow for those that skip ahead. Its words ("3 ways back") are a tooltip on the mark; when
  the keyboard comes to a card, one tooltip says all its marks. **Show all routes**, in a row over the canvas,
  draws every route. Those that lead to one stage share a line in a lane beside the cards, one from a
  stage to itself is a small loop at its right, and one that is taken only at a visit limit is
  dashed. The room for them is always kept, so no stage moves.
- **Routes the file's `to` does not name** are among them, each with its condition: where a person
  sends the work at a visit limit (`x-ofs.atVisitLimit`), where a delivery sends it back
  (`x-ofs.deliver.rework`), and the stage that makes the proof plan again after an answer changed the
  acceptance criteria. One more round of the same stage, which a person can ask for at a gate of the
  runtime's own or with `ofs retry`, leads to no other stage and is not drawn.
- **A person decides**: a strip with a hand in the card of a stage whose gate's answer picks the route.
  A gate that picks none has nothing on the card, and no gate is a box of its own.
- **A scope**, a stage that holds others, is a frame without a fill around them, with its name at its
  head and after the name a button that closes it. It is then one card with its name, how many stages it
  holds, and a hand where a person decides inside.
- **Groups**, in a factory whose file names some (`x-ofs.group` on a stage,
  [architecture.md](../architecture.md#groups-of-stages)): stages that follow each other on the path
  with one name stand in a filled box with that name at its head, and their detours with
  them. A detour with another name is outside of the box, at its right or under it, and in one
  column always under it. A stage of the path without a name is in no box. A stage whose name is not that of a
  neighbour stays in its place, with the name in small words over its card. The head is a button
  that closes the group. It is then one card with the name, how many stages it holds, the tasks at them now,
  a hand where a person decides inside, and the way to open it again; a press on it opens it, and so do
  Enter and Space, and the focus stays. A detour outside a closed group that came back into it keeps both its
  lines (in one column the way back is among all routes, as always there). A
  stage that is chosen, in the panel or by an address, opens its group; closing the group lets go of
  it. Which groups are closed is not kept: a page that is opened again has them all open. In a
  factory that names no group there is no box, and nothing says so.
- **Icons**: a stage's icon and its tint are the ones its factory's file names
  (`x-ofs.ui: { icon, tint }` on the stage, and on a gate; the names are in
  [architecture.md](../architecture.md#stage-icons-and-tints)), each key by itself. What the file
  leaves out follows the stage's name (triage, spec, implement, security, and an eye for review; any
  other is a plain cube), and so does a name the control room does not have, with `ofs validate`'s
  warning among the panel's **Problems**. The tint says nothing by itself. A long name is broken into
  lines and never cut.
- **Checkpoints** (`GET /api/factory/<id>/checkpoints`), in a factory whose file declares some
  (`x-ofs.checkpoints`): each is a tag with a flag and its name in the drawing, on the lower edge of
  its stage's card or of a scope's frame. Of several at one
  place the first is named, with how many more. The panel of the whole blueprint then has four
  lists: **Checkpoints** (after which stage and gate each stands, before which stage, and how many
  tasks stopped at it, by the factory's files each ran under when it stopped), **Gates** (whether an approval that runs past the gate answers it, with
  which answer, from `x-ofs.preApprovable`), **How a task uses them**, and the lines of the file
  that declare them, where the factory's own file has them. The board's "Recommended", "always
  stops" and "never pre-approvable" are not drawn: a factory's file has no word for them.
- **Where the tasks are** is asked for after the drawing is there (`/api/factory/<id>/live`): a card
  then has a blue dot with the number of tasks under way there, and an amber square with how many wait
  on a person. The place for one is reserved, so nothing moves when the answer comes. A scope that is
  closed counts what is in it. How many tasks entered a stage at all ("12 tasks": one that came back
  counts once) is in the panel. If the read fails, the cards have no such mark.
- **Choosing**: a press on a card, or Enter or Space on one that has the focus, chooses it; the address
  then ends in `?at=<what>`, so Back returns to what was chosen before and a link can be sent. The
  routes that leave a chosen stage are strong lines, those the page did not draw before included, and
  the stages they lead to have a dark edge. Escape, or a press on the canvas, lets go of it, and the
  focus stays on the stage. A line cannot be chosen: an old address of one chooses the stage it leaves.
- **The panel** is 340 pixels wide at the window's right edge. Its lists fold; each has its name, how
  many it holds, sometimes a few words about them, and a chevron at its end. With nothing chosen it is
  about the whole blueprint: a note on where it reads from, the **Stages** (the path, the detours and
  the other starts, with the tasks that entered each and the mark of what is there now; what a scope
  holds stands behind a line, set in), the **Human gates** (after which stage each opens and when,
  and how many tasks wait at it), **Problems** when the files have warnings, **To fix on this
  machine** when it cannot run the factory (a role its config does not map, an adapter it lacks, a
  repository with no checkout and the command that maps one), and under **Tasks**, with their
  number, every task of the factory that is under way, each a link.
- **The panel of a stage** has three views. **Overview**: its `description` from the factory's file or
  that it has none; that no task has come to it, where that is so; what each gate means ("A person
  decides", "Asks a person each time", "Asks a person only when needed") with the answers it takes;
  its routes under **Goes on to**, **Goes back to** and **Comes from**, each with the stage at the
  other end and its condition in words; the tasks that entered it as a figure; its human gates.
  Pointing at a route, or the focus on it, makes its line the thickest; choosing it chooses the
  stage at the other end, which then has the focus. **Config**: the worker in a card, with what it
  runs on; the prompt, as it reads and on request as it was written; the routes in the order they are
  tried, numbered, each with its rule; inputs, outputs, the human gates, the checks; the **Icon** with
  its names and whether the file chose them; **Settings** for the session, the review, the proof plan,
  evidence and where the stage comes from; at the foot the most visits and the most attempts.
  **Tasks**: those at the stage now, and those that entered it last.
- **The other panels**: for a **scope**, who orchestrates it, its routes and what it holds; for a
  **gate**, after which stage it is and when it opens, that it pauses the task, the task that waits
  there now with the way to it, its prompt, the answers it takes, its outputs, and the other gates of
  its scope, with the way back to its stage; for **Start** and **End**, the routes that leave and
  arrive. The panel can be closed, and a button at the canvas's upper right opens it again. What it
  shows rises into place in the time of a panel (180 ms), and it goes in 120 ms; with reduced motion
  both happen at once.
- **The keyboard** comes to every card in the order a task does: the path, the detours beside it, then
  the other starts.
- **The size**: at first the drawing is as large as the canvas has room for its cards, between 75% and
  100%; the lines beside them may reach beyond it. It is made larger and smaller by 10%, from 40% to
  150%, and **Fit** brings all of it into the window, at most at 100%. A
  large blueprint scrolls in the canvas; the page does not.
- **Files that do not validate**: there is no blueprint to draw, so in its place the page says so in
  the middle of the canvas, with how many errors the files have, and under it a card of the
  **Errors** and one of the **Warnings** (the file and the place in it, the sentence, its code), and
  the command that checks the files, `ofs validate .`, to be run in the factory's folder (the page
  does not know where that is). What the machine lacks is a card under them. Warnings beside a valid
  blueprint are the panel's **Problems**.

A stage of the path is 268 by 46 with a name of one line, and one beside it 178 by 40. The same
blueprint is always drawn the same way: the layout (`app/src/pages/blueprint/layout/`) is tested on
made-up blueprints of 3 to 40 stages, on 300 made by chance from fixed seeds, with labels of groups and without, and on this
repository's `factory/` and every example under `examples/`, each in a wide window and in a narrow
one (no card over another, every stage inside its scope's frame, no line through a card, every route
drawn).

What the design has there and the control room cannot do yet is drawn where it belongs, switched off,
with the tooltip "Not built yet":

| Control | Where | What it will do |
| --- | --- | --- |
| **Autonomy** | Under the list of human gates | How far gates answer themselves |
| **Checkpoints** | The panel of the whole blueprint, in a factory whose file declares none | Where a task can be told to stop: the lists above, once the file names a checkpoint |
| **Permissions**, **Reviewers**, **Gate owners**, **Components** | The panel of the whole blueprint (Permissions and Reviewers also of a stage) | What the factory may do, who reviews, who may answer gates, what it is built from |
| **Median time**, **Sent back** | The Overview of a stage | How long the stage takes, and how often it sends a task back |
| **Entry conditions**, **Exit conditions** | The panel of a stage | What a blueprint cannot declare yet |
| **Change** | The Icon of a stage, under Config | Choosing the icon and the tint from the page: it comes with editing a factory's files. Until then they are set in the file |
| **Tasks** (the view), **Last 30 days** (Answered, Median wait, With changes), **Who may answer** | The panel of a gate | The tasks that passed the gate, its history, and its owners |
| **Validate again**, **Open in editor** | Where the files do not validate | Checking the files from the page, and opening them |

Where the canvas is narrower than 620 pixels the drawing has one column: a detour is set in under the
stage it leaves, with a straight line to it from the path's. On a phone (a window under 640 pixels) the drawing has the whole page and scrolls in
its place, the buttons for its size are left out, and the panel is a sheet over its foot, at most
half as high, which is there while something is chosen or when its button is pressed.

Not there, because nothing says it: the line of the file a route or a problem is at (a problem
has its file and the place in it as a pointer), and so the lines of the file under a problem; a
condition written on a line of the drawing (the rule is in the panel); the title and the line of an
answer of a gate; a worker's description and its tools. The tour of the Blueprint is opened from the frame
in the design, so the canvas has no button for it. For this page the read of where the tasks are
gained one optional number: `tasks` for each stage.
