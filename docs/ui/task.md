# The page of a task

A page of the new control room ([`ui.md`](../ui.md#the-new-control-room---next)), in
[`app/src/pages/task/`](../../app/src/pages/task).

`/<factory>/tasks/<task>` is the page of one task. It has no title of the frame's: the task's name is
its heading. It reads the task (`/api/task/<id>`) and the map of the task's factory
(`/api/factory/<id>`), is drawn when both have answered, and is read again at every event of the
task; what arrives moves nothing. It has two columns, the left one 667 wide and the right one 300 in a
window of 1332, 28 apart while the task runs or waits at a gate and 32 apart otherwise, as the
design's boards have them.

On the left, from top to bottom:

- **The way back** to the tasks, and under it **the task's name** (its name; the key people report
  it by when it has none; the first line of its request when it has neither; all it is known by is
  the title of the name). The top bar's crumb and the window's title say the same. The request is
  not in the head: it is the first thing of the timeline.
- **Its state** as a pill (**Waiting on you**, **Running**, **Starting** while a runner has taken
  it and no stage has begun, **Held**, **Failed**, **Completed**, **Queued**, **Cancelled**,
  **Waiting to run again**), a pill **Resolved** when a person marked it so, the chip that says how
  it was started, as on the Dashboard, and in words who started it and how long ago.
- **The request**, in a bubble; of a queued task that an automation started, in a card that names
  the automation and what it asked about.
- **What happened, stage by stage**: for each visit of a stage a line "Worked for 4m 2s", the stage
  with what became of it ("Completed in 4m 2s", "Running for 8m", "Failed after 22m", "Visit 2 · …"),
  and under it the worker that ran it with what the worker said it did (the summary of its accepted
  output; what it ran on, its turns, its checks and its cost are the line's title, and the line
  itself where there is no summary). A stage has the icon and the tint of its kind, by its name:
  triage and review, spec (also plan, design), implement (also build, fix), security; any other has
  a cube on a grey tile. Where a visit took more than one attempt, or its one attempt did not end
  well, each attempt has a line in place of the worker's: its number, how it ended (**Accepted**,
  **Check failed** with the command and its exit code, **Output rejected** with the reason, **Turn
  cut** with the limit and the last activity), and how long it took. A gate
  that was answered is a row in its place: its name, the answer, who gave it and how long it waited. A
  gate that waits is a card in its place: what it asks, what the stage gave it (as Markdown), a note of
  whoever is looking at it, and **Your answer**. What holds the task is a card too. Then come how the
  task ended (the reason of a failure, "Cancelled", and a card **Marked resolved** with who, when,
  the commit and the note), and the stages of the blueprint it has not started. A queued task has a
  card "Nothing has run yet" instead, and one that is starting a card with the stage it starts at
  and the stages ahead, each with its description from the factory's file. A completed task has one line over the list: how long it took,
  and how many stages, gates and workers.
- **The place of a reply** to the worker, switched off; before the first stage has begun, one line
  that says a reply can be written then.

