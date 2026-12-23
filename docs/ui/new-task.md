# New task

A page of the new control room ([`ui.md`](../ui.md#the-new-control-room---next)), in
[`app/src/pages/new-task/`](../../app/src/pages/new-task).

**New task** (`/<factory>/new-task`) is where a person writes what a task of that factory should do.
The control room starts nothing yet, so what comes of the page is the command to copy: `ofs run`
with what was entered, written again at every keystroke. It asks the server for nothing of its own;
the repository in its box is from the overview the frame already has.

In the middle of the page, under the title "Start a new factory task", stands a box for the
request, and under it a row of small controls:

- **+** attaches a document. A page cannot learn where a file a person chooses is on the disk, so
  the path is typed, as the terminal would find it. Only `.html`, `.htm`, `.md` and `.txt` are
  taken, as `--attach` takes them, and each path once. An attached file is a mark over the text of
  the request, with a cross that takes it away.
- At the end, the button that will start the task. The design has the words "Runs on this machine"
  before it; they are left out, and nothing stands in their place.

While nothing is written the page is the design's alone: the title, the box, the suggestions and
the drawing. With the first word of a request, three fields the design does not have come under the
suggestions, each a flag of `ofs run`: **Ticket** (`--ticket`), **Name** (`--name`) and **Criteria
file** (`--criteria`, a path, typed for the same reason), and under them the command, with a button
that copies it. Nothing the design has moves when they come; they come at once, with no animation. They go again when
the request is emptied and no field holds a value; a field that holds one keeps them. A key or a
name that `ofs run` would refuse is marked where it is typed, in the runtime's own rules
([`cli.md`](../cli.md)); the page cannot know whether a file exists. While there is no request, or a
field is marked, there is no command, and a line says what is missing. The keyboard goes from the
request through the box's controls and the suggestions to the fields, and then to the button that
copies.

The command names the factory by its id (`--factory`), and leaves out every flag whose field is
empty. Each argument is quoted for a POSIX shell (sh, bash, zsh): a plain word stands as it is, and
anything else in single quotes, so nothing in a request is expanded or run. A value that begins
with a dash is joined to its flag (`--name='-x'`), and a request that begins with one stands last,
after `--`. The space around a field is left out. The flags the design shows nothing for
(`--stage`, `--risk`, `--effort`, `--onto`, `--detach`, `--json`) are not on the page: add them to
the command by hand.

At 1332 pixels wide the title is 120 under the top bar, the box is 680 wide and 144.5 high in the
middle of the page area, its controls are 32 high, the suggestions are 16 under it and 32 high, and
the drawing of a factory, 416 by 240, stands on the foot of the window. The fields and a command of
one line end over the drawing; a longer command pushes it down, and the page scrolls.

Drawn where the design has it, switched off, with the tooltip "Not built yet":

| Control | Where | What it will do |
| --- | --- | --- |
| **Start task** (the arrow) | The end of the box | Start the task from the page. It is off however much is written; the command under the fields is what starts the task |
| **Templates** (the T) | The row of controls | List the factory's templates. A factory has no templates, and `ofs run` no flag for one |
| **Fix a bug**, **Add a setting**, **Write docs** | Under the box | The design's examples of a template: none of them exists in any factory |
| The repository | The row of controls | Choose the repository the task works on. `ofs run` has no flag for it. It shows the short name of the factory's first repository (the last part of `org/name`) and how many more there are, with every whole name as its title; "not known" when the factory names none, and "loading" until the server has answered |

Not there, or not as the design has it:

- The list of templates that opens from the T, and the mark "Template: …" in the box: with no
  templates there is nothing to open or to mark. The mark's look is the one an attached file has.
- A plan by the foreman before the task starts. The runtime has none.
- The **+** opens a place to type a path and not the system's file chooser.
- A factory that cannot run, or whose files do not validate, has the same page: `ofs run` refuses
  such a factory itself, with the reason.
