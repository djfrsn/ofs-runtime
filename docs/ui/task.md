# The page of a task

A page of the control room ([`ui.md`](../ui.md#the-page)), in
[`app/src/pages/task/`](../../app/src/pages/task).

`/<factory>/tasks/<task>` is the page of one task. It has no title of the frame's: the task's name is
its heading. It reads the task (`/api/task/<id>`) and the map of the task's factory
(`/api/factory/<id>`), is drawn when both have answered, and is read again at every event of the
task; what arrives moves nothing. It has two columns, the left one at most 780 wide and the right one
300 to 360, 28 apart while the task runs or waits at a gate and 32 apart otherwise. In a wider window
it stands in the middle of the room beside the sidebar.

The page is as high as the page area, and only [the timeline scrolls](#the-window-of-the-timeline): the
title, the right column and the box of a reply stay in place. The timeline is at least 320 high: where
the page area has less room for it the page scrolls too, and the box of a reply, or what the task asks,
stays in sight at its bottom. What the task asks stands right under a timeline that is lower than its
room: the timeline is then as high as its rows. The Evidence view, and what opens in the
place of the timeline, scroll in the same place. A right column higher than the page scrolls by itself.
In a window under 1220 pixels the page has one column, and the right one begins under the box of a
reply, where the page area scrolls to it. That column stands in the middle too.

On the left, from top to bottom:

- **The way back** to the tasks, and under it **the task's title** (the start of its request, lighter,
  until it has one; all it is known by is the title of the heading). The top bar's crumb and the window's title say the same.
- **Its state** as a pill (**Waiting on you**, also for a pull request a person must merge,
  **Running**, **Paused** in place of it while no runner
  is there, **Starting** while a runner has taken
  it and no stage has begun, **Held**, **Pausing** and **Paused** with the mark of a held task when somebody
  [paused or stopped it](#a-paused-task), **Failed**, **Completed**, **Queued**, **Cancelled**,
  **Blocked** at a gate that opens only when its worker asks, and
  what it waits for where it is to run a step again: **Waiting for landing slot**), with [the only time of the line](#the-time-of-a-state); a pill
  **Resolved** when the runner found its work in the target branch; a chip with the name of who or
  what started it; and its ticket. While the pointer or the focus is on the chip, and after a press, it
  says how: "Started by agent · Terminal" ([Who started a task](tasks.md#who-started-a-task)).
  A failed or cancelled task whose work seems to have landed has a green pill **Looks finished**
  after its state, until a person answers ([below](#a-task-that-looks-finished)).
  A task a person landed has one green pill in place of both, **Finished by hand**, with the first
  seven characters of the commit where one is recorded.
  Where the factory names states, the pill is [how far the task is in them](#the-states-of-a-task).
- **The rounds** of a task that was opened again, where its factory names states
  ([below](#a-task-that-was-opened-again)).
- **The request**, one line with its first words. A press opens all of it, drawn as Markdown, in a bubble as wide as
  the column that lies over what is under the line and moves nothing; a long one scrolls in it. A second press or
  Escape closes it, and so does going on to something else with the focus. Of a task that an automation started the line says
  "Request from the automation", or "Request from the loop" where it is one, and the bubble names it
  and what it asked about; of what a loop found in the log it says "found in the log".
- **What happened, stage by stage**, of the stage the task is in ([the window](#the-window-of-the-timeline)): for each visit of a stage a line "Worked for 4m 2s", the stage
  with what became of it ("Completed in 4m 2s", "Failed after 22m"; while it is at work the
  state of the task and how long it has lasted, in the words of [its card in the list](tasks.md#the-card-of-a-row)),
  and under it [the worker that ran it](#the-row-of-a-worker). A stage that is visited again says "Visit 2"
  beside its name, and a first visit says nothing. [Each line says one thing](#one-thing-on-a-line). A stage is named as a person reads it: `unit-tests` and
  `early_result` are "Unit tests" and "Early result", here, in every other place that names a stage,
  and on the other pages. The identifier of the factory's file is the title of the name, and stands
  as it is in an address, a command and a filter. A stage has the icon and the tint of its kind, by its name:
  triage, review, spec (also plan, design), implement (also build, fix), security; any other has
  a cube on a grey tile. A stage a review was recorded in has the eye of a review, whatever its name. Opened,
  a stage shows [what happened in it](#what-a-stage-did-delivery-review-waiting-conflict). Where a visit took more than one attempt, or its one attempt did not end
  well, each attempt has a line under the worker's once the stage is open: its number, how it ended (**Accepted**,
  **Check failed** with the command and its exit code, **Output rejected** with the reason, **Turn
  cut** with the limit, and the last activity in its card), and how long it took. A gate
  that was answered is a row in its place: its name and the answer; who gave it, when and how long it waited are in its card. The
  row opens to the question, the answer and the note, drawn as Markdown: open while the row is the
  newest entry, and closed after that, with the note's first words in its card. An
  answer in free words, to a gate without choices, is the answer itself, and the row says "Answered". A
  gate that waits is no row here: it is asked [under the timeline](#what-a-task-asks-a-person). What holds the task is a card too. Then come how the
  task ended (the reason of a failure, "Cancelled"), and how it was settled (below). A stage the task has not started is no row here: the path beside it
  has it when it is ahead. A small step has no row either ([below](#small-steps)). A queued task has a card "Nothing has run yet" instead, with the task that goes first where another does, and one that is starting a card with
  the stage it starts at. A completed task has one line over the list: how long it took;
  how many stages, gates and workers are in its card. The stage a task failed in is open, with the output of the
  failed check of its newest attempt; the attempts before it are closed, and each opens to its own. An attempt no check judged has none.
- **The changed files of the factory**, in a task that has not ended and runs on older ones
  ([below](#when-the-factorys-files-changed)).
- **Summary and complaints**, last in a completed task ([below](#what-a-completed-task-ends-with)).
- **What became of the application's guarantees**, right after the visit that checked them
  ([below](#the-guarantees)).
- **When somebody stepped in** from outside the factory: a card at its time among the stages, with
  what was done, who did it, when, and the words they left. A take, a push, a merge, a rerun, a change
  of the machine's config, a change in the worktree and a note come from `ofs note`; a
  retry, a pause, a stop, a resume and a cancel from their commands, and a cancelled task says by whom where the log has it. A delegate reads "foreman-bot for sam" where the log has
  the person. Closed it is one line that says what was done; its card has who, when and the first of the words, and it opens to all of them. A resolved task ends with **Marked resolved** (the commit and the note), or with **Found
  the work on** the branch when the runner found it, and by what. Only what somebody recorded is here:
  the factory does not notice a push, a merge or a rerun by itself. The words are drawn as plain text,
  and long ones scroll in the card.
- **The box of a reply** to the worker, with the messages on their way to one over it
  ([below](#a-message-to-a-worker)); before the first stage has begun, one line that says a reply can
  be written then.

A queued task whose machine has no runner alive has a strip over the page that says so, and so has one
that was running when its runner stopped. That one is **Paused** wherever its state is shown: its stage
says so in place of its clock, nothing on the page moves, and the title of the word
is "Runner stopped · resumes from last step". This is stored nowhere: the page asks every ten seconds whether a runner is there
(`doing` of `/api/task/<id>/now`), and says **Running** again when one is. A task that waits for a
person or for a time keeps that state. The strip has **Start runner**: it starts one for a session that acts as a person, and shows `ofs start` to
any other ([Starting and stopping the runner](dashboard.md#starting-and-stopping-the-runner)).

On the right: a card of **facts** (status, who started it with [the mark of its kind](tasks.md#who-started-a-task), the stage under its scopes, the attempt
under way or the attempts of the last visit, and the visits, with their limits, the gates that were
answered while the task runs, how often people stepped in and who ("3 · sam"; notes are counted apart), when it was finished or resolved and the commit, the worker and its model, [the branches](#the-branches), the pull request, the digest
of the factory's files with "changed since" when they changed, the cost, the **agent time**, when it started and ended),
and **Stages**, the task's path through the blueprint ([below](#the-path-through-the-blueprint)).

The name of a branch or of a repository stands on one line. One longer than the column loses its start and keeps its
end, for a branch the task's id; the whole name is its tooltip, for the pointer and the focus, and **Copy** after it
copies the whole of it and says that it did.

**Agent time**, after "Cost so far", is how long the task's agent turns took together, judge turns
included: `38m`, and from an hour on `1.4h`. While a turn runs its time is counted too, to the second, and
goes up. What a turn cost is known when it ends, so until the first has ended "Cost so far" says
"After the first turn". How long a task that ended took
from its start to its end is in the row "Ended". Where a turn recorded no time it says so (`≥ 34m · one turn recorded no time`), and a task
without a turn has no such row. A row that would only say that there is nothing is left out.

A task that failed asks what becomes of it [under the timeline](#what-a-task-asks-a-person). One that
was cancelled has a notice over both columns: where it stopped, why, on which branch its commits
stay, and **Retry from** the stage, as its board has. The pill of a failed task has a round
dot, as the board has, and not the kit's square; so has the pill of one that runs or starts, in blue. A task whose work is
done has one notice instead. **Finished by hand**: who landed it and when, the repository, the commit
and the pull request, each a link where its address is known, that it counts as finished with help,
and the first clause of the reason of its own end; what the person wrote stands in the timeline. A
completed task has it too when a merge by hand is recorded. **Resolved by the factory**:
where the runner found the work, and by which of its two signals. **Resolved by** a person: somebody
said that a commit which looked like the task's work is it.

A link to another page opens that page at its top. The browser's Back returns to the place the page
area was scrolled to, as on every page of the control room until it is loaded again; the timeline
opens on the current state again. A link
that stays on the task (to a visit of a stage, a view or a tab) does not take the page to its top.
What it opens may bring a part of itself into sight: a view that opens under **Back to task** that button, and
the address of one event the row of that event.

## The time of a state

"For" is said of a state that goes on, and counts from when it began; "ago" of a task that is over, and
counts from its end. It goes on while the page is open. From an hour on "for" has the minutes too
(`1h 32m`), and from a day on both have the days alone (`3 days`).

| State | Counts from |
| --- | --- |
| Running, Starting | The first sign in the log of a runner at work since the task was started, or since it was retried last (`runSince`): `runner.started`, `turn.started` or `command.started`. A wait in between does not begin it anew. A retried task is `queued` in the store until its first step ends; the page says "Running" as soon as a runner that holds it is at work |
| Waiting on you | When the first of the gates that are open now was opened, or the retry that came after that; of a pull request to merge, when that wait began |
| Queued | When it was started or retried |
| Waiting for something ("Waiting for landing slot · 3m", without "for" before the time) | When it began to wait for what it waits for now; without a runner, when it was looked at last |
| Paused | When its runner stopped or, where that was gone without a word, when its hold on the task ran out. Without a record of either there is no time |
| Held | When what holds it was recorded |
| Completed, Failed, Cancelled | Its end |
| Finished by hand | When a person finished it |

## The states of a task

A factory may name the states its tasks reach, `Tested` or `Merged`
([States of a task](../execution.md#states-of-a-task)). The page then says how far the task is in them, before
all its stages (`app/src/data/task-states.ts` reads `states` of the task). The names are the
factory's; the page adds none. A task of a factory without states, or from before it named any, has
nothing of this, and the page has no empty place for it.

**The pill** names the last state reached, then what happens now: **Tested · Waiting on you**. Before
the first state it says only what happens now. Once the task has completed and every state its
route needs is reached, it is the name of the last one reached alone. A task that ended well and whose mark then came back red says **Merged · Failed**. The
[time](#the-time-of-a-state) stands after the pill. Without room the state's name is cut, never what
happens now. The facts say the same words.

**A press on the pill** lists every state with its mark and how much of what it needs is there ("0 of
2"; **Not needed** where the task's route needs nothing of it). Escape or a press outside closes the
list, and the focus is on the pill again. On a phone the pill is the way to the states: the card of the
stages is under the whole page there.

| Mark | The state |
| --- | --- |
| A check in a circle | Is reached |
| A red cross | Has a stage or a mark that failed |
| A yellow square | Has the stage the task is at, and the task waits on a person |
| A ring in the colour of a run | Is begun |
| A thin ring | Is not come to, or was left by a task that failed or was cancelled |

### A task that was opened again

A task in its second [round](../execution.md#rounds) or a later one has a pill **Round 2** after its state.
Under the head the rounds before are one row that opens: **Round 1**, and at its end the states it
reached ("Tested, merged"), or how it ended where it reached none. Opened it has each state with its mark and
count, and what failed with its reason. Under it a row **Reopened** says why the round began and how long
ago: the check that failed, as a link where one was given with it, or else the first words of the person's
comment. The server reads both from the log (`rounds` of the task, `src/ui/server/api/rounds.ts`); a
mark that came after a round ended counts for that round until the next one begins.

## The window of the timeline

The timeline (`timeline.tsx`) shows the visit of the stage the task is in, with what came after that visit began; of a
task that ended, its last. What holds the task, and a message that was never delivered, are on it whatever came
after them. The page opens at the end of it, which is the newest row, and follows it. A newest row higher than the
window is shown from its start and followed from there: the next row
comes into sight by itself. Who reads on in such a row stays where they are, as who scrolled up does.

- **Every row is closed but the newest**, the rows of a stage that was opened, and a message that was
  never delivered. The newest is the
  last by its time over the timeline and [the messages on their way](#a-message-to-a-worker).
- **The earlier stages** are one row at the start of the timeline, "7 earlier stages", which counts the
  visits that are not shown; a [small step](#small-steps) is not counted, and with none there is no row.
  A press brings back all of them, in order and each closed, and the row is then open and says how many
  the next press takes away: all of them, also those that a person opened. They come above the newest stage. Where
  that is shorter than the window, the window goes to its beginning, so the row that was pressed and the
  stages under it are in sight. One that fills the window stays where it is on the screen, and who followed
  it goes on following. A stage that ends while the row is open
  stays, closed.
- **An earlier stage** alone opens from [the path](#the-path-through-the-blueprint). It is the same state:
  the row counts it no more, and counts it again once the path takes it away. Where the page has one
  column the path is out of sight, under the timeline, and the head has the pull request's mark too.
- **Who scrolled up stays** where they are when something arrives, and what they see neither closes
  nor leaves until they are back at the newest row. A button over the end of the timeline says "3 new", or is
  only an arrow while nothing is new. It leads to the newest row, at once for who asked for less
  movement, and puts the focus in the timeline.
- **An open [conversation](#the-row-of-a-worker) in sight** counts as reading: rows that arrive do not move it, and
  the timeline follows them again once the reader is at its end with no conversation in sight. The button to the
  newest row stands at the side then, for the conversation has its own in the middle.
- **A link to an earlier stage**, `?open=<n>`, `n` being the visit's place among the task's visits,
  opens that visit in the timeline and begins there. One to a [small step](#small-steps) opens the
  step whose row names it, and one to a visit the task does not have opens the page as ever.
- **By the keyboard** the timeline is one stop, where the arrows, Page Up, Page Down, Home and End
  scroll it. The button comes after what is in it, and the path after the box of a reply.

In the top bar the page says where the reader is: **Tasks** (the way back) and the task's name, whole
at the pointer and the focus where it is cut. The factory is not named there. The window's title begins with the task's name too. A row of the Tasks list opens this
page. It is a page of its own, with an entry of its own (`page.ts` of its folder: the list's id, and
`of: "task"`), and gives
the steps through `crumbs`, as the page of a proposal does; the frame asks for them at every
drawing of the page, so they may read the task's name.

The page reads neither the task's `workspace` nor a repository's folder, so it is the same over
the answer that names them by whole paths and the one that names them from the runtime's home.

### What a task asks a person

While a task waits for a person, what it asks stands under the timeline **in the place of the message
box** (`question.tsx`), and the box is back, with the words that were in it, once it is answered. The
question is the largest text of its box. Under it is a row for each thing that is known, closed to
one line; at its foot are the note and a button for each answer, which are always in sight, on a low
window too. A row that opens makes the box higher, up to half of the window; then the rows scroll
between the question and the answers. On a phone the rows are behind one press, **Details**, so that part of
the timeline is in sight over the question.

| What is asked | The question | The rows |
| --- | --- | --- |
| A gate of the blueprint | Its last sentence where that ends with a question mark, else its first. The rest is the row **Context**, in the lines and with the marks it was written in: a gate's text is no Markdown | **Built** (what the last stage with a commit says it did), **Review** (verdict, risk, reviewer, findings), what the stage gave the gate, **Criteria** and **Checks** (those of the pull request, or the ones the runtime ran) |
| What a worker asked in the middle of its work, at a gate that opens only when it asks (`/api/task/<id>/blocked` names those). One the factory opens by itself is a gate of the blueprint, also where the worker asked for it early | The same | The parts its text names, such as "Recommended:" or "Why it stopped:" at the start of a line, and **Commits**. A text that names none is shown as it is, open |
| A task that failed, until it is retried or settled | The check that failed and its stage | **Reason**, **Last attempt** with how many of how many, **Before that**, and **Kept**: the commits, or the branch |
| A task that stopped at a checkpoint | **Reached checkpoint** and its name | **Ran** and **Still ahead** ([below](#at-a-checkpoint)) |

A question of more than 120 characters is cut in the head and is whole under it. What the stage gave
is, where it is a JSON object, a row for each of its fields in words (`leftOut` is **Left out**; a
list says how many it has and what they are called), and the row **JSON** with the text as it was
given. Any other text is the row **Output**, as Markdown. Where the gate's stage is the one that
reviewed, the fields the row **Review** and the row **Criteria** say already have no row of their own.
Where an answer may change the criteria, the row **Criteria** says how many were met too, and is where
they are changed.
A thing the task's record does not have has no row. Who is looking at the gate, and what they say, is
the row **Looking**.

Of **several gates** that wait one is shown, the oldest first, with "1 of 2" and the ways to the
others; what was written in one is still there on the way back, and the one stepped to takes the
focus. A task that failed and looks finished
asks that [over the page](#a-task-that-looks-finished) instead, and has the message box.

**The page answers a gate.** It answers as whoever started the control
room, with the rights the command line would give them
([`ui.md`](../ui.md#acting-from-the-page)); the design's PIN and
its unlock step are not built and not drawn (the owner dropped the PIN). Each answer of the gate is a
button that gives it, the first of them the main one, which stands last; a gate that takes any words
has the one button **Answer**. The box asks the server what this session may do at this gate
(`GET /api/session/gate/<gate>`) and is drawn by the answer:

| The session | The answers |
| --- | --- |
| may answer (a person) | A press sends that answer, and the note as its text when it is not blank (`POST /api/act/answer`) |
| may answer as a delegate | The same, with "As *name*, a delegate" over the note. An answer the delegate's rule does not allow is off, and says so |
| may not answer (a control room an agent started without a delegate, one started with `--read-only`, a delegate with no rule for this gate, a hosted one) | Off, under **Read only** and the server's reason. The row **Terminal** has the command of each answer, with the note as its text (`ofs answer <gate> <answer> --text '<note>'`, quoted for a shell) |

The row **Run until** is `ofs answer --to` ([`cli.md`](../cli.md#how-far-a-task-runs-ofs-answer---to)):
how far the task runs from an answer on. The page asks the server what each answer of the gate can
do (`GET /api/gate/<gate>/run-until`). Closed, the row says the target; open, it has a card for each
place the answer can send the task to, and under them **What happens next**, the way to the chosen
one with what becomes of each stage, gate and checkpoint on it. Answers that send the task the same
ways share a row; where they do not, each row says which answers it goes with.

| The card | What the answer does |
| --- | --- |
| **Next gate**, chosen until the person picks another | What the command does without `--to`: the task goes on until a gate opens. While a target of an earlier answer stands, the card says **Keep** and names it, and the way is the one to it |
| **Next stage** | `--to next` |
| The name of a checkpoint | `--to <checkpoint>`, one card for each checkpoint of the factory |
| **The pull request** | `--to pull-request`, in a factory with a stage that delivers |

A target the chosen answer cannot name (the task has been there, or no way leads there any more)
is a card that cannot be chosen, marked "Not with this answer"; a press on it shows the sentence the
command would refuse it with. An answer that ends the task has no such row, and goes without a target. The way is read
from the factory's file, not from what the task will choose: where a stage has more than one way on,
every one is followed, and the summary says that the task decides its way. A gate with a condition
is drawn as one that stops the task, though it may stay closed. The design's "Recommended" mark and
its note of a gate that always stops are not drawn: a factory's file can say neither.

Who may choose is the command's rule. A person chooses, and the target goes with the answer (`to`
of `POST /api/act/answer`); the server refuses what the command refuses, in the same words. A
delegate is shown what its answer does with every other card off, the reason ("Only a person says
how far a task runs") and an example of the command for a person's terminal; its answer carries no
target. A session that may not answer chooses for the command in the row **Terminal**, which then names the
target (`ofs answer <gate> <answer> --to <target>`). A gate whose ways the server cannot give (one
opened by an older version, or a task whose copy of the factory is gone) has the reason in the row
and no cards.

Where the task stops, the runtime opens its gate `run-to`. Where no checkpoint of the factory
stood when the task stopped (after the next stage, at the pull request; one that a person accepted
into the factory later does not count), it is an ordinary gate on the page: its question says how far the task ran and because of
which answer, and it has the same rows. The page does not say on the row of an answered gate
which target went with it.

#### At a checkpoint

At a checkpoint of the factory the box says more than that gate does
(`GET /api/task/<id>/checkpoints`): **Reached checkpoint** and its name, and since when. The row
**Ran** has the stages that ended since the answer that sent the task there, and once open the files
changed, the checks and the cost since then; **Still ahead** has the stages, gates and
checkpoints the task can come to. Its buttons are the gate's
two answers:

| Button | What it does |
| --- | --- |
| **Iterate at** the stage | Asks for a note, which is required, then `ofs answer <gate> iterate --text '<note>'`: the stage runs again and the task stops here again |
| **Continue to next stage** | `ofs answer <gate> continue --to next`, while a stage is ahead |
| **Continue to the pull request** | `--to pull-request`. In a factory that delivers nothing the button is **Continue**, without a target: the task goes on to the next gate that opens |
| **Every answer and target** | Shows the gate as any other in the same place, for any other target |

A delegate names no target, so it has **Continue** alone, and an answer its rule does not allow is
off. A session that may not answer has the buttons off, with the server's reason, and the commands
in the row **Terminal**.

**On the way there** the timeline has a line for a gate the answer approved ahead, marked
**Pre-approved**, with **Show the answer**, which opens that answer
in the task's events, and in its card the gate whose answer it was; such a gate has no row of an answer, because nobody answered it. A checkpoint
the task went past has the line **Passed checkpoint**, with the answer that sent it on in its card. Beside the task, Metadata has **Run to** (how
far the task runs, and at which gate that was said) and **Checkpoints** (those it came to), and the
path has the checkpoints of the stages on it ([below](#the-path-through-the-blueprint)) and marks a gate that was approved ahead. All of it is
only there for a factory that declares checkpoints, except the mark and the line of a gate approved
ahead, which `--to next` and `--to pull-request` can cause in any factory.

From the click until the page has read the task again, the button that was pressed shows the mark of
something under way and no other answer is taken; the second click of a double click is none. The page never shows the gate as answered on a guess: it reads
the task again when the server has taken the answer, and the gate becomes a row of what happened
by that read. When no runner is alive a toast says that the task goes on when one starts. An
answer the server refuses changes nothing: its reason stands over the note, said at once to a
screen reader, with the command that gives the same answer from a terminal, and what was chosen
and typed stays. The page then asks again what the session may do and what the task is. When the
gate is no longer open (somebody else answered it, or the task ended), the reason is a toast, and
the page shows the gate as it was answered. A server that was started again has a new token, so the page asks for the session once
more and sends the answer again before it reports a refusal.

**A person's commands.** These buttons give a command to the server (`POST /api/act/task/...`,
[`ui.md`](../ui.md#acting-from-the-page)), each through the
function its command calls:

| Button | Where | What it does |
| --- | --- | --- |
| **Retry**, or **Retry from** a stage | What a failed task asks, and the notice of a cancelled one | `ofs retry <task>`, at once for a person. A delegate is asked once, with words that say which step it goes on from, and may write a note (`--note`) |
| **Mark resolved** | What a failed task asks | Opens a form over the rows: a note (required) and a commit (optional, 4 to 40 hexadecimal digits). Its button is off until the note is written; it asks once, then does `ofs resolve <task> --commit <sha> --note '<note>'` |
| **Yes, it's finished** | The question of a task that looks finished | `ofs resolve <task> --confirm <sha>`, at once, with the whole id of the commit on the page |
| **No, it isn't** | The same question | `ofs resolve <task> --refuse <sha>`, at once, with the same id |
| **Continue on the new definition** | The card of [the factory's changed files](#when-the-factorys-files-changed) | `ofs accept <task>`, at once. A refusal stands in the card |
| **Pause** | The head of a task that has not ended and is not paused | Asks once, says which step ends first, and takes a note; then `ofs pause <task>` |
| **Stop** | The head, only while a runner has a step of the task, also while it is pausing | Asks once and says what is cut and what a resume does with it; takes a note; then `ofs stop <task>`. For the command of a stage that does not run again by itself it says that, and gives `--cut-command` |
| **Resume** | The head of a paused task | `ofs resume <task>`, at once |
| **Cancel task** | The head of a task that has not ended, at the end of the line of its state (a quiet button; no board draws it), and the card of the factory's changed files | Asks once, with a field for the reason (`--note`), then `ofs cancel <task>`: a runner that works on the task stops it. A person may leave the reason out; for a delegate the button of the question is off until one is written. Where the factory declares `x-ofs.finally` steps and no runner holds the task, the server runs them before it answers, as the command does. A refusal is a toast |

Whether the session may give them is asked of the server for each (`GET /api/session/task/<task
id>`). A person may give all of them. **A delegate's control room** may do what the same delegate
may with `--as` in a terminal: continue a held task where `delegates.<name>.accept` in the machine
config names the factory, and retry, pause, stop, resume, cancel, resolve and write [a message](#a-message-to-a-worker)
where a rule of `delegates.<name>.commands` gives it that command there
([`cli.md`](../cli.md#a-delegate-that-is-given-a-command-ofs-retry--reopen--cancel--resolve--say-task---as-delegate)).
The two answers to a task that looks finished go with `resolve`. The log names the delegate. A
session that may not give a command has the button in its place: it opens the command to copy, with
the server's reason over it, which for a delegate names the rule that is missing, and the form that marks a
task resolved writes its command and is marked "Read only". Until the server has answered, each
of these buttons is off and says nothing; where it does not answer, each opens its command, as for
a session that may not. While a command is sent its button turns and no other
is taken. After it, the page reads the task again and shows what that read
says; where the task goes on and no runner is alive, a toast says so with `ofs start`. A refusal
stands beside the buttons with the command (a message is refused [in its box](#a-message-to-a-worker)), except one that says the task is not as the page showed
it (404 or 409), which is a toast over the task as it now is. What was written in the question of
**Cancel task** or **Retry** is still there when it is opened again after **Not now**, or after
a command that was refused or could not be sent. The page of another task starts without it.

**The title of the task** is changed where it stands. The pencil after it opens the field **Title**,
which counts its characters (`45/70`) and takes no more than 70; a longer one from before can be
opened, and is saved once it is short enough. A task without a title opens an empty field with what
stands in for one as its placeholder. **Enter** saves it (`ofs rename <task> "<name>"`), **Escape** leaves it as it was, and an
empty title takes it away, so the task is called by the first line of its request again. Once the server has taken it, the title, the way to the task in the top bar, the sidebar
and the list of tasks have the new name with no reload. A title the server refuses (more than 70
characters among others) stays in the field with the reason under it. Whoever may start a task from this control
room may rename one, in any state of the task, and no rule of a delegate is needed; for a session
that may not, the pencil opens the command to copy, with the reason. The ticket does not change: it
names the branch.

**Criteria at a gate.** Where the server says an answer may change the task's criteria
(`criteria` in `GET /api/session/gate/<gate id>`: an answer that sends the task back to work, or
one that approves criteria the factory proposed), they are the row **Criteria**, which names that answer: each criterion a row with its id, **Change** (a field for its words, kept with **Done**)
and **Remove** (struck through, **Keep** takes it back), and under the rows a field that adds one.
The row says how many changes there are. Nothing is sent until the answer is given: it then
carries the single changes (`removeCriteria`, `changeCriteria`, `addCriteria`), as
`ofs answer --remove-criterion`, `--change-criterion` and `--add-criterion` do, and the list is in
force when the server has taken it. Changes do not go with an answer that may
carry none. The same words are added once. No board draws this form: its rows are the kit's
(`kit/gate-criteria.tsx`), with the kit's field and buttons.

What the design has and the page leaves out, because the runtime has no such data, and nothing is
made up for it:

- **The PIN and the lock** (the boards `LockedActions` and `PinUnlock`): who may act is decided by
  who started the control room, so there is nothing to unlock.
- **A task that something outside the factory blocks.** The runtime has no such state: **Blocked** is a worker that stopped to ask.
- **The assessment of a gate** (what an autonomy policy would have answered, and why).
- **The description of each answer of a gate** ("spec starts with the scope as proposed"), and the
  chips under what the stage gave ("Risk: low", "3 files"). A gate has the names of its answers only.
- **The sentence after the exit code of an attempt** ("2 high vulnerabilities"). Its output has it.
- **What a worker is doing now** ("Turn 3 · read …") under a stage that runs.
- **"1 ahead"** in the pill of a queued task.
- **The commit a factory's files changed at.** A task has the digest of its copy only.
- **"Keep the old definition for this task"**: a task keeps its own copy of the files by itself, so there is
  nothing to choose.
- **What the control room cannot do yet.** Nothing on this page is drawn switched off to say that it is not
  built: a picture by itself, a commit on its forge where no address is known, two versions of a document side
  by side, a file in a message.
- **More of a step-in than its record says.** The commits of a push as such, with their titles, how the checks
  of a rerun ended, where a merge went, what a setting was before and after, and who a delegate acted
  for when it recorded a take or a note: the log has the words that were left, and none of these.

Owed to the design, and not built yet:

- **The narrow window** (the design's board `NarrowRun`): there the facts are a panel over the
  page that a button in the head opens and closes. Here the right column goes under the left one in a window under 1220 pixels.
- **The sizes of the form that marks a task resolved** (the board `ResolveReadOnly`): the form has
  the board's fields and order, and not yet its measures.
- **The row of tabs** is the kit's `Tabs`, whose type is 14 pixels with 16 between tabs where the
  boards have 13.5 and 22: the kit has no size for it that leaves other pages as they are. The
  Evidence tab has no count (the board's is the number of proofs).

## A paused task

A task somebody paused or stopped has a card among its rows that says who paused or stopped it, how long ago and the note.
While its last step still runs the card says which one ends first, or is being stopped. An open gate of
it can be answered as ever.

## When the factory's files changed

A task goes on with the copy of the factory's files it started with. When the factory has others by now, a card
in what happened says so while the task has not ended: "The factory changed after this task started", with the
digest it runs on and the one the factory has. Under it is a row for each file that differs, with the lines
put in and taken away, which opens to them, or a mark for one that is new or gone. A queued task has the card too, under "Nothing has run yet".

`GET /api/task/<id>/factory-change` compares them (`src/runtime/factory-change.ts`). The copy is the
factory as the runtime reads it and not its files, so each side is written out in the same way: a worker's
fields and prompt under its `worker.md`, a stage's prompt under the file the blueprint names, all else under
`factory.yaml`. So the lines show what differs in meaning, and not a comment or the order of the keys. A file
the factory's commands use is only named, as it may hold a secret: opened, its row says that its text is not shown. No
answer names a folder of the machine. Where the copy cannot be compared the card has no rows.

The card has the two choices there are: **Continue on the new definition** and **Cancel task**. A task that
is left alone keeps its copy.

## What a completed task ends with

- **Summary**: what the last stage that wrote one left in `summary` of its outputs, as Markdown, with
  the name of the stage and how long ago. Without one there is no card.
- **Complaints**: what slowed the task's agents down ([`complaints.md`](../complaints.md)), a row
  for each with what it cost in the agent's words, which opens to how it went. Without any there is no card.
- **Report a bug**, in the head of the page, asks what is wrong, how bad it is and of which kind, and records it
  as `ofs qa <task> returned --found '<what>'` does (`POST /api/act/task/qa`). It starts nothing. A session that may not
  has the command to copy.

The task's answer carries `summary` and `complaints` (`src/ui/server/api/told.ts`), and for a queued task
`queue`: its position, of how many, and the task that goes first (`src/ui/server/api/queue-place.ts`), which
are the row **Queue** and the card "Nothing has run yet". The order is the one the runner takes them in, in the task's own factory.
While the factory's [queue](../queue.md) decides whose turn it is there is no `queue`, no row and no name in the
card: the next slot goes to a lane, by what runs when it frees.

## A task that looks finished

A task that failed or was cancelled may have its work in the target branch all the same, with small
differences. Where the runner recorded such a commit ([`cli.md`](../cli.md#a-near-match)) and nobody
has answered for it, a card stands over both columns, in place of what the failure asks or its notice:

- **What is asked**: "This failed task looks finished" (or "cancelled"), and the two answers,
  **No, it isn't** and **Yes, it's finished**.
- **The commit**: its branch and repository, its short id, its title, when it was made, and whether
  that was after the task stopped.
- **How much of the task's work is there**, in words, as "41 of 42 changed lines · 98%", and as a bar.
  It says 100% only when every line is there.
- **What differs, in two lists**: the lines that only the task has, which the branch would lose with a
  yes, and the lines that only the commit has. A list shows its first five lines, and the rest behind
  a button. Where the record holds fewer lines or files than there are, the list says how many are
  missing. The sign before a line says whether it was added or removed.
- **What each answer does.** The task keeps its status and stays in every count of failures either way.

After a yes the page has the notice **Resolved by** with who confirmed it, and its timeline has "Looked
finished" and "Marked resolved". After a no the failure has its commands again, and the
timeline says "Not finished", with the commit and who said no in the card of the line. An answer that comes too late changes nothing: the page says that it was not
recorded, why, and shows the task as it now is. Any other refusal leaves the question, with the reason
and the command. A session that may not answer has the command behind each button.

When several tasks look finished the card says "2 of 6", with arrows to the one before and the next, the
most alike first, over all factories. After an answer a line over the page leads to the next one.

On a narrow window (under 900 pixels) the question comes before the task: it stands alone, its answers
stay at the foot of the window, and **Open the task** leads past it. After an answer the page says so
and offers the task and the next one.

At 1440 pixels wide the card is 1103 wide and starts 24 under the top bar, its parts begin 63 inside it,
its answers are 36 high and end 21 inside it, the bar is 8 high and the two lists are 12 apart. At 390
the answers are 50 high.

The design has four things here that the page leaves out, because nothing records them: an explanation of
the difference written by a model, the author of the commit, the number of each line, and a line that
says explanations are switched off.

The parts it brought to the kit are `MatchCheck`, `MatchAlone`, `MatchDone`, `MatchRow` and `MatchMore`
(`kit/match.tsx`), `MatchSides` (`kit/match-lines.tsx`), `MatchRows` for the Dashboard
(`kit/match-rows.tsx`) and `ShareBar` (`kit/progress.tsx`).

## The guarantees

What the last run of the checks of an application's [guarantees](../guarantees.md) found stands
right after the visit it was a part of. The task carries the last run only; the earlier ones are in
its log, and the card says of how many it is the last.

- **All kept** is one line, "6 guarantees kept", which opens to the table. Any other run is a line with
  the count that matters most. The card of the line has each count, after which stage they were checked, and when. It is open while it is the newest row, as every row is.
- **The table** has a row for each guarantee: its id with what it says, its kind (Budget, Ratchet,
  Replay, Stress), its limit or its pin, the number before, the number now, and what became of it. What
  broke comes first, then what has no answer, then the others in the order they ran. A limit has "≤"
  or "≥" where the numbers prove which it is, as the record does not say. A scenario says **Must pass**,
  with its time under it, and **Passed** or **Failed**. The column Before is there only where an earlier
  commit was asked for, and why it has no number stands under the guarantee's name.
- **Under one that broke** are the number against its limit, the checker's own message, the three
  numbers on a line, and **What happens next**: the attempt or the visit the task went to with it, or
  the gate it waits at. That is said once, under the first, as it is of the whole run. It tells what
  the log has: the exit code and the blueprint decide where a task goes, not the findings.
- **One that was not measured**, or not judged, is neither red nor green, and says why.
- **Nothing was checked**: the errors of the checker (a mistake in the application's file), or why
  its answer cannot be read.
- **Among the facts**, a line **Guarantees** has the counts. A task with no run in its log has no such
  line, and the page shows nothing of guarantees.

Every text of a finding is the application's and is drawn as plain text. On a narrow window (under 900
pixels) the rows are stacked, each with its kind, limit and numbers in one line.

A guarantee that broke at a stage's last visit opens the gate `visit-limit`
([`execution.md`](../execution.md)). It is an ordinary gate: it is asked [under the
timeline](#what-a-task-asks-a-person), and its answers are the ones the runtime takes.

At 1440 pixels wide the card is 775 wide with a tile of 24, and its columns begin 26, 241, 323, 445, 526
and 607 inside it.

The design has more than the runtime records or can do. Left out:

- **Open in editor**: the record names the check or the stage and not the file.
- **Compare measurements**: a finding has one number for each side, and not the single measurements.
- **Measure again**: no command runs a check of a task by itself.
- **A budget of the task**: its row in the table, the notice that a task is over it with **Accept the
  cost** and **Cancel task**, the cost as "$7.90 of $6.00", the pill of the list and the item in the
  Inbox. The runtime has no limit on what a task may cost. The kind Budget is a limit on a number of
  the application.
- **How often each side was measured, and the tolerance beside a limit** ("main + 5%"): the record has
  the limit that came of it.
- **What will happen if it breaks again, and what the reviewer is told**: nothing records either.
- **The kinds Time, Size and Coverage**: the four kinds are the format's.
- **"None declared"**: the page knows that no run is recorded, and not what the application declares.

The parts it brought to the kit are `Guarantees`, `GuaranteeTable`, `GuaranteeStack`, `GuaranteeProblem`,
`GuaranteePill` and `GuaranteeFact` (`kit/guarantees.tsx`), and `GuaranteeScale`
(`kit/guarantee-scale.tsx`).

## The acceptance criteria

The criteria of a task are read at every moment of its life, from `GET /api/task/<id>/evidence`
(asked for before the page is drawn, with the task and the map, so that nothing moves; a server
without the route leaves the Evidence tab out and the timeline as it was). They are the words of
`ofs show`: the list in force with its ids, who proposed it, at which gate it was approved and by
whom, and what answers at gates did to single criteria.

- **In what happened**, a line stands where the criteria came or changed, and opens to the card in
  place: "Started with 3 acceptance criteria" where the task began with them, "Proposed 3 acceptance
  criteria" under the stage that proposed them, "Approved 3 acceptance criteria at gate criteria"
  after that gate's row, and "Criteria changed at gate ship: added 1, changed 1, removed 1" after a
  gate whose answer changed them. The lines are found by what the log says (the proposal's time, the
  gate and time of each answer), not by the name of a stage. Opening one moves nothing over it; the
  card rises in 160 ms.
- **The card** (there, and in the **Evidence** view): the head counts what is met ("5 of 7 met"),
  and each criterion that was judged is a row of its own, a mark and its first line, cut where it has
  no room. A row opens to the whole criterion, the sentence of the review, and the files and lines
  the review named, each a link that opens the file at that line where the server can open it
  ([A file in the editor](#a-file-in-the-editor)). What is **Not met**, and then what is **Not
  proven** (`shown: false`: nothing shows it either way), stands first and is open; the others are
  closed. A criterion of more than one line, or with a link in it, has its whole text in the opened
  row, and "Proof" over what the review found. A review of before places were recorded is shown as it was written, without
  links. The id of a criterion is not on the card: it is the title of the row, under the pointer.
- **Before a review** the head says "Not reviewed yet", or "Not reviewed since they changed" of a
  list that changed after the last one; each criterion that nothing has judged stands there
  whole, with nothing to open (one a proof has judged, and a removed one, is a row that opens). So do
  the proposed ones while a proposal waits at its gate, under "3 proposed, not in force until gate
  criteria is answered"; a worker that could propose none says why.
- Under a proof plan (docs/proof.md) a proof that passed also makes a criterion met, and one that
  failed not met. The opened row says by which kind of proof, and the row "flagged proof" where a
  test file changed after it. A criterion an answer changed or added says at which gate, by whom and
  when, in the opened row; one that was removed is the last, struck through.
- In what happened the head also says where the list is from, and ends in the way to the Evidence
  view.

On the board the documents also stand under the evidence; the page has them in their own tab and among
the **Artifacts**.

## The evidence

The **Evidence** view (`?view=evidence`) is there for a task that has any: criteria, in force or proposed, a proof
plan, or a decision. Without it there is no tab, and the address opens the timeline. It is, from the top:

- **Proofs**, only where the task runs under a proof plan (docs/proof.md): one row per proof,
  named by the first line of its criterion, its kind and its command, with the run at the base and the run at the
  head, how each ended, and its output, read as text when it is opened. A proof that did not pass
  says why (failed, not proven, needs a person, not collected yet). A test file that changed after
  its proof is flagged with the file and what happened to it. A kept file (a screenshot) is a tile
  with its name, viewport, size and media type: the picture is not drawn in the page, and "Open the
  evidence sheet" opens the sheet that holds it in a new tab.
- **The acceptance criteria**, the card described above.
- **Decisions**, only where one is recorded (`x-ofs.decisions`): the id and what was chosen, what
  was unclear, the alternative, where and at which stage it was recorded, what replaced it, and the
  gates that named it.
- **Integrity**: whether the log verifies, from `GET /api/task/<id>/verify`, asked when the view
  opens. The card is drawn before the answer at its final height; "Verify again" asks once more. A
  server without the route says that it does not compare.

What differs from the board: a flag has no "View change" and a kept file no "Open full size"; a row has no test name (the answer has none);
the screenshot has no picture and no "Matches"; the flag says the file and the base commit, not
how long after the proof it changed.

## The branches

Metadata has the branch the task started from (**Branch**) and the one it lands in (**Lands in**),
each in a row of its own. When a model was asked to choose (`--branch auto`), a line under the branch
says "Agent's choice", "new" for a branch it had made, and its reason; "pending" until it has chosen,
with no name yet; or "No agent's choice" with what was wrong, when the factory's branch was taken
instead. Each row is there only when something recorded says its branch: the task's log, or for
**Lands in** also the base of its last delivery and the one its factory declares. So a task on the
default branch that nobody named has no **Branch**, and **Lands in** from its delivery on: the page
does not guess from the branch the checkout has now. **Task branch** is the task's own branch,
which the work is on.

## The documents

The card beside the task has two tabs, **Artifacts** and **Metadata**, and the address says which is
open: `?side=artifacts` or `?side=metadata`, beside `?view=`. The tab a view opens with adds nothing:
Metadata, and Artifacts for a completed task and for what is opened from its list. So a reload, the way back and a copied
address keep the tab. A task that has no artifact says "No artifacts" there.

The documents of a task are a group of the tab **Artifacts** beside it, under its pull request
(`documents` of the task's answer). Each is a line: its name (an HTML page's title), what it is, and
the stage it is from or who attached it at the start, with its version from the second on. The line
opens the document in the place of the timeline (`?view=documents&doc=<name>`), over the whole width
of the column, with **Back to task** over it; the list stays beside it with the open one marked. The
tab is on for every task: one with nothing yet says so.

The security model is the one of `docs/ui.md`: a
document is never part of the page. An HTML document stands in an `iframe` whose `sandbox`
attribute is `allow-scripts` and nothing else, from `/api/task/<id>/document/<name>?version=n`,
which the server answers to a frame under the document's own policy (`sandbox allow-scripts`,
`default-src 'none'`, inline script and style, `connect-src 'none'`). Its own inline scripts run
there; it has no origin, so no cookie, no storage and nothing of the page; and it can ask the
network for no script, style, picture, frame or call, of this server or of another
(`test/browser/next/task-document-scripts.test.ts` opens a document that tries each and reports
it). What that does not stop is in decision 662: above all a peer connection
(WebRTC), which no policy of a browser refuses today. Markdown and plain text are read as text and
shown preformatted. A video that an HTML document holds as a `data:` address plays in the frame
with the browser's own controls (`test/browser/next/task-documents.test.ts` plays one).

The document that is shown has three parts over and under it. In its bar: its name, its kind, its
version, its size and when it was attached; then its versions (every one is kept, and an earlier
one is chosen from the menu, where the bar and the foot then say only its number), **Open in new
tab**, which opens the document's own address, where the server lets none of its scripts run, and
**Download**, which saves it under its name (`?download=1`); and, for an HTML document, **Expand**
([below](#a-document-that-fills-the-page)). Under the bar, for an HTML document:
**Phone**, **Tablet** and **Desktop**, which show the frame 340 pixels wide with a phone's edge
drawn, 768 pixels wide, or as wide as its place; **Design** and **Source**, the document drawn or
the text it is written in, in the colours of HTML and never as markup; and at the end the line that
it is sandboxed. A text document has no such row. At the foot: who made this version.

A file that a command stage listed and could not attach (`documentsLeftOut` of the task's answer)
stands at the end of the group with the stage and the reason. It cannot be
opened and is not counted. The board has no such state.

What differs from the board: the board's line under the name is an origin of the document's own
(`doc-….ofs.localhost`); the runtime has no such origin, so the line says the document's kind, its
version and when it was attached. The frame has a fixed height and scrolls by itself, where the
board's is as high as its document: a page cannot measure a document it may not reach. The board's
viewer (*ArtifactDesign*) says the frame has no scripts and no network: scripts run, and the line
says only what holds, that the document cannot reach the page. Its head has the document's kind
and stage as pills; the page keeps them as one line of text. Its foot names the worker that made a
version; the task's answer has the stage or the person, and only for the newest.

### A document that fills the page

**Expand**, at the end of the bar of an HTML document, lets it fill the page area; the sidebar and the
top bar stay. A document opens without it, in the place of the timeline. Which kinds can expand is
said in one place, `EXPANDABLE` in `app/src/kit/documents.tsx`: HTML alone now, and any other document
has no such button. Nor has a phone (a window under 640 pixels), where it would gain nothing.

- **The strip** beside it stands for the timeline and the panel. **Timeline** closes the document and
  goes to the timeline; **Artifacts** and **Metadata** put the document back and open that tab beside
  it. The focus is then on the tab.
- **Its size** is said after the choices over it. Phone is 340 pixels, Tablet 768, and Desktop as wide
  as there is room and never under 1280. Where there is less room than that, the document is laid out
  at that width and drawn smaller, and the percentage is said: "1638 px", "1280 px · 72%". Source has
  no size.
- **The way back** is the same button, now **Shrink**, which is always in sight, and Escape, wherever
  the focus is on the page; a list that is open takes the first Escape. The page then stands where it
  stood, each of its parts scrolled as it was, with the focus on **Expand**. A key pressed inside the
  document stays in its frame, so once a reader has clicked into it the button is the way back.
- **What a reader did in it** stays: it is the same frame, and is not loaded again. The document may
  lay itself out anew at its new width, as in any window that changes.
- **It is not in the address.** A reload or a link shows the document as it opens. The foot, with who
  made the version, is not shown while it fills the page.

## The commits and the changed files

At the foot of the tab **Artifacts**, under a line, stands what the task changed: **Commits**, a
button with how many there are, and **Files changed**, a way with how many and, where the pull
request was read, the lines put in and taken away. They are there once the task has a commit.

**Commits** opens a list over the page, and the page under it stays as it is, also when the changed
files are open there. Escape and a click outside close it, and Escape puts the focus back on the button. The address
`?view=commits` is the timeline with the list open; closing it leaves the address of the timeline.
The newest commit is first. A row is its title, its short id, the stage and how long ago:

- **A pushed commit** whose address is known is a link to it on its forge, in a new tab.
- **A commit marked "Local"** has no known address: it was not pushed yet, or went to a forge other
  than github.com. It opens in place: its id with **Copy**, which copies the whole id, the
  stage and the visit it was made in, how many files it changed, and its lines where its size is
  known. **See its files** lists their paths under it: at most 50, which is what the event holds,
  then "and N more".

`GET /api/task/<id>/commits` answers them from the task's own log (`workspace.committed`),
and asks nothing outside this machine. A commit has an address once the log holds a later push of
its repository to github.com (`deliver.pushed`): a commit made since the last push is not on the
forge yet, and of another forge the server knows no address, so its commits are drawn as local ones.

**Files changed** opens in the place of the timeline, as a document does, with **Back to task** over
it (`?view=files`): a card that comes closed, as [every list of the page](#one-line-for-each-list)
does, and says how many files there are. Opened, it has a row for each file, with its path and the
lines put in and taken away. What it shows comes from one of two places, and it says which under the rows:

- **The pull request**, where the task has one and [the one read of the forge](../ui.md#the-one-read-of-the-forge)
  answered: the files, their count and their lines as the forge counts them against the target
  branch. A letter before a name says what became of the file: M changed, A added, D removed, R renamed. One
  answer lists at most 100 files; the count and the sums are of all of them, and the row
  "and N more" says how many are not listed.
- **The task's commits**, without a pull request or where the forge was not read: the paths the
  commits name, each once. This is not a list of what the task itself changed in every case: a
  commit that took in the target branch lists that branch's files with its own, a commit of more
  than 50 files lists 50 ("53+ files"), and no lines and no letters are said.

**A row opens its change under it**, by its arrow or a click anywhere beside the name; the name
itself opens the file ([A file in the editor](#a-file-in-the-editor)). Any number of rows can be
open. The change is read when its row is first opened
([The lines of a changed file](#the-lines-of-a-changed-file)):

- **Its lines**, with their numbers before and after, in the colours of its language. They are drawn
  plain first; a file whose language is not known, and what of one place comes after 2,000 lines,
  stays plain. Long lines scroll in their own box.
- **A long change** comes a part at a time. **Load 192 more** adds the next part below, and says how many lines
  are left when that is more than one part, and in how many places. A strip under the lines closes the file from their end.
  When the task commits meanwhile, or the forge is read for another commit, the lines are read again,
  and parts after the first may have to be loaded again. Which two commits they are between is said
  [below](#the-lines-of-a-changed-file): a commit that is not pushed yet may not be in them.
- **A removed file** says how many lines went, and shows them on **Show them**.
- **A binary file** says its two sizes. Nothing serves the file as it was, so nothing offers to open it.
- **A change that cannot be read**, or is too large, is the sentence the server sends. A file the
  task's change as a whole does not hold says that.

The answers of the server have more than the page draws yet: [the steps ahead](#the-steps-ahead).

The parts are `FileRow` (`kit/commits.tsx`), `FileLines` and `FileSaid` (`kit/file-change.tsx`: what a row
opens to), `ChangeLines` (`kit/change.tsx`: the lines of one file, as an improvement's change
draws them too) and `CommitMenu` (`kit/commit-menu.tsx`).

### A commit's title and size

`GET /api/task/<id>/commits` gives each commit a `title` and a `size`.

- **The title** is the first statement of the `summary` the stage ended that visit with, cut by the
  rule that makes a task's name of its request. A commit has its subject as its title when its
  visit gave no summary, or was committed before the stage ended, because its agent asked for a
  gate.
- **The size** is the lines the commit added and removed, a binary file counting none. The runtime
  records it, and the subject, with the commit. For a commit from before it did, the size is `null`:
  not known. Nothing is worked out afterwards, and such a commit without a summary has no title.

### The lines of a changed file

`GET /api/task/<id>/file-change?repository=<name>&path=<path>` answers what the task changed in one
file. Its `state` says what the answer holds:

- **`lines`**: the places that changed, each with the three lines around it, the name of the
  function it is in where git gives one (`in`), and its lines: `added`, `removed` or `same`, with the
  number before and after the change. A file that was only renamed has no place. At most 400 lines are
  in one answer. `rest` then says how many `lines` and `places` come after them, and the value of `from`
  to ask for them with (`&from=400`); a place that goes on from the part before is marked `continues`. Of a
  line over 2,000 characters the first 2,000 are sent, and `more` counts the others.
- **`binary`**: its size in `bytes`, `before` and `after`, `null` where it was not there. No text.
- **`too-large`**: the change is over the limit of one read, 16 MB of text or 15 seconds. It has its counts and
  no lines.
- **`gone`**: the lines cannot be read, and `why` says so in a sentence, as when the task's commits
  are not on this machine any more, when listing all the files the task changed is itself over
  that limit, or when the log of an old task has its commits and not where its work began. It is an answer (200) and no error.

But for `gone`, the answer says what became of the file (`change`: `changed`, `added`, `removed` or
`renamed`, with the old name in `from`), the lines `added` and `removed` in the whole change, and the two
commits it is between, `base` and `head`. They are the ones the page's counts are of:

- `head` is the commit the forge was last read for, when the page has its counts from the pull request;
  when the task did not push that commit, the last one it pushed. Otherwise it is the newest commit of the task.
- `base` is the commit the task began from, or, once the runtime synced the branch with its
  target (`deliver.synced`), the newest commit of that target the branch holds. That is how the forge and a review measure the change.

With `&visit=<n>` it is the change of one visit alone, between the commit the visit began from and
the one it ended at. `GET /api/task/<id>/visit/<n>/files` lists the files of that change: `state` is
`files`, with how many there are (`count`), the lines `added` and `removed` in all of them, and for
each of the first 200 its `repository`, `path`, `change` and lines; or `gone`, with `why`.

The commits are looked for in the task's worktree, and then in the checkout this machine has for
the repository.

The read runs nothing a repository brings. git compares two commits, never the files on the disk, with no external
diff program and no text conversion, and may fetch nothing. The repository and the path of a request are only
compared with the names in the task's log and in git's list of the files that changed. Any other
name is a 404 that says only that the task changed no such file.

## The steps ahead

`GET /api/task/<id>/steps-ahead` answers the stages a task goes through from where it is when
nothing goes wrong, in order: `at`, the stage it is in or has just left; `steps`, each with its
`stage` and the stages it is nested in (`within`); and `ends`, how the list ends. They are read from the
copy of the blueprint the task runs under, so a change to the factory's files does not change them.

"Nothing goes wrong" is read from a blueprint so. After each stage its edges are taken as the
runtime takes them: the first whose condition holds, else the one without a condition. What a condition reads

- is **known** when the log holds it and the stage it is of does not run again before the choice;
- is known **for a task that goes well** when the runtime itself gives the value its meaning: a review
  approves (`verdict` is `approved`), a delivery has something to deliver, and a gate does not get an answer that
  its stage declares as one that cancels or sends back (`cancel`, `rework`);
- is **not known** otherwise.

When more than one way is left, the ways of something going wrong are put aside:

- an edge the blueprint marks as taken because the target branch moved (`targetMoved`);
- a way back to a stage the task came through;
- a detour, from which every way on comes back to the same choice.

When one way is left, it is the next step. Otherwise the list ends there. So a stage that is reached
only after a failure, a blocked task or a rework is not in the list, unless the task is on its way to it
already. There is one exception to the way back: after a stage that is itself off the usual way, such as a repair, going back may
be the good end, so the choice is left open.

`ends.kind` is one of:

- `end`: the last step is the last of the task.
- `choice`: the blueprint does not settle where the task goes after the stage `after` (left out before
  the first stage), and `between` names the ways. An edge list without conditions, which a worker
  chooses from, ends the list so, and so does a way that goes round.
- `person`: the task is at the limit of a stage's visits, and a person decides.
- `ended`: the task has ended, and `steps` is empty.
- `unread`: the runtime holds no blueprint of the task that this version can read.

## A file in the editor

The file of a review's finding, each place that shows a criterion and each row of **Files changed**
is a link where the server can open that file of the task's workspace in VS Code; what stands there
where it cannot is said below. The first two open at their line. The page stays where it is. The page
asks the server (`GET /api/task/<id>/editor/open?file=…&line=…`), and the server hands
`vscode://file/<path>:<line>` to the system's opener (`open`, `xdg-open`, `start`); its answer is
empty, so the page never learns the path. When it did not work, a toast says why. There is nothing
to configure.

Which names are links is read from `GET /api/task/<id>/editor`. A name that cannot be opened is not
a dead link:

- **On the forge**: a file that was pushed, of a task with a pull request, leads to its place among
  the changes of that pull request, in a new tab; its tooltip says why it does not open here.
- **Otherwise** it is text, and its tooltip says why: the workspace was removed, the workspace has
  no such file now, the name leads outside the workspace, two repositories of the task have a file
  of that name, the control room runs on another machine, or it was started with `OFS_NO_OPEN=1`.

The server takes itself to be on the reader's machine when it is reached at a loopback address. Through
a tunnel that ends at loopback it cannot tell, and the file opens on the server's machine. The files
listed in an opened commit are text.

## The review, the evidence sheet and the screenshots

What the runtime itself makes of a task stands in the tab **Artifacts** with what the task was
given. A task that has none of the three has no line and no group for it.

- **Review**, among the documents and counted with them, once a review of the task was made (a
  skipped review is none): "HTML · from <stage> · <verdict>, N notes", and from the second round on
  how many rounds there were. The count is of the last round; it says "findings" where one of them
  blocks. It opens the page of the task's reviews in the place of the timeline (`?view=review`),
  as a document opens: every round of every review stage with its verdict and its findings.
- **Evidence sheet**, among the documents and counted with them, for a task whose proof plan a
  person approved (`sheet` of `GET /api/task/<id>/evidence`): how many of its proofs passed and how
  many screenshots they kept. It opens the sheet in the same place (`?view=sheet`).
- **Screenshots**, a group of its own with its count, for a task whose proofs kept pictures (the
  files of its proofs with a media type `image/…`): a place for each, side by side, and under it
  **Phone**, **Tablet** or **Desktop** by the width it was taken at (under 600, under 1024, from
  1024), or the file's name where no width is recorded. A place holds no picture: the server serves
  no picture by itself. Each leads to the evidence sheet, which holds the picture. In a task
  with pictures and no sheet they are names that open nothing.

Neither page is stored. `GET /api/task/<id>/review` writes the reviews from the task's log when it
is asked for (`src/deliver/review-html.ts`, the document a delivery may publish with the pull
request), and `GET /api/task/<id>/sheet` does the same for the sheet; each answers 404 for a task
that has none. The page of the task builds neither: it frames each from its own address, in the
frame a document stands in, and the icon at the end of the bar opens the address in a new tab.
Whether a task has a review is read from the course of its visits, which the page has already
asked for, and the sheet and the pictures from its evidence.

What differs from the board: its sheet counts "checks" and the page counts proofs, the word of the
Evidence view; its places hold a drawing of a page and these hold the mark of a file; and a line of
the list is cut short with "…" where the column is narrower than the board's, with the whole line
shown on hover. Each page follows the light or dark setting of the browser, not the theme of the
control room: it is a document of its own.

## What a stage did: delivery, review, waiting, conflict

`GET /api/task/<id>/course` answers, for each visit, what its delivery, its review or its command
did (`src/ui/server/api/course-types.ts`); it is read before the page is drawn.

**An opened stage** shows what the task recorded of it, never what its name suggests. One look serves
all five kinds: what came of it, a row for each fact, then who did it. A fact that is not recorded
has no row.

| Recorded | Shown, in this order |
| --- | --- |
| A review | The verdict, the criteria met, how many findings and how many block, the findings with those that block first, the reviewer's model, the cost |
| A delivery | The pull request by its number and title, its state, its checks ([below](#the-pull-request-live)), and with how many files it conflicted; without a pull request, why |
| A command | Why it failed, each output it wrote that is one value (`{"passed": 214}`), and how often it ran where that was more than once |
| A person's answer | The question, the answer, the note, who answered |
| Anything else | What the agent said it did, the files its commits changed, the model, the worker, the cost |

The whole block is one link to the stage's page, lit under the pointer. A worker with an icon of its
own is that icon, which says the worker's name on hover, on focus and to a screen reader; one on the
robot, which any worker may have, keeps its name. More than four findings are the first and the last,
with "3 more" between them, which opens the rest in place.

**While an agent's stage runs**, an opened stage quotes the agent's last thought under what came of it: at
the most two lines, from the thought's beginning, without its Markdown. The summary on the stage's page has the
same quote under what is running now.

- A press on it, or Enter, opens the conversation at that thought, which has the focus: in the timeline
  [under the worker's line](#the-row-of-a-worker), on the stage's page in its place there. The link says
  which one: `thought=<row>` beside `conversation=`. Once the page is there the address no longer has it.
- In the timeline it is not shown while the stage's conversation is open.
- A newer thought takes its place once it has words. The quote is two lines high also when its words fill one, so nothing under it moves.
- Without a thought there is no quote and no room for one. A helper agent's thoughts are not quoted.
- When the stage has ended the quote is gone and its outcome stands there.

It is read from the visit's conversation (`last-thought.tsx`), and follows the live stream as that does.

In what happened, beside that:

- **A delivery** and a command are one row each, marked `runtime`. The row of a delivery that a
  conflict stopped says "Conflict with main"; one that opened a pull request says which.
- **A review** says its verdict on its stage's row, with how many findings it has in the row's card, and the
  risk of the change as [three bars](#the-risk-of-a-change). A finding of a review that
  does not say what it blocks is counted, and called no blocker. From the second review on a line
  says "Review round N". One that was skipped says why when it is opened.
- **A command that ran once** says no more than its time when it succeeded, and that only from a second
  on: the check mark of its row says the rest. One that failed says what the stage
  makes of it, with its exit code and its time in the row's card.
- **A command that waits** (`waiting_retry`) is the wait card: the state of the task
  in the words of [its card in the list](tasks.md#the-card-of-a-row), with the interval, the runs, the next run and
  the end of the wait in the card of those words, its note as the headline ("landing:
  in the merge queue"), when it is started again (counted down each second, in place), when it
  times out, how often it ran, the last of its runs. Landing is on no board; it is drawn in the
  grammar of the board `RunWaitStage`. When a landing failed and the ship gate is open again, the
  opened command names the gate, and the reason is in what the gate presents.
- The card of facts gains Target branch, CI, Merge, Review round, "Runs again" and "Times out". A task
  whose agent is at its usage limit has "Waiting for" there: which limit, and until when.

Left out, because the runtime does not store it: the checks of the last run of a wait, the table of a
wait's ends, "Stop waiting…" and "Poll now". Not built: the strip of earlier stages and "Merge queue
rejected" of the board `RunConflict`, the end note of `RunReviewLoop`, the side rows Base and
Validation. The board's review shows people's comments from the forge; the page shows the runtime's
review, with no person's initial.

### The pull request, live

The opened stage of a delivery shows the pull request as the forge has it: its mark with its number
and title, its state, and "2 of 3 passed" of its checks. A gate's question has the checks as a line
that opens to a row for each, with its state and its time. The mark, the ring and the count are those of the lists of tasks, here, in the facts "Pull
request" and "CI" and in the tab **Artifacts**. Who reads it, when, and as whom:
[The one read of the forge](../ui.md#the-one-read-of-the-forge). The block of an earlier delivery
says its state and no checks.

- **Order.** The required ones first, a failed one of them on top; then the others, a failed one of
  those first. What passed beyond 15 rows and what was skipped are folded into a count. A skipped check is
  in no "2/3". One that has not reported is **Pending**. A job that ran again counts once, by its newest attempt.
- **Age.** A reading that is too old to be taken for how it stands says "read 5m ago". A
  running check's time counts on in its place; a screen reader hears the count of checks when it
  changes and no seconds.
- **Another commit.** When the task has pushed a newer commit than the forge answers for, the checks
  are "Pending": none of the older commit stands for the newer one.
- **A read that failed.** What was read last stays, with "not up to date" after it. What was under
  way when it was read is counted as not read, here and where a reading is only old. With nothing
  read before, it says "Not read". Nothing that was not read is called passed.
- **Landed.** The forge calls a pull request merged that a direct landing landed, and the page says
  so. Where the forge calls it closed all the same
  ([delivery.md](../delivery.md#landing-on-the-factorys-own-check)), the log knows that it landed,
  so it says "Merged". The commit it landed as is the task's own, also when
  the pull request's branch was moved to it. The pull request's own checks of
  that commit, which are skipped as a rule, are left out where it has others.

The commit the checks are of, the description and the steps of a delivery are not on the timeline.

### The row of a worker

Under a stage, open or closed, its worker is one line (`worker-talk.tsx`): its icon and its name, and at the end the
number of turns it had, the one that runs and those that were cut or failed among them. A press on it, or Enter or Space, opens
[the conversation](#the-entries-of-a-conversation) with it right under the line, in the timeline, and the next closes it; the
focus stays on the line. On a phone it is 44 pixels high. The line of a worker that had no turn opens nothing. A
command has no worker; a delivery has the line only where its agent had a turn.

- **Its height** is what it needs, up to 480 pixels or 60% of the window, whichever is less; what is longer scrolls
  inside it. That of a stage that has ended begins at its start. That of one that has not begins at the newest entry
  and follows it, also where the stage waits and goes on later. Who scrolls up in it stays there, and a button says "2 new" and leads to the newest.
- **Each visit** of a stage has its own line and its own conversation, and several can be open at once. Folding
  the stage hides what it came to, and not its conversation. Where a step of the path or the row of the earlier stages takes an
  earlier visit away, its conversation is closed.
- **The address** names each one that is open: `conversation=<n>`, `n` being the visit's place among the task's
  visits. A link and the browser's way back open the timeline with them, at the first; the way back at the top of a stage's page names none. Opening and closing one makes no entry of the history.
- **Fill the page**, the icon after an open line, shows the conversation alone, under the names of the stage and the
  worker. Escape or the close icon goes back to the same place in it, with the focus on that icon.

More than one worker is a line "3 workers", which opens to a line for each that leads to
[the stage's page](#a-stage-in-depth): the conversation the server gives is that of the visit, and does not say which worker a
turn was of, though the log records it. A visit the server names has one worker today.

### One thing on a line

A line of the timeline says one thing. What else is known of it stands in a card under the line while it is
pointed at, while it has the keyboard's focus and, where the line neither leads anywhere nor opens, after a press: each fact
under its label, as **Interval**, **Runs** and **Next run** of a command that waits. What the line of a stage at
work leaves out is there too: the newest action and when it began or ended, the check that runs and how many are done, the
findings an agent works on. A line that waits on a person keeps its question. What opens on a press has no card for a finger: a step-in
and an answered gate say those facts again once they are open. A [message](#a-message-to-a-worker) is no such line: it is a
person's words, with who wrote them to whom and whether they arrived (`LineFacts`, `SaysMore`,
`nowFacts` in `app/src/data/now-facts.ts`).

Wherever the page names what an agent runs on, the harness is its icon, which says its name on hover, on focus and
to a screen reader, and the model stands after it.

### One line for each list

The rows of a question, a finding in them, the criteria in what happened, a note or another
step-in, the sections of a visit and the changed files fold in one way (`LineFold`). The closed line says what is inside. The whole line opens and
closes it, so do Enter and Space, and a link on it leads where it says. Its arrow points right while
it is closed and down while it is open. All are closed when the page opens, but the newest row and the stage an address
names; the findings that block are open in an opened review of a question. What is open and higher than 360 px has a
strip at its end that closes it: what stands under it stays where it is on the screen, and the focus
goes back to the line. Not folded so: the card of the [guarantees](#the-guarantees), a criterion in [their card](#the-acceptance-criteria), the output of a
proof in the Evidence view, the rows of the activity, a row of the changed files and a local commit
in [the drop-down of the commits](#the-commits-and-the-changed-files), and a [message](#a-message-to-a-worker) and
an answer, which are open while they are the newest entry and close when something newer
comes; and the middle of a long path or of a review's findings, whose "3 more" has a pair of arrows, up
and down, and shows the rest between the first and the last (`MoreBetween`).

### The risk of a change

Three bars say the level the runtime gave the change ([review.md](../review.md)): one for low, two
for medium, three for high. They have no word beside them; a screen reader hears "High risk"
and the same words as follow. Under the pointer or with the focus they say who reviews a change of that level and what gave this change
the level: the rule that matched, by the file or the size it saw, whoever started the task, an agent
that raised it, or that no rule names its files. A reason the page does not know is shown as the log
has it. A level the page does not know has no bars.

### The name of a model

The page calls a model by its everyday name, made from its id by one rule
(`app/src/kit/model-name.ts`; the server sends ids): `claude-sonnet-5-5` is "Sonnet 5.5",
`gpt-5.6-luna` is "GPT-5.6 Luna", `gemini-4-carbon` is "Gemini Carbon", `kimi-k3` is "Kimi K3". The
id is the title of the name. The rule names the families it knows; an id of any other stays as it is, and so does
every id in a file that is shown and in a command that is copied. So it is on every page.

### What these brought to the kit

| Part | For | Not for |
| --- | --- | --- |
| `LineFold` | A list, or one thing with more to say, as a line that says what is in it and opens it: a `card` by itself, a `row` of one, or a quiet `line` in a text. `FoldEnd` stands at the end of the line, `FoldFail` is what is wrong | A block of the activity's middle: `Middle`. An act: that is a `Button` |
| `RiskMark` | The risk of a change as one, two or three bars, with what it means and why on hover and focus | A state: that has its word, `Pill` |
| `RanOn`, `ModelName` | Which agent and which model did something: the agent's logo, which names it, and the model's everyday name; or the name alone | A list of agents or of models to choose from: `AgentMark`, `ModelMark` |
| `ChecksCount` | The ring and the count of the checks on a line that opens to them | Checks that nothing on the page lists: `PullTally` |

## A stage in depth

- **From the timeline**: the arrow at the end of a stage's row, open or closed, leads to the visit's page, for a
  stage that runs and one that has ended. A press anywhere else on the row opens and closes the stage. A stage that no
  worker was at has no arrow.
- **Opened in place** the stage shows [what happened in it](#what-a-stage-did-delivery-review-waiting-conflict),
  as one link to the visit's own page. "Worked for …" leads there too.
- **The visit's page** (the boards `RunStageDetail`, `StageLive` and `StageLive_Done`) is at
  `?stage=<n>`, `n` being the visit's place among the task's visits. It is one page for every stage,
  in this order, without the parts that have nothing to say:
  1. The stage's name and how the visit stands: "Completed in 21m 5s".
  2. The **summary**: what the visit came to, the facts of it, and who did it (the model, the worker,
     the cost; or the person). While the stage is at work it says what is running now, and under it
     [the agent's last thought](#what-a-stage-did-delivery-review-waiting-conflict).
  3. The **conversation**, where an agent worked, with its number of turns.
  4. What only its kind of stage has (the table below).
  5. **Checks**, a row for each command with how it went and how long it took, which opens to the
     output of each attempt.
  6. **Reviewed at** the stage that reviewed it, by which model and with which verdict: the way to
     that review's page.
  7. **Permissions**, **Commits** and **Activity**. The closed row of the permissions says how many
     requests were denied.

  Every row is closed at first, unless the address names something in it. Beside the page stand the
  **Stages** of the task, and then the turns, the tokens, which visit and which attempt it is, and
  when it started and ended. The list of the stages says the number of a visit only close to the
  most the stage may have: in the last visit it allows and the one before it. A step that no agent
  worked in names no model and no cost.
- **The kind of a stage** is told by what the task recorded in the visit, never by the stage's name:

  | Stage | Its own rows |
  | --- | --- |
  | An agent's work with a change | **Files**: one row each with its lines added and taken away, which opens its change |
  | An agent's work without a change | The **documents** it wrote; without one, its **results**: the values it was accepted with |
  | A review | The **criteria**, met or not, and the **reviewer**: why it was chosen, and the other candidates |
  | A delivery | The **branch**, the files of a **conflict** with the target, the **CI checks** and the **description**, the last two as the forge has them |
  | A command | The command with its exit code, and its **output** |
  | A person's answer, where no agent worked | What was **shown with the question**; beside the page, how long it waited and the choices |

  A command that is started again until it says it is done waits: such a stage has its name and
  state, and its activity, open. A gate that was answered in any other stage, as the question of
  an agent in the middle of its work, leaves the page as it is and adds a card **Question** after the
  rows of that stage, one for each gate: what was asked, the answer, whose it was and how long it
  waited, and what was shown with it. The head of a person's answer says the answer once the stage has
  ended well; until then, or if it failed, it says how the stage stands. A delivery before the last one
  of its pull request leads to the last for the CI checks and the description. A delivery that met a
  conflict has a row that says with what and in how many files, and opens to their names: the first 50,
  and how many more there are.
- **The conversation**, the same as [in the timeline](#the-row-of-a-worker), opens under its row, in the page, and the same row closes it; the focus stays
  on the row. It is as high as it needs to be up to 640 pixels or 68% of the window, whichever is less, and
  70% of the window on a phone; what is longer scrolls inside it. That of a stage that has ended
  begins at its start. That of one that has not begins at the newest entry and follows it until the
  reader scrolls up. `conversation=open` in the address, beside `stage` or on the address of an
  event, says that it is open: a link can open it, and opening or closing it changes the address
  without an entry of the history. It holds the prompt and the reply of each turn that has ended, and between them
  [what the agent did and thought](#the-entries-of-a-conversation). Of a turn that runs it holds the
  calls and the newest thoughts so far.
  A prompt or a reply that the log does not have is said to be missing.
  It lists every call of a turn.
- **The activity** is the runtime's log and not the conversation. It lists what happened in the visit, or in the whole task, by kind, with "Runtime
  steps" off at first: `GET /api/task/<id>/visit/<n>/activity?kind=&middle=`, with `all` for `<n>`.
  A row is an event, an agent turn (its two events as one row, with what the agent said it did, its
  calls and its time) or a tool call. At the end of a row, while the pointer or the focus is on it, icons give its address ("Copy link"), the event as stored
  ("View JSON") and, of a turn, its "Prompt" and "Reply"; each says its name as a tooltip. Texts are loaded when asked for: a prompt and a reply are drawn as Markdown, the
  output of a command as text. A denied request says why, when its event recorded it.
- **What is loaded first** is how the visit began (two rows) and what is newest (six). What lies
  between is counted, not sent: a block of two thin strips with one line between them, "Load 106
  more" and what it holds (tool calls, turns, commits; failed checks and denied calls in red). The
  whole block is one button. Open, the strips stand over and under the rows of the middle, and
  either closes it; closing from the lower one keeps the rows under it where they are on the screen.
  The block is left out where five rows or fewer would be behind it.
- **Tool calls** stand under their turn: one line, "38 tool calls in turn 1", that opens the last
  eight with "Show 30 before these" (`GET /api/task/<id>/visit/<n>/calls/<turn>?from=&to=`, at most
  1,000 of one turn). A call is one line, "Run", "Read" or "Edit" and what; a press shows a command
  whole. Its time is the time the call was made, not the time its event was stored. Only a call that
  was denied says so, with why where the turn recorded it.
- **While a turn runs**, its calls are rows as the agent makes them, the one under way last with how
  long it has been going. They come from the runner's record of the turn, which is written at most
  every two seconds. While a page is connected, the server reads when each task's record was last
  written each time it looks for new events (every half second, one lookup a factory), and says
  `turn` with the task on the stream when one changed; the page then asks again. When the turn ends
  the same rows are read from what was stored with it: none is added and none is lost, and each call
  that was asked for now has its event.
- **Nothing moves under a person who reads.** The newest rows come by themselves only while the end
  of the list is in view and no row is open. Otherwise the rows stay as they are, those listed are
  still brought up to date, and a button over the end says "Latest · 3 new" and goes there.
- **An event of a kind the page does not know** is a plain row with its type and what it carries,
  as sent; it is never dropped.
- **The address of one event**, `/<factory>/tasks/<task>/events/<event>`, opens the visit the event
  is of with its row marked and in view; an event of no visit opens all events of the task, and an
  event that is not there says so.

Left out, because the server does not give it: the session of a visit, and what a failed check said
in a sentence.

Three places take what a plugin gives (`docs/design/contributions.md`, "What is built"),
and are absent for a factory without a plugin: one line under the task's state for each view's
summary, a panel in the timeline before its rows for each view, and under those "Observed by plugins", the
rows of what plugins observed of the task at their own time, each marked with the plugin's name.
They are read with one request of their own (`/api/contributions?factory=<id>&task=<id>`), after
the page: the page never waits for it. Views are drawn by the one renderer of views.

For this page the task's answer says two things more, both optional, so that an older server's answer
is still read: `answeredGates` (the gates that were answered, in the order they opened, as the Inbox
gives an answered gate) and `startedBy` (as in the overview). Each visit of a stage may say its
`attempts`: for each its number, when it began and ended, how it ended (`accepted`, `check-failed`,
`rejected`, `cut`), and what the log says of that end (the check and its exit code, the reason, the
limit and the last activity, the summary of the accepted output).

### The entries of a conversation

The list is one read, `GET /api/task/<id>/visit/<n>/conversation`; every content is read by itself
([ui.md](../ui.md#what-came-back-in-a-turn)). The code is `talk-*.ts(x)` and `result-*.ts` in
`app/src/pages/task/`, and `entry-row`, `thought` and `result` in the kit.

**What an entry is.** What the agent writes is text, and a message to it a blue bubble. A thought is open
text in its place, larger than the rest and on a quiet ground. A call is a row of one line: what it did
and to what, and at the end what came of it and how long it took. On a phone the words wrap.

**A thought** is the highlight of a conversation, and is read without opening anything.

- It has a bulb before it and at its end how long it took: from when it began until the agent went on.
- One of more than nine lines stops after seven, with "Show all" under it, and then "Show less". One of
  eight or nine is shown whole.
- Several with nothing between them are one, with one bulb and their time together.
- **While the agent thinks** the bulb is blue, the time counts, and of a long thought the newest lines are in view. Before
  its first words the row says "Thinking" ([when that is known](../harness.md#while-a-turn-runs)).
- **A summary** says so before its time: "Summary · 31s". Where the record does not say what the agent
  sends, it is shown as text and nothing more.
- Where the conversation is narrower than 600 pixels, the bulb and the time stand above the words.
- An agent that sends no thinking has none here, and nothing says that it is missing.

**The calls between thoughts** are one line where they are two or more and have ended: "Read 6 files,
searched, asked a helper agent", with their number and the time from the start of the first to the end of
the last, or in place of both the lines they changed. It opens to the rows of those calls. A
call that failed, was refused or runs, a picture and a to-do list keep their own row and part that line. In a
turn without a thought no calls of different kinds are put together.

**The row of a call** and of a to-do list:

- **Closed**, but for two: the newest call that failed, and a command that runs and whose
  newest output is known. A row that somebody opened or closed stays so
  while the conversation is open and the row has something to show. When an opened row goes into a row of
  several or that of a helper agent, that one is open too, unless somebody closed it. To-do lists are listed only once
  the turn has ended and may then part a row of several: its parts stay open, and a call that is left
  alone is a row of its own.
- **Failed** is a call its agent says failed, or one with another exit code than 0. The row says why
  ("1 of 214 failed"), read from the end of what came back: the sum of a test runner, else the first
  line that reports an error, else the last line.
- **Running** is blue, says for how long, and shows the last lines the command wrote. Only
  some agents report those before the end ([harness.md](../harness.md#while-a-turn-runs)). What came back
  from the calls that have ended is shown once the turn has ended, and a line says so.
- **Not allowed** says the rule on the row, and opens to the rule and where it is set: `factory.yaml`,
  `config.yaml of this machine` or the runtime itself. A turn from before that was recorded has the
  rule alone.
- **Several of one kind** in a row are one row: "Read 6 files". Calls of a tool that is none of read,
  change, command and search are one only with the same title. A call that failed, was refused or runs, a
  picture and a helper agent stand alone. Of to-do lists in a row the newest is shown.
- **A helper agent** is one row with its number of calls and its time, and its conversation opens inside.
  Its cost is not recorded and so not shown.
- **Not kept.** A row says "Result not kept", and why as its tooltip, for a turn from before results
  were recorded and for one whose days are over.

**What a row opens to** is chosen by the kind of what came back, never by the tool's name:

| What came back | Shown as |
| --- | --- |
| A change to a file | The changed lines with their numbers; the lines put in and taken away on the row |
| A file's text | The text with its line numbers, coloured by the file's name; under it, what the agent said of a file it did not give whole |
| A picture | The picture; a click makes it larger |
| What a command wrote | The text, with the exit code and the time on the row |
| Matches of a search | The lines under their files, the match marked |
| A list of records | A table |
| One record | Labels and values |
| Any other text | The text in a box |
| Nothing | The row alone, which does not open |

**A long output** shows its first and last lines, and "18 more lines" for what lies between, which a press
opens. Lines that report an error stay in sight with those around them; of more than 100 such lines the first and
the last 50 do, and the others are in what a press opens. What reports an error is told by its words.

**View JSON**, beside the icon that opens a row while the pointer or the focus is on it, shows the call, what
it was given and what came back as recorded. A thought has it in the place of its time, and beside the time
where the conversation is narrow: there it is always in sight. It shows when the thought began and ended and its words.

**It is text.** Nothing in a result is read as HTML: a page or a script in it is shown as its characters.
A thought and the words of an agent are Markdown ([ui.md](../ui.md)), in which HTML is text too.

**What is read when.** The short words at the end of a row are read when the row comes in sight, and only
of a result up to 64 KB; a larger one is read when the row is opened, and says its size where the count of lines, matches,
records or changes would stand. Matches are counted without the lines around them and what the search says of
itself ("Found 3 files"); where a line names neither its file nor its number, the row has no count. For the reason of
a failure the last 16 KB are read. Of a long file, change, table, record, text or line of an output a part is drawn, and a press draws more.
A line of a change over 2,000 characters says how many more it has, and a table has at most 200 columns and says how many are
left out: View JSON has them.

## The path through the blueprint

The card, **Stages**, lists what is true of this task (`path.ts`), not the whole blueprint: its title
leads there. It has no row for the start, the end, or a stage that only holds others.

- **A task that ended** has the stages it went through, in the order it was last at them. One it
  visited more than once stands once, with how often (`×2`). A failed or cancelled task ends at the
  stage where it stopped, also when a person finished the work afterwards.
- **A task that runs or waits** has those, the stage it is at, and the stages ahead when nothing
  goes wrong ([the steps ahead](#the-steps-ahead)). Where that list ends early the path does too, and a server
  that does not answer it names none. So a stage only blocked work goes to is on the path once the
  task went there. A stage that ran and is ahead again stands once, among those ahead.
- **A gate** stands after its stage once it was asked, approved ahead or passed without being
  opened; one that has the name of its stage is no row, and the stage's row is the one that waits.
- **A checkpoint** stands after its stage: one the task stopped at or passed, and, until the task
  has ended, one ahead while its stage is on the path. One of a stage that holds others stands after the
  last step listed of those, and one of a [small step](#small-steps), or of a stage that holds only
  small steps, after the step that is folded into. One whose stage is not on
  the path, as beyond the end of the steps ahead, is not listed.

The dot is green for what is passed, a yellow square where the task waits or is
held, blue where it runs, red where it failed, grey where it was cancelled, and hollow for what is
ahead.

**Of more than four stages** the first and the current one are listed, and a line between them says
how many there are and opens them in place: "7 more". Of a task that is over the current one is the
last it was at. The stages ahead have a line of their own after it, "3 more ahead"; one alone is
listed. Gates and checkpoints are not counted.

**Where the factory names states** the stages stand under them (`path-states.ts`), and nothing is folded to the first
and the current one. Each state is a row with its mark, its name and its count, without the count once
it is reached. The one the task is in is open and the others are closed; each opens and closes on a
press, and what a person opened or closed stays so while the page is open. In a state stand the stages it needs, in the
order of the factory's file, and its marks, which are no buttons; a mark that failed says why. A
stage inside one that is a part of the state stands there too, and one the task's route leaves out does
not. When such a part failed, a stage inside it that passed still says so: the stage the task failed at
is marked, or, where none of them failed, the part has a row of its own after them. While the task mends a part that failed, that part is ahead again and
its row says "failed" after its name. The stages of no state before the first one of a state are one row, "4 stages before Tested", which is
open while the task is in it. One that comes later stands after the state before it.

**The time of a stage** stands at the end of its row, all its visits together, where the server
[says it](#elapsed-time).

**A press on a step** the task has been at opens its stage in the timeline, every visit of it, and
scrolls to the first; from another view it goes to the timeline first. A second press takes them away,
and so does a press on a step whose stages [the row of the earlier ones](#the-window-of-the-timeline) brought back.
An earlier stage is off the timeline then; the one the task is in stays, with its rows closed but the newest. The row of a stage has an arrow at its
start; a press on the row of an earlier one that the path opened takes that visit alone away, and the focus goes to the step, or to
the line or the state that folds it; one that is there with all the others closes in its place. What was opened is the open page's, and
is not kept when the page is loaded again. A step the task has not been at is no button.

### Elapsed time

At the end of the card stands where the task's time went, read from `GET /api/task/<id>/elapsed`
([ui.md](../ui.md#where-a-tasks-time-went)) and measured nowhere else. A server without that read
gets no Elapsed time and no times of the stages: the page is then as it was before.

- **Closed** it is its name, the total and one bar divided by kind.
- **Opened** it says when the task started and, once it is over, finished, as a time of day with the
  date when that was not today. Then each kind with its time under Work and Waiting, the setup, and
  the longest stage, which a press opens.
- **The kinds** are Checks, Commands and Thinking; Machine wait, the wait for the forge by its name
  ("GitHub wait") and Approval; and Setup. The time of an older task that cannot be split is "Agent,
  not split", under Work. Work is solid and waiting is patterned; only
  that unsplit time, though it is work, has upright lines, which no wait has.
- **A press on a stage** closes the section. The opened stage has its own bar and kinds under its
  row, and each of its attempts a bar, as long as its share of the longest, that opens to its kinds.

**A press on an area**, a part of the bar or a row of the opened list, goes to the timeline, also
from another view, closes the section and puts a waterfall in the timeline's place: the stages on one
time axis, that kind in colour and the rest of each stage grey. A row says that kind's time, and the
rows add up to it. The stages without the kind are one row, "11 other stages". The other areas fade.

The area again, the × or that row brings **all kinds** in colour for all stages, headed "Elapsed
time". Stages under 2 seconds are one row there. The × of that view goes back to the timeline as it
was. A stage of several attempts opens to a row for each, and stays open from one view to the next;
one that a person opened in the timeline is open here too, and one the timeline shows open by itself, as
the newest, is not.

- **After a retry** of a failed task the attempts of its stage count from 1 again: what has one number
  is one attempt, on its line and in its row, with the time of both.
- **Whole seconds that add up**: the seconds of each kind in each attempt are what a running total
  gains by it, and every other time is a sum of those (`elapsed.ts`). What goes on is counted last,
  so nothing else changes as it grows.
- **The axis** (`elapsed-axis.ts`): steps too short to see are drawn together with their true shares,
  and a very short stage keeps a mark. A wait of more than half an hour that is more than 40% of the
  time is drawn with a gap in it, in a fixed part of the axis; so is a second one, by what is left.

The parts it brought to the kit are `kit/elapsed.tsx` (the bar, the kinds, the section) and
`kit/waterfall.tsx` (the rows on one axis and the strip over them).

### Small steps

A step without an agent that succeeded at its first run, in under a second, and made nothing has no
row, on the path or in the timeline: the card of the row of the step before it names it ("Followed by: Note change"). It made something when a commit was made in its visit (`committed` of the
command in `GET /api/task/<id>/course`), or when it left a document, findings or a gate. One that
failed has its own row, and so has the step the task is at, the first step of a task, and one of which the
server does not say whether it committed.

## Gates that did not open

The page also reads `/api/task/<id>/closed-gates`: the gates the task was evaluated at and that
stayed closed (`gate.evaluated` with `open: false`), oldest first, each with its stage, how it was
decided (`openIf` or `model`), the command and its exit code or the worker's reason, and when. Each
is a line among the stages at the time it was decided, with an edge of dashes and the words **Not
opened** (after which stage and what decided are in its card), and a ring of dashes with "not opened" at its step of the path, after its stage: neither can be taken for a
person's answer. A server without the route, or one that does not answer it, is read as naming none,
and the page is the page it was.

## A message to a worker

The box at the foot of the page sends what `ofs say` sends (`POST /api/act/task/say`,
[`cli.md`](../cli.md)), to the worker it names. **Enter** sends and **Shift+Enter** breaks the line;
the button is on once there are words. While the message is sent the button's mark pulses, the
words cannot be changed and no second one goes. When the server has taken it the words go and the
message shows where it stands. A refusal leaves the words, with the server's reason and the
command under them.

**Whom it goes to** is the name at the head of the box, with what that worker is doing beside it:
"Working now", "Worked 24m ago" or "Not started". The name is a menu of every worker of the task's
blueprint, each with its icon, the mark of its agent, the everyday name of its model, with its id as the title, and what it is doing.
A worker is named as a stage is, `lifecycle-worker` as "Lifecycle worker"; its id is the title, and stands as it is in a command. Until
a person chooses one, the box writes to the worker of the agent stage the task entered last, and before an
agent has worked to the first worker whose agent has a stage. Words that stand in the box stay in it for the
worker that is chosen, and the cursor goes to them. By keyboard the menu can be opened, a worker found by its first
letters and chosen with Enter without waiting for the page to draw. That choice, and the switch below, stay as they are while the page of the task is open,
also when the task asks a person something in between.

**When it is sent** is the switch under the words, a hand while it is on and a clock while it is off.
Its tooltip, on hover, on focus and after a press, says when the message is sent:

| The worker | The switch | Its tooltip |
| --- | --- | --- |
| Works, and its agent takes messages during a turn | On until a person turns it off | "Sent into this turn", or "Sent when this turn ends" |
| Works, and its agent takes none | Off, and cannot be turned on | That its agent takes no message during a turn |
| Is in no turn | The same | That it isn't working now, or that no runner is alive, and whether the message goes with its first or its next turn, with the stage where the worker runs only one |

The message carries `way` (`into-turn` or `after-turn`) where the switch could be used, so the log says
how it was sent, and no `way` where there was nothing to choose. No message cuts a turn.

The page reads `/api/task/<id>/messages`: the messages of the task, oldest first, each with who
sent it, to which worker, when, and when it was delivered; and `reply`, whom a message sent now
would go to or why the task takes none, by the rule the command is held to (`recipientOf`,
`src/exec/message-rule.ts`).

`/api/task/<id>/reopen` says what opening an ended task again would do, by the rule `ofs reopen` is held to
([`cli.md`](../cli.md)): with `?worker=` for the worker a message is for, or `?from=` for a stage. It
answers `{ "reopen": … }` (`ReopenView`, `src/ui/server/api/thread-types.ts`: the stage and its worker, the
visit and the limit as the new round counts them, the stages and gates that run again, and what is kept) or
`{ "refused": "…" }`. It asks no forge. Where the log holds a pull request and no merge, `kept.unlessMerged` is
true: opening the task asks the forge, and when the pull request is merged the round begins on a new branch
and makes a new one. While the forge does not say, the act is refused. A message for a task that ended is refused, except with `reopen: true`, with
which `POST /api/act/task/say` opens the task at that worker's stage with the words as the reason. `POST /api/act/task/reopen` takes a `reason`, and `from`
and `check` as the command does; the box of a task that has ended gives it, after it has said what runs again.

The answer of `/api/task/<id>/messages` holds too:

- `way` of a message whose sender chose one, and `state` of each: `waiting`, `delivered`, or
  `never-delivered` because the task ended first. `noTurnAhead` is true of one that waits for a worker the task
  gives no further turn ([`execution.md`](../execution.md#a-persons-message-to-a-running-task)).
- `workers`, each worker of the blueprint the task runs under: `name`; `stages`, those its agent works in, so none that is a command;
  `adapter`, its agent; `model`, by its id;
  `state`, which is `working` while a turn of it runs, `idle` with `lastWorkedAt`, or `not-started`;
  and `takesMessageInTurn`. Model and agent are those of its last turn, and before its first turn
  those this machine's roles give it. `takesMessageInTurn` is what the runtime knows of that kind of agent
  ([`harness.md`](../harness.md#a-message-during-a-turn)): an older version of it may still take none.
  There is no `workers` for a task whose blueprint the runtime has no copy of: the name is then no
  menu, and there is no switch.

A message is drawn as Markdown, as [text an agent wrote](../ui.md#text-an-agent-wrote) is, with the
line breaks that were typed kept. One of more than about six lines is folded, and **Show all** opens
the rest; so does the keyboard when it comes to a link past the fold. Under it stand who sent it to
whom and whether it arrived, each time in words and with a mark. One that arrived is a filled bubble
with a check. One that waits has an outline of dashes and a clock. One that never arrived is filled too,
with a cross, and where it stands is said in red. While it is the newest entry of the task it is open. When something newer
comes, a message too, it closes to one line with its first words and where it stands, which a press
opens; one that never arrived stays open. All of this changes as the task's events come, without a reload.

| The message | Where it stands |
| --- | --- |
| Waits for the worker | Over the box, in every view of the task, where several scroll by themselves: "waiting", and what for: the turn under way to take it, that turn's end, or a worker that "isn't working now" |
| The agent has it, in the turn under way | The same place: "received", drawn as one that arrived. The turn's prompt carried it, or the agent took it since. It counts as delivered when that turn ends, as in `ofs show`; a turn that fails before that, or that ends before the agent read it, leaves it waiting again |
| Waits for a worker with no turn ahead | The same place, drawn as one that never arrived: "not delivered, no turn of Plan worker is ahead", and that a person can write to another worker, or open the task again with `ofs reopen` once it has ended |
| Was delivered | Among what happened, at the time it was sent, with when it was delivered, and "during the turn" when it arrived in one |
| Was not delivered before the task ended | The same place, in sight whatever came after it: "not delivered, the task ended", and how it goes on: a cancelled task is retried, any other is opened again with `ofs reopen` |

The parts it brought to the kit are `Message` (`kit/message.tsx`), a row of a `StageList`, and the box,
`ReplyForm` (`kit/reply.tsx`), with the menu at its head, `ReplyTo` (`kit/reply-to.tsx`).

While the task [asks a person something](#what-a-task-asks-a-person) the box is not there, and the words
typed in it are back with it after the answer. A task that is held has the box. `ofs say`
takes a message at a gate as before; on the page, the note of the question is the place for words.

What a worker that asks for a decision assumed and changed so far, and answers it suggests, are in no
record: a card with them is on the workbench only.

Words that were not sent are kept in the browser, for this task and this worker, and are there after a
reload, those for a worker that was chosen once that worker is chosen again ([a field that keeps its draft](new-task.md#a-field-that-keeps-its-draft)). When the task goes on
to another worker while they stand in the box they stay in it, for that worker. The same holds, each
for its task or its gate, for the note of a gate's answer, the reason of a cancel, and the note of a retry
and of **Mark resolved**; each goes when the server has taken what it was for.

**In a task that has ended** the words open it again, as `ofs reopen` does, at the stage the chosen worker
had (`POST /api/act/task/reopen`). Under them stands what runs again, from
`/api/task/<id>/reopen`: "Runs again: Implement, Unit tests and 2 more · 1 gate", with all the stages, the gates and
the branch in its card. Where the server says that it cannot be opened the box is off, with "Cannot be opened
again". A refusal that ends by itself (the steps of the task's end still run, or another fix of the same complaints
does: `forNow` in the answer) is asked again every five seconds. Words that were
begun while the task went on open it only after a question, which names what runs again, also after a reload. A cancelled task has it off too, with "Cancelled" and **Retry from** its stage. A session that may not
open it has **Open again from a terminal**, with the command. A message the task ended before leaves its words
in the field, under "The task has ended." An opening or a retry the server refuses has its reason there, with the
id of the task taken out, and the command behind **Open again from a terminal** or **Retry from a terminal**.

On a server that
only reads, and for a delegate no rule gives `say`, it is off and **Send from a terminal** opens the
command, for the worker and the way that are chosen, with the server's reason. A server without the read is one that takes no message.

## Parts the runtime cannot fill yet

The rest of a thread with a worker (taking a message back, an interrupt, a blocked worker, reopening)
is drawn in the workbench only, from made-up answers of the read it will have. The read's shape
stands beside where its handler will be, marked as not
served (`src/ui/server/api/thread-types.ts`); the page's reading of it (`thread-read.ts`)
is tested over those answers, and the workbench draws each part through that reading. Every control
of these parts is off and says "Not built yet" unless the workbench sets `live` to show the designed
look. What the runtime must record for each is in
`docs/decisions/gates-and-autonomy.md`.
