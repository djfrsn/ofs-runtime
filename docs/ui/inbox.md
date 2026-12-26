# Inbox

A page of the control room ([`ui.md`](../ui.md#the-page)), in
[`app/src/pages/inbox/`](../../app/src/pages/inbox).

The **Inbox** is at `/<factory>/inbox`: the gates of one factory that wait on a person, and the
history of those that were answered, with who answered each and how. A gate that waits is answered
in its card, or on the page of its task, where every card leads. Over the gates stands a released version that
waits to be [marked done](#a-version). The page changes nothing else.
Nothing is read or unread, and
nothing is archived or dismissed: a gate is open until it is answered, and from then on it is in the
history. A failed or a held task is not here: it has no gate to answer, and "Inbox" is the word for
the open gates, the ones `ofs gates` lists (`docs/design/direction.md`, "Words").
The Dashboard's Inbox is wider on purpose: everything that waits on a person, over every factory
([`dashboard.md`](dashboard.md)). From top to bottom the page has:

- **Its title**, the lines about it under the title, and beside them **Tasks** with an arrow, the
  way back to the tasks the gates are of. The top bar says `<factory> / Tasks / Inbox`, and the
  sidebar marks **Tasks**: the page stands under the tasks, and **Gate history** beside the title
  of the Tasks page leads to its **Answered** tab.
- **Two tabs**: **Open**, with the yellow mark and the count of the gates that wait, and
  **Answered**, with the count of those the filters leave. An address without `tab` shows **Open**.
  The arrow keys go from one to the other.
- **Four filters** at the far end of the tabs' line: **Gate** (the name of every gate that was
  answered in the factory), **Answered by** (**A person**, **A delegate**, **A script**, **Not
  recorded**), **Started by** (**Person**, **Agent**, or the automation whose poll trigger started the task)
  and **Range** (**Last 7 days**, **Last 30 days**, **Last 90 days**, **All time**; 90 days without
  a choice).
- **Open**: a yellow card for each gate that waits, newest first: a yellow square, the gate's
  name, the task's title with its ticket under it (the start of its request, lighter, until it has a
  title), under them what the gate asks (two lines of it at most, all of it as its title) and
  how long it has waited (`waiting 12m`), and at the far end **Review gate** in black. The whole
  card is one link to the task; the button is a part of that link and does nothing of its own.
  Beside it, and no part of the link, **Answer** shows the form of the gate under the card's line
  ([Answering in the card](#answering-in-the-card)). With none it says **Nothing waiting on you**. **Gate** and **Started by**
  narrow the cards too, and the tab counts what they leave; a filter that leaves none says how many
  gates wait and has **Clear the filters**.
  Under the words of a card (on a phone over them) stands the pull request of its task, and in a row of
  **Answered** after the task's name
  ([Pull requests in a list](../ui.md#pull-requests-in-a-list)).
- **Answered**: one card, newest answer first. A row has the mark of a gate, the gate's name, the
  task's title as a link to the task with the ticket under it, and a chip with the
  mark and the short name of who or what started the task
  ([Who started a task](tasks.md#who-started-a-task)).
  Under them stand the answer (the choice that was taken, with a capital first letter, or
  **Answered** where the log has none; the stage and the gate's question are its title), who gave
  it, and under that the words of the answer
  in quotation marks, when they are more than the choice itself. At the far end is how long ago:
  `1h ago`, `Yesterday`, `4d ago`, and from a week on the day (`Nov 24`, with the year when it is
  another); the exact time and how long the gate had waited are its title.
- **The foot of the card**: "Showing 20 of 44 answered gates of storefront", and **Show 20 more**,
  which brings the next twenty (fewer when fewer are left).

The answer is drawn by where it sent the task, which the runtime recorded when it chose the edge
after the gate:

| The answer is | When |
| --- | --- |
| Green, with a check | The edge the runtime took after the answer was not a send-back: the task went on |
| Orange, with an arrow back | The runtime recorded that edge as a send-back (`kickback` on `edge.chosen`): to a stage the task entered no later than the gate's own, or after an answer the blueprint declares as rework. An answer that takes the next step once more (a failed landing tried again) sent the task on, and is green; a log written by runtime 0.2.8 or an earlier one marks it as a send-back, and is drawn as it says |
| On a neutral ground | The log has no edge for the answer: the task was cancelled at the gate, the log is older, or another gate of the stage was still open |

Who gave an answer is said in one of these ways, and only the first is drawn as a person, with the
initial of the name on a round mark:

| The row says | When |
| --- | --- |
| `alex` · in a terminal, in the control room, through an MCP client | The log says a person answered, and by which way. A click in the control room is no typed answer and is a person's all the same: the server records one only for a session that acts as a person |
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

## Answering in the card

**Answer** on a card shows the gate's form inside the card, under a line: the answers the gate
takes, one card each with the first the session may give chosen, a **Note**, and **Answer** in
black. One form is shown at a time, and the address keeps which (`answer=<gate id>`, written without
a step of the way back), so a reload shows it again; **Answer** on the card hides it. The form is
the one of the task's page without its criteria and without **Send back to…**, and it is sent the
same way, `POST /api/act/answer` ([Acting from the page](../ui.md#acting-from-the-page)).

A note that was not sent is kept in the browser for its gate, and is there after a reload and in the
form on the task's page ([a field that keeps its draft](new-task.md#a-field-that-keeps-its-draft)).

What the form lets a session do is what the server says of that session at that gate
(`GET /api/session/gate/<gate id>`), asked when the form is shown:

| The session | The form |
| --- | --- |
| acts as a person | Every answer can be chosen |
| acts as a delegate | Says **As `<name>`, a delegate**; an answer the machine's config does not let it give is drawn and cannot be chosen. A gate it may not answer at all is as for a session that only reads |
| may not answer (`--read-only`, an access token, an agent's session that names no delegate) | Says **Read only**; **Answer** is off, and under it stand the `ofs answer` command for what is chosen and written, with **Copy**, and the server's reason |

Where the server says the chosen answer may change the task's criteria, the form says that an
answer from here leaves them as they are, and **Change the criteria on the task's page** beside
**Answer** leads to the form that has the editor. There is one editor of criteria, on the task's
page.

After **Answer** the button shows that it works, and nothing is drawn as answered on a guess. When
the server took the answer the page reads its lists again: the card leaves **Open**, the tab's count
and the sidebar's change, and the gate leads **Answered**, as a person's answer given in the control
room. A card that leaves because its gate was answered from it is not held back while the pointer
is still on it, as other changes are. With no runner alive a toast says that the task goes on when
one starts. An answer the server refuses stays under the form with its reason and the command; one
that comes too late (the gate was answered elsewhere, its task ended) is said in a toast, and the
card leaves.

## A version

When the factory has a mark that a person gives, a released version has **one** card in **Open**, however many
tasks are in it ([`execution.md`](../execution.md#marking-a-version-done)): its name, how many tasks
there are to try, how long ago it was released, and **Try it**. The tab counts it as one. A newer
version takes its place, with the tasks of both. With a filter for a gate or for who started a task the
card is not shown, since a version has neither.

The card leads to `/<factory>/inbox/<version>` (the commit in place of the name where two that wait have
the same one, or where the name has another character than letters, digits and `. _ ~ + -`). The server answers it with the page,
so a reload, a new window and a pasted address work:

- **The head**: the version, the last state all its tasks have reached (**Released** when there is none), and the count.
- **A row for each task**: a round mark, the task's name as a link to it, and one line of what to try.
  **Something is wrong** turns the mark into a red cross and opens a note under the row; pressed again it takes that back.
  A note is kept in the browser until it is sent.
- **One button** for the whole, which says what it does: **Mark 1.4.0 done**, **Mark 3 done, reopen 1** or
  **Reopen 4**. With a note that is empty it sends nothing, and leads to that note.

After the button the page is the list again, without the card. With no runner alive a toast says that
what was reopened goes on when one starts. A refused answer stays on the page with its reason and the
`ofs done` command. A version that does not wait says so, with what ends the wait, and leads to the one that does. A session that may
not act has the button off, with the command and the reason.

It brought `VersionCheck` and `WaitingVersions` to the kit (`app/src/kit/version-check.tsx`,
`/workbench?section=version-check`): the version whole, and its card among what waits.

The Dashboard, the sidebar's count and the toasts are about gates and do not show a version.

## What the page asks for

For its lists the page asks the server one thing, `GET /api/inbox`. It takes, beside `answered` (how many answered gates, 200 at most) and `offset`:

| Parameter | Narrows to |
| --- | --- |
| `factory` | The gates of the factory with that id, open and answered. An id that is not registered is a 404 |
| `gate` | Answered gates of that name |
| `by` | `person`, `delegate`, `script` (a script, the runtime or an agent) or `unrecorded` |
| `started` | `manual` (a person), `agent`, or `by:<automation>` |
| `days` | Answered in the last so many days, 3660 at most; 0 is no range |

The answer's `versions` are the released versions that wait, the oldest first, of the factory asked for or of all.
Nothing but `factory` narrows them, and the field is absent when none waits. The types are in
`src/ui/server/api/version-types.ts`.

A value that names nothing is a 400. Its answer says more than before, all of it in fields an older
page does not read: `who` of each answered gate (`kind`, and `name` and `via` where the log has
them), `startedBy` of each gate, `direction` of an answered gate (`on` or `back`, absent where the
log has no edge for the answer), `createdBy` (the actor on the task's `task.created`: `kind`, `name`,
`via`), and `answeredGates` and `answeredStarts`, the names there are to narrow by. `answeredTotal` and `answeredNext` are of what the filters leave.
`nearMatches` are the failed and cancelled tasks whose
[near match](../cli.md#a-near-match) waits for an answer, oldest first, of the factory asked for: the
task (`factory`, `taskId`, `ticket`, `name`, `taskTitle`, `status`) and `nearMatch`, as the task's
detail (`GET /api/task/<id>`) has it: the commit, the counts and the bounded list of lines that differ.
It is absent when none waits, no filter but `factory` narrows it, and this page does not draw it yet. The types are in
`src/ui/server/api/inbox-history-types.ts`.

At 1440 pixels wide, as in the design: the lines about the page are 620 wide and three lines, the
way back is 36 high, the tabs are 28 high and begin where the title does, and the filters are 32
high, 16 under the lines. The card of the answers begins 16 under the filters, 34 from the sidebar,
and its rows are 17 inside it. A row of two lines is 81 high: 14 over and under, the gate's name 23
high with its line, the answer 21 high 8 under it, the mark of who answered 20 across. An open
gate's card is 75 high and 16 under the filters; its square is 14 across and its button 32 high. The
design draws one card; the 8 between two is this page's choice.

It brought two parts to the kit, each with a section of the workbench: **`AnswerList`**
(`app/src/kit/answer-list.tsx`, `/workbench?section=answer-list`), the card of answered gates with
its foot, and **`OpenGates`** (`app/src/kit/open-gates.tsx`, `/workbench?section=open-gates`), the
cards of the gates that wait, with `answering` for cards whose gates are answered where they are
listed (the states **Answerable**). `GateForm` of `kit/gate-card.tsx` is the body of a gate's form
where its card is not. Four parts have one way more of being drawn, each with a state on the
workbench: `ButtonLink` with `back` (an arrow, 13.5 pixels) or `icon`, `StateTabs` with `flush`
(the first tab begins where a title over it does), `PageHead` with `lead` (the lines as a lead, 620
wide) and `ListPage` with `head` (a head of the page's own, 16 over the tabs and the list).

The page asks for the gates once the server has named the factory of the address: an address that
names no factory shows "Not found" and asks for nothing.

Nothing of the design's page is drawn switched off: **Review gate** leads to the task, where a gate
is answered.

These things of the design are not there, or not as the design has them:

- The page is called **Inbox** and not "Gates", as the owner named it.
- The count of the open gates stands on the **Open** tab, as the design has it there, and not a
  second time beside the title.
- The answer is the gate's own word for the choice (**Approve**, **Reject**); the design's "Send
  back to spec" is a sentence the log does not hold. Its colour is the design's.
- The chip says **Agent** and names the agent only where the log does: the runtime records
  `agent` for a client that gives no role, not the name of the client's product.
- "in this app" is **in the control room**, and a delegate is "a delegate, not a person": the log
  does not say that a delegate is a script.
- Measured against the design at 1440 wide, with the top bars on one line, this is left: the page's
  area begins 0.4 further left and ends 1 further right (the frame's sidebar is 272 wide, the
  design's 273.6); the word in **Tasks** stands 0.5 higher; the lines of the kit's icons are 1.1
  and 1.5 thick, the design's 1.7; the arrows of the filters are a shade darker (100, 98, 101 to
  129, 127, 129), the green ground one step of green lighter (233, 247, 238 to 233, 246, 238), and
  what a delegate or a script is said to be is in the kit's slate (74, 74, 85 to 85, 98, 122).
- A time from a week on is a day of the calendar, as in the design; within the week it is a count.
