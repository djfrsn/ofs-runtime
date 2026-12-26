# Self-improvement

A page of the control room ([`ui.md`](../ui.md#the-page)), in
[`app/src/pages/improvement/`](../../app/src/pages/improvement).
It is [experimental](../ui.md#experimental-features): out of sight until it is switched on in Factory settings, App.

The page of one factory at `/<factory>/improvement`, built to the owner's boards: what waits for an
answer, what is under way, the loops that look for problems, what is done, and what repeats in the factory's log and in the
signals of its plugins. A proposal is a task that
ends at a gate ([`improve.md`](../improve.md#the-stage-that-proposes)); one that an older version made is a
record with a change on a branch, and has the page it had. The page reads `GET /api/improve`, for the loops
`GET /api/factory/<id>/automations` ([`automations.md`](automations.md#what-it-reads)) and, for one
proposal, `GET /api/improve/change/<task>` or, for an older one, `GET /api/improve/proposal/<id>` and its
`/detail`. A person can answer a proposal, and dismiss an older one. The page draws its own head: its title,
what the loops do, and under that a line of what is so (a person switches each loop on; how many
signals were counted in the log, and how many plugins gave). Beside the title are **Settings**, which is off,
and **Run now**, which opens a dialog: the patterns that
are candidates without a proposal, a field for one task (`--task`), and the command that starts a proposal as
chosen (`ofs improve --pattern <id> --factory <name>`). The dialog starts nothing itself.

In the wide column:

- **To review**, with how many: the proposals that wait for a person, newest first. A row has a tile for its
  kind, the title of what was proposed (its pattern's label before there is one) as the link to its page, its
  state in words, under it the kind (**Factory**, **Code**, **This machine**), how many signals of how many
  tasks stand behind it and its pattern, then how long ago it was started and, for an older one, where its
  change is kept; at the end **Review** leads to its page. Ten rows are shown, and a button shows all of them.
- **In flight**: the proposals an agent is at work on, for the first time or on a note, and the approved ones
  whose task makes the change, with the gate that task waits at.
- **Loops**, with how many: [below](#the-loops). **New loop** at its head leads to [the form](#a-new-loop).
- **Done**, closed until it is opened: merged, completed, marked done, rejected, nothing in common, ended
  without a result, and the older ones that are merged, dismissed or refused.

Beside them:

- **Next proposals**: each pattern of the log or of a plugin's signals with where it was seen, its kind, a bar of its
  signals against the threshold, the tasks against theirs, and what follows from it (a candidate
  that Run now starts; nothing to start because a proposal waits; under the threshold). Over the
  rows is the rule that makes a pattern a candidate, under them what was not counted and why:
  the scorers that are not validated, each with its tasks graded, cost and labels done, and the
  signals of plugins when they cannot be read. A pattern of a plugin's signals names the plugin
  where another names its stage. Five are shown, and a button shows all.
- **What the loop costs**: what this factory's proposals cost to make, added up, without the tasks that make
  the changes; a proposal without a cost makes the sum a lower bound, and the row says so. Reading the log costs
  nothing. The cost of benchmarks is recorded nowhere, and its row is off.

### The loops

Each automation of the factory whose file says `x-ofs.loop: self-improvement`, by name, and after them the agents'
complaints. A loop of another kind (`qa`) is on the Automations page alone. A row has:

- **Its name**, which leads to the page of the automation; pressing the row beside it does the same.
- **What it watches**, in plain words: from `watch` ("Failures that repeat across tasks", "Tasks the scorer quality
  failed", each with its stage where it has one), or, for a loop that runs a command, the first sentence of its
  text, and the command where it has no text.
- **Needs a validated scorer**, where the scorer it watches is not; why is on the page of the automation.
- **What it started** last, as a link to the task, and how long ago.
- **Starts**: Proposal, for a `watch` at the stage that proposes, or Fix task.
- **Last run**, "Never" before the first, and in red where it failed; **Next run**, which says "Off", that no runner
  is on, or that the loop was asked for, where one of them is so.
- **Run now** and **the switch**, those of [the Automations page](automations.md#what-it-does).

The row **Agents' complaints** ([`complaints.md`](../complaints.md)) is no automation: it has no run, no page and
starts nothing. Its switch is the setting of the factory, `x-ofs.complaints` in `factory.yaml`, and works as the
switch of a loop does: a dialog shows the line that is written, and only a person confirms it. It is on where the
file says nothing. Tasks that have begun wait after a change until a person accepts the changed factory
(`ofs accept`), which the dialog says.

On a phone the facts of a row stand under its name, each with the name of its column. Where the factory's files or the
server's answer cannot be read, the card says so, and the rest of the page stands. The list is a part of the kit
(`LoopList`, `app/src/kit/loop-list.tsx`).

A task that a loop started names the loop on its own page and in the lists, as
[who started it](tasks.md#who-started-a-task): the mark of an automation and the name of the loop, with "Started by the
loop <name>" and the item, where a command listed one, as the title. So does the page of a proposal.

### A proposal

A proposal has a page of its own at `/<factory>/improvement/<proposal>`, so it can be sent to
somebody; the top bar names the page and the proposal, and the page begins with the way back.
Under its title are its state, its kind, who started it and how and when, and what it is made from. A button
leads to the task that proposes. In the wide column:

- **Its task**, once an approval started one: the task that makes the change, by its title with its ticket
  under it, its stage, and whether it waits at a gate.
- **What it found**, in the agent's words.
- **Request**: what is asked of the task, as proposed; once approved, as approved, with the proposed one
  under it when the person changed it. For something to do on this machine the card is **What to do**, and
  says that the factory cannot check it.
- **Tasks with this problem**: the problems the agent was given, each a link to its event in the timeline of
  its task, by the task's title with its ticket under it, with a mark on those it says do not show the
  finding. The grades of a scorer that is not validated now are left out, and the foot says how many
  ([`improve.md`](../improve.md#judges)).

Beside them:

- **Your answer**. **Approve** starts the task; the person can change the request first. For something to do
  on this machine it is **Done**, which only records it. **Send back** takes a note and **Reject** a reason;
  neither can be sent without. It is the answer of the task's gate
  ([Acting from the page](../ui.md#acting-from-the-page)). Whoever may not answer (a delegate, a control room
  started with `--read-only`) sees **Locked**, the reason and the command. A proposal that waits for no
  answer says where it stands.
- **History**, newest first, and what is on record: the ids, the versions, when it was started, the cost.

`GET /api/improve/change/<task>?factory=<id>` answers all of it; its types are in
`src/ui/server/api/improve-change-types.ts`.

## A proposal of an older version

Under its title are its state, its kind, who started it and how (at a terminal or not) and when,
and what it is made from. In the wide column:

- **What it found** (for a refused proposal, what the runtime refused, turn by turn) and
  **Changes** (each file with why and what it is expected to prevent).
- **The change**: the diff of the proposal, file by file, each with how many lines were put in
  and taken away, and its hunks line by line with the number before and after. It is read when
  the page asks (`GET /api/improve/proposal/<id>/detail`): the patch file, or `git diff` of the
  proposal's base and commit. Where the commit is gone, or the change has more than 2,000 lines,
  the command that prints it stands there (`ofs improve diff <id>`). A long line does not wrap:
  the lines of a file scroll together. The words of the code have the colours of the file's
  language, which is known by its name: YAML, JSON, Markdown, shell, TypeScript and JavaScript with
  JSX in either, C, C++, C#, CSS, Dart, Dockerfile, Elixir, Go, GraphQL, HTML, Java, Kotlin, Lua,
  Makefile, PHP, PowerShell, Protocol Buffers, Python, Razor, Ruby, Rust, Scala, SCSS, SQL, Svelte,
  Swift, Terraform, TOML, Vue and XML. The text is there first and takes its colours
  when the highlighter is loaded. A file of another kind, a line of 1,000 characters or more, and a
  change of more than 2,000 lines stay plain.
- **Checks**: what the runtime checked after each turn, as the record says it: a turn it refused
  with the rule and the reason, that the change it kept loosens no control, and that the changed
  factory validates. The record holds no result of these two for a change that was kept: the
  runtime keeps a change only when both passed, so a kept change says so. **Merges cleanly** is off.
- **Signals**: each event with the title of its task, when, its kind, stage and worker, what the
  event says, and the excerpt of the log the record kept. The grades of a scorer that is not validated now are left
  out, and the foot says how many ([`improve.md`](../improve.md#judges)).
  Each leads to its event in the timeline of its task. A signal a plugin gave
  ([`improve.md`](../improve.md#signals-of-plugins)) is no event: it leads to its task, its words are
  marked as from the plugin, by the plugin's id, and the link it gave as evidence stands under them. A link
  the control room does not follow (`//elsewhere`, or no address of the web) is left out, as on a task's timeline.
  A hundred are shown.
- **Compare on the benchmark**: the command `ofs improve compare`, which is the reader's to
  start, and, once it was run, when each side of each suite was last compared (the times of the
  two reports beside the record). **Open the comparison** is off.
- For a merged one **Before and after**: a card of the design the runtime has no record for, in its place
  and off.

Beside them:

- **Your answer**. For an open proposal: **Approve** says that the runtime merges nothing and
  names `ofs improve diff` and the branch to merge with git, with the button **Approve and
  merge** off; **Reject** dismisses the proposal. A person at the page
  writes why, if they wish, and **Reject the proposal** sends it
  ([Acting from the page](../ui.md#acting-from-the-page)); the
  page then reads the proposal and the list again and shows what the record says. Under the
  button is the command that does the same, with the reason as typed, which works from any
  folder. Whoever may not dismiss (a delegate, an agent's session, a control room started with
  `--read-only`, a server that cannot act) sees **Locked**, the reason, the button off and the
  command. Until the server has said who the page acts as, the button is off and the form says
  neither that it rejects as the reader nor that it is locked. An answer the server did not take
  is said in place, and can be sent again; when somebody else dismissed it first, the page shows
  it dismissed and a toast gives the server's words. A proposal that is answered says what became
  of it.
- **History**, newest first, from the record: dismissed (who, when, why), merged (git says so;
  who and when is not recorded), refused, proposed (the worker, in how many turns, how many of
  them refused), started (who, at a terminal or not, when).
- What the record says: the proposal, its pattern, the worker and model of its session, its
  branch and repository or its patch file, when it was started and what it cost.

What an agent wrote, and every line of a diff, is drawn as text. No folder of the machine the
runtime is on is shown, and the server sends none: the repository and a patch file go by their
names, an absolute path in a signal's words is replaced by `<path>`, and the commands name the
proposal and the factory alone and work from any folder.

`GET /api/improve/proposal/<id>/detail?factory=<id>` answers `change` (`lines` with `files` and
`cut`; `none` for a proposal that kept nothing; `gone` where it cannot be read), `signals` (at
most 100) with `signalCount`, `turns` and `compare`; its types are in
`src/ui/server/api/improve-detail-types.ts`. The page stands without it: on a server that does
not have the route it shows the signals by their ids and the command that prints the change.

## A new loop

At `/<factory>/improvement/new`: the form that makes a self-improvement loop, and beside it the file as it
will be written. What each field writes is in [`improve.md`](../improve.md#making-a-loop). The file is built
by one function (`loopFile`, `src/app/act-automation-file.ts`) for the page and for the server, so what is
shown is what is written; what is not filled in yet stands in it as `<name>`.

- **What it can offer** comes from `GET /api/factory/<id>/loop-form`: the server's time and the machine's time
  zone, the factory's stages and which of them proposes, the scorers and the stages each grades, and why no loop can
  be made where the factory's files do not validate or are read from a branch. The problems are the kinds a `watch`
  takes, with **Any problem** for all of them. A
  stage that a task started by an automation may not enter stays in the list of **Start at stage**, off, with
  why after its name.
- **Its rows** are those of the board `LoopNew`: Problem beside Stage; Problems, Different tasks and Seen in the
  last; Repeat, At and Time zone. In a narrow place the fields of a row go under each other. A long line of the
  file wraps.
- **When it runs**: every hour, every day or every Monday, at a time in the machine's zone or in UTC, with the next
  three times.
- **What it starts** is a fix task unless the person chooses **A proposal**, which takes the place of **Start at
  stage**. It is off, with why, for a command and in a factory without a stage that proposes.
- **Create loop** says at its field what is wrong, and sends nothing until that is put right. Then it sends
  `POST /api/act/automation/create`; what the server refuses is said at its field too, and what is about no
  field under the form. Once the file is written, the page of the new automation opens, with its
  [switch](automations.md#what-it-does).
- Only a person makes one. For a delegate, an agent's session and a control room started with `--read-only`, and
  where the factory takes no file, the form says why and **Create loop** is off.

## Both

While the pointer or the keyboard is in a list, rows that come or go wait until it leaves, and the
page says how many changes wait. A number that changes moves nothing. At 1440 wide the cards
begin 24 under the head, the wide column and the cards beside it are 24 apart and those are 300
wide; a row is 98 from the next with a tile of 32 and a button of 32, the title of a card is 15
pixels, and the choices of an answer are 30 high on a track of 38.

Drawn switched off, with the tooltip "Not built yet" or the words "Not built yet":

| Control                                | Where                                       | What it will do                                                                                                                             |
| -------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **Settings**                           | Beside the title                            | Change the thresholds and the schedule of the loop                                                                                          |
| **Start the proposal**                 | The dialog of Run now                       | Start it from the page; today the dialog gives the command                                                                                  |
| **After each landing**                 | A new loop, When it runs                    | Look each time a task has landed. Needs: a trigger other than a schedule                                                                    |
| **Benchmarks**                         | What the loop costs                         | What comparing proposals on the benchmark has cost                                                                                          |
| **Approve and merge**                  | An older proposal, under "Your answer"      | Merge the change. Needs: a merge by the runtime, with who merged and when in the record                                                     |
| **Merges cleanly**                     | An older proposal, Checks                   | Say whether the branch merges. Needs: a trial merge, recorded                                                                               |
| **Open the comparison**                | An older proposal, Compare on the benchmark | The two sides case by case. Needs: the ids of the two benchmark runs in the proposal's record                                               |
| **Before and after**, **Open Metrics** | An older proposal that is merged            | What was measured before and after the change. Needs: the time or the digest at which the proposal's commit became the factory's definition |

A row of `GET /api/improve` has the field `evidence`,
`{ signals, tasks }`, how many events and how many different tasks the proposal is made from. It
is optional, so an older server's answer is still read; without it the line has the pattern alone.

Not there, because the runtime does not have it. From the board of the page: snoozing a proposal; a scorer's verdict on each failed task, whether a scorer is
validated, and the mark of thin evidence; the costs of judging and of improvement tasks over thirty days.
From the boards of a proposal: a PIN that unlocks the answer (the control room has none: who may act is
decided by who started its server); the comparison on the benchmark, the pass rates before and after, and
the tasks that would move to a new definition, which have no data yet. Removed with this page's earlier form:
the Patterns card with a row that opened to a pattern's counts and the members of a roll-up (the
patterns are the meters beside the page now), the Settings card (the thresholds are in the rule
over the meters), and a proposal opened in place (`?proposal=`, `?pattern=`).
