# Scorers

A page of the control room ([`ui.md`](../ui.md#the-page)), in
[`app/src/pages/scorers/`](../../app/src/pages/scorers).
It is [experimental](../ui.md#experimental-features): out of sight until it is switched on in Factory settings, App.

The page of one factory at `/<factory>/scorers`: the rubrics that grade a sample of its tasks. It
reads `GET /api/measure?factory=<id>`, and changes one thing: a person's labels, in
[the label walk](#the-label-walk). It is built to the owner's boards
`Scorers` and `ScorerDetail`, card for card. Its numbers are of the twelve weeks the server gives,
not of the board's ninety days, and say so; from a server that gives no weeks they are of all time
and say that. From top to bottom:

- The head: the title, what the page is, and **New scorer**, which leads to [the form](#a-new-scorer).
- The filters with their funnel, and the range, drawn off.
- Four numbers, each with an "i" that says what it counts: **Overall pass rate** and **Lowest pass
  rate** with its scorer, both over the validated scorers alone, **Tasks evaluated**, and
  **Validated**, how many of the scorers are.
- **Pass rate by scorer**: a line for each validated scorer by week, a chip with a box for each that takes its
  line away, the scale from the ten under the lowest value to 100%, each line's name at its end in
  its colour, and under the pointer (or the arrow keys) "Week of" with every line's value. The
  numbers are also a table that is not drawn, for a screen reader.
- **Built-in**, **Custom** and **Judges**. Every scorer of the runtime is a file of the factory, so
  all are under Custom, their lines dashed. A scorer's card is one link: its name, its pass rate,
  what it scores, its weeks as a small line with the area under it, how many tasks it scored and
  what its judge cost, and under a line whether it is validated, with the count beside the word, and
  how much it samples. Without the pass rate and the line, and with a sentence that says so, while
  the scorer is not validated. Built-in says that the scorer `quality` is under Custom where the
  factory has it, and Judges that nothing is there yet.
- A card at the foot: where the definitions live, with a button that is off.

A factory without a scorer has none of these but the title and **New scorer**: the page says how to
add the built-in one, with `ofs doctor` to copy, which prints the command that does it, and how to
score a task with it.

`/<factory>/scorers/<slug>` is one scorer, and the path in the top bar ends with its name. Its head
has the way back, the name, whether it is validated and what it scores; then **Details** and
**Config**. Details has three numbers: the pass rate, the all-time cost with the average of a judge
call, and the agreement on the tasks the judge failed, with its count ("8 of 10"). **Trend** is the
pass rate by week (**Daily cost** is off). **Validation** has the agreement on the tasks the judge
failed first, on those it passed beside it, and **Same label twice**, how often the judge gave the
same label a second time, or the command that asks; under them kappa, the labels, the rubric and
the judge's models the record is bound to, and why the scorer is not validated. Then come
**Scored tasks**, the last verdicts, narrowed by **Pass** and **Fail** with their counts, each task
by the first line of its request over the worker the verdict is of, leading to the task; and
**Proposals from its failed tasks**, which is not built. Config has the text of the scorer's file
as it is written, named by its path in the factory.

**While a scorer is not validated** the server sends no grade of it
([`measure.md`](../measure.md#hidden-until-validated)), so the page has none to show: the three
numbers are how many tasks it graded, what that cost and how many labels are done, the trend says
that it is hidden, and in the place of the scored tasks stands how many there are and why they are
not listed.

## The label walk

`/<factory>/scorers/<slug>/label`, reached by **Label its tasks** in a scorer's Validation card, is
built to the board `LabelWalk`. It reads `GET /api/label-walk` and sends `POST /api/act/label`
([`ui.md`](../ui.md#acting-from-the-page)); what is written and
which samples make a walk is in [`measure.md`](../measure.md#labelling-one-sample-at-a-time).

- The head: the way back, "Label" and the scorer's name, and why the person answers first. Under
  it how many of the walk are labelled with a bar, and the state the scorer is in: `validating` until
  the walk is over, whatever the scorer was before, then `validated` or `unvalidated`, and how many
  of the labelled tasks the judge failed and passed.
- The sample: which of the walk it is, the first line of the task's request, the checks the judge
  was told of with their results, and under **Everything the judge read** the whole evidence as
  text. The board's table of files with their coverage is of one made-up scorer; the page shows
  what this scorer's judge was sent, except the change and the code
  ([`measure.md`](../measure.md#what-the-judge-reads)).
- The question: the scorer's description as the question, and its labels, each with what the
  scorer's file says it means and the key that chooses it. The digits 1 to 9 answer from anywhere
  on the page but a field; a click does too. Until the answer, a note says that what the judge
  said shows after the last task of the walk, and **Skip** leads to the next sample that waits.
- After an answer that is not the last: how many are left to label and that the judge's verdicts
  come after the last one, **Next task** (which has the focus, so Enter goes on) and **Open the
  task**, and under it how the label was saved, with the name of who the control room acts as.
  Nothing says what the judge said, or whether you agree. When every task it scored has a label and
  validation needs more, it says how many must have one before the verdicts show.
- After the last answer: **What the judge said**, a table of every labelled task with your label,
  the judge's label and score and whether you agree, each open on the judge's reason, under what
  the agreement record says now. **Done** closes it; the server gives it once, so it is not there
  after a reload.
- When nothing waits: that the walk is over and what the agreement record says, with **Label one
  more** where the scorer has other samples; or that the scorer has fewer verdicts than its
  validation needs, or none, with the command that scores a task.

The walk of a scorer that is validated already is the same: nothing before the last answer.

A label is sent at the key press and is not taken back on the page; the walk goes on from the
labels the server holds, so it resumes in any window. A control room that acts as a delegate or as
nobody shows the sample with its labels switched off, the reason, and `ofs score agreement` to
copy. Two things differ from the board, both so that the page does not say a verdict early: there
are no counts by verdict while a sample waits, and the page does not say which half of the walk the
sample at hand is from.

Drawn switched off, with "Not built yet":

| Control | Where | Why |
| --- | --- | --- |
| **Repo**, **Automation**, **Worker**, the range | Over the numbers | The read has one factory, no filter and twelve weeks |
| **Open scorers/ in editor**, **Open in editor** | The foot of the list; a scorer; its file | The page opens nothing on the reader's machine |
| **Daily cost** | A scorer | The server sums a scorer's cost over all time, not by day |
| **Flagged** | Scored tasks | No verdict says how sure its judge was |
| **View all** | Scored tasks | The server gives the last ten verdicts |
| **Proposals from its failed tasks** | A scorer | A proposal does not say which scorer's verdicts it came from |

As a dash in its column: a verdict's **Score**, **Run time** and **Cost**, which are not recorded
with it.

Where the page differs from its boards:

- By the owner's word, two labels of the board are left off: the line under the chart's title
  ("Weekly. Built-in scorers are solid lines, custom scorers dashed.") and the aside of the Custom
  group ("Defined in this factory's repository"). A built-in scorer has a solid line and a custom
  one a dashed line, in the chart and on its card; the page does not say so in words.
- "Last 12 weeks" and "12 weeks" where the board has ninety days.
- **Built-in** and **Judges** are a line each, not cards: the built-in scorer is a file of the
  factory and its card is under Custom, and the runtime has no scorer that another feature asks.
- Config shows the body of the scorer's file. Where the file has fields before its text, the server
  sends the text after them, and the fields are not drawn as the board draws them.
- The names at the right end of the chart's lines are a darker mix of each line's colour, not the
  colour itself: the colour alone is too light to read at that size.
- The "i" beside a number's label is drawn at the board's size and can be hit over 28 px, as every
  control of the kit.
- The line under a scorer's name is all in the fixed-width face; the board sets its labels
  ("Observer", "Samples") in the other.
- The Validation card says in one more line why the state is what it is, so **Scored tasks** begins
  about 27 px lower than on the board.
- The facts of a head, a panel, a run's card and a scorer's card stand 6 px apart as the boards have
  them: those parts set the kit's gap between facts for what is inside them, and nowhere else.

The formats of shares, money and times, and the optional fields of `GET /api/measure` that this
page reads, are written in [`benchmarks.md`](benchmarks.md), which shares them.

## A new scorer

`/<factory>/scorers/new`, reached by **New scorer** in the page's head, is built to the board
`ScorerNew`. It sends `POST /api/act/draft/check` and `POST /api/act/draft/publish`
([`ui.md`](../ui.md#acting-from-the-page)) and reads the
blueprint's stages from the factory's map.

- The form: the name (the scorer's folder), the description, what it grades (the rubric), the
  labels with their scores and the passing score, the sampling rate, the stages it applies to (the
  blueprint's own; none picked grades the task as a whole) and the judge's model. A field says
  what is wrong with it in place. The draft is kept in this browser, one per factory, until it is
  published or cleared with **Clear the draft**.
- The file: its path with **New file**, and its text as the server would write it, which follows
  every change. Nothing is written by typing.
- **Validate** asks the runtime to validate the factory with the file. What it finds wrong with
  the draft is listed with the file and the place; errors the factory had before are counted
  apart, and a file that is already at the path is said. A change to the form asks for it again.
- **Publish as a pull request** works once the factory validates: the runtime commits the one
  file on a branch of its own, pushes it and opens a pull request, and the page says each of the
  three and names the pull request by its mark, a link to it, or says what was left undone. It never merges.
- A control room that only reads shows the draft and `ofs validate`; one that acts as a delegate
  validates and does not publish.

Not built, and drawn off: **Open in editor**, and drafts of an automation and of a worker. What
differs from the board: the form is three cards where the board has one; the labels have no
coloured dot and their scores stand in fields with names; the sampling rate is a list of four
shares with no monthly estimate, since the runtime has nothing to reckon one from; the judge's
model is typed; the file is in the narrower column of the kit's page with an aside and scrolls
sideways where the board wraps it; the file's lines are not highlighted as choices change.
