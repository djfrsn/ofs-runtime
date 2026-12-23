# Inbox

A page of the new control room ([`ui.md`](../ui.md#the-new-control-room---next)), in
[`app/src/pages/inbox/`](../../app/src/pages/inbox).

The **Inbox** is at `/<factory>/inbox`: the gates of one factory that wait on a person, and the
history of those that were answered, with who answered each and how. It reads and changes nothing:
a gate is answered on the page of its task, where every row leads. Nothing is read or unread, and
nothing is archived or dismissed: a gate is open until it is answered, and from then on it is in the
history. From top to bottom the page has:

- **Its title**, and beside it **Tasks**, the way to the tasks the gates are of.
- **Two tabs**: **Open**, with the yellow mark and the count of the gates that wait, and
  **Answered**, with the count of those the filters leave. An address without `tab` shows **Open**.
  The arrow keys go from one to the other.
- **Four filters** at the far end of the tabs' line: **Gate** (the name of every gate that was
  answered in the factory), **Answered by** (**A person**, **A delegate**, **A script**, **Not
  recorded**), **Started by** (**By hand**, or the automation whose poll trigger started the task)
  and **Range** (**Last 7 days**, **Last 30 days**, **Last 90 days**, **All time**; 90 days without
  a choice).
- **Open**: a row for each gate that waits, newest first, drawn as the Dashboard draws it: the
  yellow mark, the task's name (its ticket key when it has no name, the first line of its request
  when it has neither), **Waiting on you** (the gate's name and its question are its title), the
  stage, the chip that says how the task was started, the factory and how long the gate has waited.
  The row is a link to the task. With none it says **Nothing waiting on you**. **Gate** and
  **Started by** narrow these rows too, and the tab counts what they leave; a filter that leaves
  none says how many gates wait and has **Clear the filters**.
- **Answered**: one card, newest answer first. A row has the mark of a gate, the gate's name, the
  task's name as a link to the task, and a chip with the automation where one started the task. Under
  them stand the answer (the choice that was taken, or **Answered** where the log has none; the
  stage and the gate's question are its title), who gave it, and under that the words of the answer
  in quotation marks, when they are more than the choice itself. At the far end is how long ago:
  `1h ago`, `Yesterday`, `4d ago`, and from a week on the day (`Nov 24`, with the year when it is
  another); the exact time and how long the gate had waited are its title.
- **The foot of the card**: "Showing 20 of 44 answered gates of storefront", and **Show 20 more**,
  which brings the next twenty (fewer when fewer are left).

Who gave an answer is said in one of these ways, and only the first is drawn as a person, with the
initial of the name on a round mark:

| The row says | When |
| --- | --- |
| `alex` · in a terminal, in the control room, through an MCP client | The log says a person answered, and by which way |
| `triage-bot` · a delegate, not a person | A declared delegate answered |
| `alex` · a script, not a person | The answer carries a name, and the log marks it as a script's, a test's or not interactive ([decision 86](../decisions.md)) |
| `runtime` · the script of a benchmark, not a person | The runtime answered for a benchmark |
| `agent` · an agent, not a person | An agent answered through a tool |
| `human` · whether a person typed it was not recorded | The log has a name and no word on whether a person typed it |
| Who answered was not recorded | The log says nothing |

The words of an answer and the question of a gate are text and never markup. Words longer than 280
characters or four lines are cut, and **Show all of it** under them, a button, shows the rest and
cuts it again.

The tab and the filters are kept in the address (`tab`, `gate`, `by`, `started`, `range`), so a
reload, a link and the way back show the same list. Both lists come in one answer, so a gate that
is answered anywhere (a terminal, another window) leaves **Open** and enters **Answered** in the same
drawing, without a reload: the page reads again when the live stream tells of a gate or a task of the
factory. While the pointer or the keyboard is at the tabs or at the rows, no row comes or goes and
no count changes; the line of the tabs says how many changes wait, and they are shown when the
reader leaves. What the reader asks for (a tab, a filter, more rows) is shown at once.

The page asks the server one thing, `GET /api/inbox`, which the page of `ofs ui` asks too. For this
page it takes, beside `answered` (how many answered gates, 200 at most) and `offset`:

| Parameter | Narrows to |
| --- | --- |
| `factory` | The gates of the factory with that id, open and answered. An id that is not registered is a 404 |
| `gate` | Answered gates of that name |
| `by` | `person`, `delegate`, `script` (a script, the runtime or an agent) or `unrecorded` |
| `started` | `manual`, or `by:<automation>` |
| `days` | Answered in the last so many days, 3660 at most; 0 is no range |

A value that names nothing is a 400. Its answer says more than before, all of it in fields an older
page does not read: `who` of each answered gate (`kind`, and `name` and `via` where the log has
them), `startedBy` of each gate, and `answeredGates` and `answeredStarts`, the names there are to
narrow by. `answeredTotal` and `answeredNext` are of what the filters leave. The types are in
`src/ui/server/api/inbox-history-types.ts`.

At 1440 pixels wide the tabs are 28 high and the filters 32. The card begins 14 under them, 34 from
the sidebar, and its rows are 17 inside it. A row of two lines is 80 high: 14 over and under, the
gate's name 22 high, the answer 21 high 8 under it, the mark of who answered 20 across.

It brought one part to the kit: **`AnswerList`** (`app/src/kit/answer-list.tsx`), the card of
answered gates with its foot, at `/workbench?section=answer-list`.

What the design has there and the control room cannot do yet is drawn where it belongs, switched off,
with the tooltip "Not built yet":

| Control | Where | What it will do |
| --- | --- | --- |
| **Review gate** | The end of an open gate's row | Open the gate to answer it. A gate is answered on the page of its task, where the row leads |

These things of the design are not there, or not as the design has them:

- The page is called **Inbox** and not "Gates", as the owner named it, and the top bar says
  **Inbox** alone, where the design has the factory and **Tasks** before it: the frame draws the
  top bar and the title.
- The count of the open gates stands on the **Open** tab, as the design has it, and not beside the
  title, which the frame draws.
- An open gate is the row of the Dashboard's Inbox, not the design's yellow card with the question
  under the task's name and a black **Review gate**: one gate looks the same on both pages. Its
  question is the title of **Waiting on you**.
- The answer is the gate's own word for the choice (`approve`, `reject`) on a grey ground. The
  design has **Approve** and **Ship** in green with a check and **Send back to spec** in orange with
  an arrow; the server does not say whether a choice sent the task on or back.
- The chip "Agent session" with the name of a client. The runtime records whether a poll trigger
  started a task and which; a task that was started by hand has no chip here.
- "in this app" is **in the control room**, and a delegate is "a delegate, not a person": the log
  does not say that a delegate is a script.
- **Tasks** beside the title has no arrow before it and is set in 14 pixels, where the design has
  13.5: it is the kit's link that looks like a button.
- The line under the title is one line where the design has three, so everything under it stands
  40 pixels higher than in the design.
- The gate's name is the kit's badge, 22 high and without a line around it, where the design has
  23 with a line: a row is 80 high, not 81.
- The card begins 14 under the filters, as the list of the Tasks page does, where the design has 16;
  the tabs begin 2 before the title, and a tab's padding is 10, where the design has 12.
- A time from a week on is a day of the calendar, as in the design; within the week it is a count.
