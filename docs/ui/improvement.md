# Self-improvement

A page of the control room ([`ui.md`](../ui.md#the-page)), in
[`app/src/pages/improvement/`](../../app/src/pages/improvement).

The page of one factory at `/<factory>/improvement`, built to the owner's boards: what waits for an
answer, what is done, and what repeats in the factory's log. It reads `GET /api/improve` and, for one proposal, `GET /api/improve/proposal/<id>`, and one
route more for a proposal's own page. It changes one thing: a person can dismiss a proposal. The page draws its own head: its title, what the loop does today, and under that a line
of what is so of it (a person starts each proposal; how many signals were counted in the log, and
how many plugins gave). Beside the
title are **Settings**, which is off, and **Run now**, which opens a dialog: the patterns that are
candidates without a proposal, a checkbox for `--include-unvalidated`, a field for one task
(`--task`), and the command that starts a proposal as chosen
(`ofs improve --pattern <id> --factory <name>`). The dialog starts nothing itself.

In the wide column:

- **To review**, with how many: the proposals a person has not merged or dismissed, newest first.
  A row has a tile for its kind, the first sentence of what the proposal says (its pattern's label
  when it said nothing) as the link to its page, its state in words, under it the kind (**Factory**:
  a change to the factory's files, the one kind there is), how many signals of how many tasks stand
  behind it and its pattern, then where its change is kept and how long ago it was started; at the
  end **Review** leads to its page. Ten rows are shown, and a button shows all of them.
- **In flight**, which is off: the runtime starts no task for a proposal, so none is under way.
- **Done**, closed until it is opened: the proposals that are merged, dismissed or refused.

Beside them:

- **Next proposals**: each pattern of the log with where it was seen, its kind, a bar of its
  signals against the threshold, the tasks against theirs, and what follows from it (a candidate
  that Run now starts; nothing to start because a proposal waits; under the threshold). Over the
  rows is the rule that makes a pattern a candidate, under them what was not counted and why,
  also when the signals of plugins cannot be read. A pattern of a plugin's signals names the plugin
  where another names its stage. Five are shown, and a button shows all.
- **What the loop costs**: the costs the records of this factory's proposals report, added up; a
  record without a cost makes the sum a lower bound, and the row says so. Reading the log costs
  nothing. The cost of benchmarks is recorded nowhere, and its row is off.

A proposal has a page of its own at `/<factory>/improvement/<proposal>`, so it can be sent to
somebody; the top bar names the page and the proposal, and the page begins with the way back.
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
  event says, and the excerpt of the log the record kept; a judge that is not validated is marked.
  Each leads to its event in the timeline of its task. A signal a plugin gave
  ([`improve.md`](../improve.md#signals-of-plugins)) is no event: it leads to its task, its words are
  marked as from the plugin, by the plugin's id, and the link it gave as evidence stands under them.
  A hundred are shown.
- **Compare on the benchmark**: the command `ofs improve compare`, which is the reader's to
  start, and, once it was run, when each side of each suite was last compared (the times of the
  two reports beside the record). **Open the comparison** is off.
- For an open proposal **Request** and **Tasks the merge holds**, and for a merged one **Before
  and after**: cards of the design the runtime has no record for, in their place and off.

Beside them:

- **Your answer**. For an open proposal: **Approve** says that the runtime merges nothing and
  names `ofs improve diff` and the branch to merge with git, with the button **Approve and
  merge** off; **Send back** is off; **Reject** dismisses the proposal. A person at the page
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

While the pointer or the keyboard is in a list, rows that come or go wait until it leaves, and the
page says how many changes wait. A number that changes moves nothing. At 1440 wide the cards
begin 24 under the head, the wide column and the cards beside it are 24 apart and those are 300
wide; a row is 98 from the next with a tile of 32 and a button of 32, the title of a card is 15
pixels, and the choices of an answer are 30 high on a track of 38.

Drawn switched off, with the tooltip "Not built yet" or the words "Not built yet":

| Control | Where | What it will do |
| --- | --- | --- |
| **Settings** | Beside the title | Change the thresholds and the schedule of the loop |
| **Schedule** | The line under what the page is about | Say when the loop checks by itself: the runtime has no schedule, a person starts each proposal |
| **Start the proposal** | The dialog of Run now | Start it from the page; today the dialog gives the command |
| **In flight**, **Open the task** | The wide column | The task that makes a proposal's change: the runtime starts none |
| **Benchmarks** | What the loop costs | What comparing proposals on the benchmark has cost |
| **Send back** | A proposal, under "Your answer" | Return it to the loop with a note. Needs: a proposal that can be asked again, with the note in its record |
| **Approve and merge** | A proposal, under "Your answer" | Merge the change. Needs: a merge by the runtime, with who merged and when in the record |
| **Merges cleanly** | A proposal, Checks | Say whether the branch merges. Needs: a trial merge, recorded |
| **Open the comparison** | A proposal, Compare on the benchmark | The two sides case by case. Needs: the ids of the two benchmark runs in the proposal's record |
| **Request**, **Open the request** | An open proposal | The request a person approved before the change was made. Needs: a proposal that begins as a request, and a task that makes its change |
| **Tasks the merge holds**, with **Send back to the task**, **Merge**, **Reject** and the checkbox that moves the held tasks | An open proposal | The tasks held while a change is taken, and moving them to it. Needs: which tasks run on which digest of the factory, and a merge by the runtime |
| **Before and after**, **Open Metrics** | A merged proposal | What was measured before and after the change. Needs: the time or the digest at which the proposal's commit became the factory's definition |

A row of `GET /api/improve` has the field `evidence`,
`{ signals, tasks }`, how many events and how many different tasks the proposal's changes name. It
is optional, so an older server's answer is still read; without it the line has the pattern alone.

Not there, because the runtime does not have it. From the board of the page: a schedule, with its
last check and how many tasks it started today, and the state of the page while the runner is
stopped (a proposal's session does not go through the runner, so the board's sentence would not
be true); proposals of other kinds than a change to the factory's files (the local machine, the
code of a repository); a scorer's verdict on each failed task, whether a scorer is validated, and
the mark of thin evidence; a task that carries out a proposal, and so its stage and the link to
it; the costs of judging and of improvement tasks over thirty days. From the boards of a
proposal: a PIN that unlocks the answer (the control room has none: who may act is decided by
who started its server, and the locked answer gives the reason and the command); a proposal to
the code of a repository, with its task in flight, and a note about the local machine with
**Mark done** (the runtime has the one kind, a change to the factory's files, so no state of
the page has a place for them: they need a kind in the proposal's record, and for the first a
task the proposal starts). What the page shows in place of the rest is said above. Removed with this page's earlier form:
the Patterns card with a row that opened to a pattern's counts and the members of a roll-up (the
patterns are the meters beside the page now), the Settings card (the thresholds are in the rule
over the meters), and a proposal opened in place (`?proposal=`, `?pattern=`).