A queued task whose machine has no runner alive has a strip over the page that says so, with
**Start runner**: it starts one for a session that acts as a person, and shows `ofs start` to
any other ([Starting and stopping the runner](dashboard.md#starting-and-stopping-the-runner)).

On the right: a card of **facts** (status, who started it, the stage under its scopes, the attempt
under way or the attempts of the last visit, and the visits, with their limits, the gates that were
answered while the task runs, who resolved it and the commit they named, the worker and its model, the branch, the pull request, the digest
of the factory's files with "changed since" when they changed, the cost, when it started and ended),
and **the path through the blueprint**: every stage and gate in the blueprint's order, nested scopes
indented (a gate that has the name of its stage is no row of its own, and the stage's row is the one
that waits), with a green dot for what is passed, a yellow square with a ring where the task waits or is
held, a blue one where it runs, a red one where it failed, and a hollow one for what is ahead. When
the factory's files cannot be read or do not validate the path says "Not available", and the stages
that are not started are left out.

A task that failed or was cancelled has a notice over both columns: where it stopped ("Failed at
unit-tests after 3 of 3 attempts"), why, and on which branch its commits stay. Its actions stand in
the design's order, under the words where they do not fit beside them: **Cancel task** and **Send
back to** the stage before (both switched off), **Mark resolved**, and **Retry from** the stage. A
cancelled task has **Retry from** alone, as its board has, switched off: `ofs retry` takes a failed
task only. The pill of a failed task has a round
dot, as the board has, and not the kit's square; so has the pill of one that runs or starts, in blue. A task that was marked resolved has
one notice instead: who resolved it and when, where the work is, the note, and that its end stays in
its log.

In the top bar the page says where the reader is: the factory, **Tasks** (the way back), and the
task's name. The window's title begins with the task's name too. A row of the Tasks list opens this
page. It is a page of its own, with an entry of its own (`page.ts` of its folder: the list's id, and
`of: "task"`), and gives
the steps through `crumbs`, as the page of a proposal does; the frame asks for them at every
drawing of the page, so they may read the task's name.

The page reads neither the task's `workspace` nor a repository's folder, so it is the same over
the answer that names them by whole paths and the one that names them from the runtime's home.

**The page answers a gate, and changes nothing else.** It answers as whoever started the control
room, with the rights the command line would give them
([`ui.md`](../ui.md#acting-from-the-page-ofs-ui---next-ofs-start---serve)); the design's PIN and
its unlock step are not built and not drawn (the owner dropped the PIN). The form of a gate that
waits is the design's: **Your answer** with one card for each of the gate's answers (none for a
gate that takes any words), **Note to** the stage's worker, and the row **Send back to…**
(switched off) and **Answer**. It asks the server what this session may do at this gate
(`GET /api/session/gate/<gate>`) and is drawn by the answer:

| The session | The form |
| --- | --- |
| may answer (a person) | As the design has it. **Answer** sends the chosen answer, and the note as its text when it is not blank (`POST /api/act/answer`) |
| may answer as a delegate | The same, with "As *name*, a delegate" at the end of the line of **Your answer**. An answer the delegate's rule does not allow is a card that cannot be chosen, and says so |
| may not answer (a control room an agent started without a delegate, one started with `--read-only`, a delegate with no rule for this gate, a hosted one) | Marked **Read only**, with **Answer** switched off. Directly under the row is the command for the answer that is chosen, with the note as its text (`ofs answer <gate> <answer> --text '<note>'`, quoted for a shell), and the server's reason |

From the click until the page has read the task again, **Answer** shows the mark of something
under way and takes no second click. The page never shows the gate as answered on a guess: it reads
the task again when the server has taken the answer, and the gate becomes a row of what happened
by that read. When no runner is alive a toast says that the task goes on when one starts. An
answer the server refuses changes nothing: its reason stands under the form, said at once to a
screen reader, with the command that gives the same answer from a terminal, and what was chosen
and typed stays. The page then asks again what the session may do and what the task is. When the
gate is no longer open (somebody else answered it, or the task ended), the reason is a toast, and
the page shows the gate as it was answered. A server that was started again has a new token, so the page asks for the session once
more and sends the answer again before it reports a refusal.

**A person's commands.** Five buttons give a command to the server (`POST /api/act/task/...`,
[`ui.md`](../ui.md#acting-from-the-page-ofs-ui---next-ofs-start---serve)), each through the
function its command calls:

| Button | Where | What it does |
| --- | --- | --- |
| **Retry from** a stage | The notice of a failed task | `ofs retry <task>`, at once |
| **Mark resolved** | The notice of a failed task | Opens a form under the notice: a note (required) and a commit (optional, 4 to 40 hexadecimal digits). Its button is off until the note is written; it asks once, then does `ofs resolve <task> --commit <sha> --note '<note>'` |
| **Continue on the new definition** | The card of a held task | `ofs accept <task>`, at once |
| **Cancel task** | The head of a task that has not ended, at the end of the line of its state (a quiet button; no board draws it) | Asks once, then `ofs cancel <task>`: a runner that works on the task stops it. A refusal is a toast |
| **Cancel task** | The card of a held task | Asks once, then `ofs cancel <task>`. Where the factory declares `x-ofs.finally` steps and no runner holds the task, the server runs them before it answers, as the command does |

Whether the session may give them is asked of the server (`GET /api/session/task/<task id>`). A
person may give all of them. A delegate may continue a held task where the machine config lets it
accept for the factory, and nothing else. A session that may not give a command has the button as
before: it opens the command to copy, with the server's reason over it, and the form that marks a
task resolved writes its command and is marked "Read only". Until the server has answered, each
of these buttons is off and says nothing; where it does not answer, each opens its command, as for
a session that may not. While a command is sent its button turns and no other
is taken. After it, the page reads the task again and shows what that read
says; where the task goes on and no runner is alive, a toast says so with `ofs start`. A refusal
stands under the buttons with the command, except one that says the task is not as the page showed
it (404 or 409), which is a toast over the task as it now is.

What the design has and the control room cannot do yet is drawn where it belongs, switched off, with
the tooltip "Not built yet":

| Control | Where | What it will do |
| --- | --- | --- |
| The pencil | After the task's name | Rename the task |
| **Worked for …** | Over each stage | Open what the worker did in that visit (the stage's own page) |
| **Launched 1 worker** | Under each stage | Open the stage and its attempts |
| **Artifacts** | The first tab of the card of facts | The pull request, the documents, the screenshots, the commits and the changed files |
| **Open full output** | A gate that waits | All of what the stage gave the gate |
| **Send back to…** | The notice of a failed task, and the end of a gate's form | Send the task back to an earlier stage the person picks. The runtime has no such command: a task goes back only along an answer its gate declares, and those answers are choices of the form already |
| **Retry from** a stage | The notice of a cancelled task | The design has it; `ofs retry` takes only a task that failed |
| **Cancel task** | The notice of a failed task | The design has it; `ofs cancel` takes only a task that has not ended |
| **Show output** | Under an attempt that did not end well | The output of the check or the turn. The task's answer does not carry it |
| **Open on GitHub** | The notice of a resolved task | Open the commit. It is a link where the task has a pull request |
| **Queue** | The facts of a queued task | Its place among the queued tasks, which the task's answer does not say |
| **Keep the old definition for this task** | The card of a held task | Go on under the files the task started with |
| **View changes** | The card of a held task | What changed in the factory's files |
| The reply, its history, its file and its send button | Under what happened | Write to the worker |
| **Scorers**, **Summary** | A completed task | Each is a card that says "Not built yet" |

**Criteria at a gate.** Where the server says an answer may change the task's criteria
(`criteria` in `GET /api/session/gate/<gate id>`: an answer that sends the task back to work, or
one that approves criteria the factory proposed), the form shows them under that answer, and only
under it: each criterion a row with its id, **Change** (a field for its words, kept with **Done**)
and **Remove** (struck through, **Keep** takes it back), and under the rows a field that adds one.
A line says how many changes go with the answer. Nothing is sent until **Answer**: the answer then
carries the single changes (`removeCriteria`, `changeCriteria`, `addCriteria`), as
`ofs answer --remove-criterion`, `--change-criterion` and `--add-criterion` do, and the list is in
force when the server has taken it. Changes made under one answer do not go with another that may
carry none. The same words are added once. No board draws this form: its rows are the kit's
(`kit/gate-criteria.tsx`), with the kit's field and buttons.

What the design has and the page leaves out, because the runtime has no such data, and nothing is
made up for it:

- **The PIN and the lock** (the boards `LockedActions` and `PinUnlock`): who may act is decided by
  who started the control room, so there is nothing to unlock.
- **Blocked**: a task that something outside the factory blocks. The runtime has no such state.
- **The assessment of a gate** (what an autonomy policy would have answered, and why).
- **The description of each answer of a gate** ("spec starts with the scope as proposed"), and the
  chips under what the stage gave ("Risk: low", "3 files"). A gate has the names of its answers only.
- **The output of an attempt, and the sentence after its exit code** ("2 high vulnerabilities").
  The log keeps the output as a file of its own, which the task's answer does not carry.
- **What a worker is doing now** ("Turn 3 · read …") under a stage that runs.
- **The gates in the list of a starting task**, and "1 ahead" in the pill of a queued one.
- **The files that changed in a held task's factory**, and the commit they changed at. A hold has the
  two digests only.
- **Commits and changed lines.** The task's answer has neither.

Owed to the design, and not built yet:

- **The narrow window** (the design's board `NarrowRun`): there the facts are a panel over the
  page that a button in the head opens and closes. At 1024 the frame's sidebar is a rail and both
  columns stand, and where the window has no room for both the right one goes under the left one.
- **The sizes of the form that marks a task resolved** (the board `ResolveReadOnly`): the form has
  the board's fields and order, and not yet its measures.
- **The Evidence and Documents views** (the boards `RunEvidence` and `RunReview`): under the head
  stands the design's row of tabs, **Timeline** chosen, and **Evidence** and **Documents** switched
  off with "Not built yet" and no counts. The row is the kit's `Tabs`, whose type is 14 pixels with 16
  between tabs where the boards have 13.5 and 22: the kit has no size for it that leaves other
  pages as they are. Evidence is where the design lists the acceptance
  criteria (the list in force with its ids, the proofs, which criterion each proves, "3 of 3
  proven"); outside a gate's form the page reads no criteria until that view is built, and
  `GET /api/task/<id>` of the new server carries neither `criteria` nor `criteriaHistory`.
- **The history of a criterion** (when it was added, changed or removed, at which gate and by
  whom): the task's record has it (`criteriaHistory`), and no board draws it yet.

Three places take what a plugin gives (`docs/design/contributions.md`, "What is built"),
and are absent for a factory without a plugin: one line under the task's state for each view's
summary, a panel under what happened for each view, and under those "Observed by plugins", the
rows of what plugins observed of the task at their own time, each marked with the plugin's name.
They are read with one request of their own (`/api/contributions?factory=<id>&task=<id>`), after
the page: the page never waits for it. Views are drawn by the one renderer of views.

For this page the task's answer says two things more, both optional, so that an older server's answer
is still read: `answeredGates` (the gates that were answered, in the order they opened, as the Inbox
gives an answered gate) and `startedBy` (as in the overview). Each visit of a stage may say its
`attempts`: for each its number, when it began and ended, how it ended (`accepted`, `check-failed`,
`rejected`, `cut`), and what the log says of that end (the check and its exit code, the reason, the
limit and the last activity, the summary of the accepted output).
