# New task

A page of the control room ([`ui.md`](../ui.md#the-page)), in
[`app/src/pages/new-task/`](../../app/src/pages/new-task).

**New task** (`/<factory>/new-task`) is where a person writes what a task of that factory should do,
and starts it. **Start task** sends the request to the server, which queues the task as
`ofs run --detach` would ([Acting from the page](../ui.md#acting-from-the-page)),
and the page goes to the new task. Under the fields stands the command that does the same from a
terminal, written again at every keystroke; it is the only way where the page may not start a task.
The page asks the server who it acts as (`/api/session`); the repository in its box is from the
overview the frame already has.

In the middle of the page, under the title "Start a new factory task", stands a box for the
request, and under it a row of small controls:

- **+** attaches documents. It opens the system's own file chooser, where several files can be
  chosen at once. The page reads their text and sends it with the request, so the server opens no
  file. Only `.html`, `.htm`, `.md` and `.txt` are taken, 2 MiB each and 8 MiB together, as
  `--attach` takes them; a file that is not taken is named in a toast with the reason. An attached
  file is a mark over the text of the request, with a cross that takes it away. Its name in the task
  is the file's, with a dash for what a document's name cannot have (`My notes.md` is
  `My-notes.md`), and a number when another one has that name. In the task it stands in the tab
  **Documents** and among the **Artifacts** ([`task.md`](task.md)).
- At the end, the button that starts the task. The design has the words "Runs on this machine"
  before it; they are left out, and nothing stands in their place.

**Start task** is on when the server says this session may start a task, a request is written
and no field is marked; else it is off, and its tooltip says which of these it is.
A click sends the request, the key, the name, the criteria and the attached files once: the button is busy from the
click until the page has gone to the task, and a second click sends nothing. The task is queued; a
runner runs it. With no runner alive the page says so in a toast as it goes to the task, with
`ofs start`. What the server refuses stands under the fields in its own words ("The task was not
started"), and the request can be put right and sent again. A control room started with
`--read-only`, one reached with an access token, and a server without acting routes start nothing:
the line over the command says why.

`--stage`, `--risk`, `--effort` and `--onto` are not on the page: a task that needs one starts from a
terminal.

While nothing is written the page is the design's alone: the title, the box, the suggestions and
the drawing. With the first word of a request, three fields the design does not have come under the
suggestions: **Ticket** (`--ticket`) and **Name** (`--name`) side by side, and **Criteria** under
them, a box for the acceptance criteria as text: a list, numbered or with `-`, or one to a paragraph, as a
criteria file holds them. Left empty the task has none, and a factory that proposes criteria
(`x-ofs.request.criteria: proposed`) starts at the stage that does; one that requires them refuses
the task, and the page says so. The command reads criteria from a file, so where some are typed it
names `'<a file with the criteria>'` and a line says to save them to one. Under the fields stands
the command, with a button that copies it. Nothing the design has moves when they come; they come at once, with no animation. They go again when
the request is emptied and no field holds a value; a field that holds one keeps them. A key or a
name that `ofs run` would refuse is marked where it is typed, in the runtime's own rules
([`cli.md`](../cli.md)). An attached file
stands in the command by its name, and a line says to put its path there: a page cannot learn where
a chosen file is on the disk. While there is no request, or a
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
the drawing of a factory, 416 by 240, stands on the foot of the window. The fields and the command
push the drawing down by their height, and the page scrolls.

Drawn where the design has it, switched off, with the tooltip "Not built yet":

| Control | Where | What it will do |
| --- | --- | --- |
| **Templates** (the T) | The row of controls | List the factory's templates. A factory has no templates, and `ofs run` no flag for one |
| **Fix a bug**, **Add a setting**, **Write docs** | Under the box | The design's examples of a template: none of them exists in any factory |
| The repository | The row of controls | Choose the repository the task works on. `ofs run` has no flag for it. It shows the short name of the factory's first repository (the last part of `org/name`) and how many more there are, with every whole name as its title; "not known" when the factory names none, and "loading" until the server has answered |

Not there, or not as the design has it:

- The list of templates that opens from the T, and the mark "Template: …" in the box: with no
  templates there is nothing to open or to mark. The mark's look is the one an attached file has.
- A plan by the foreman before the task starts. The runtime has none.
- A factory that cannot run, or whose files do not validate, has the same page: `ofs run` refuses
  such a factory itself, with the reason.
