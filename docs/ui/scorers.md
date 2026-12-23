# Scorers

A page of the new control room ([`ui.md`](../ui.md#the-new-control-room---next)), in
[`app/src/pages/scorers/`](../../app/src/pages/scorers).

The page of one factory at `/<factory>/scorers`: the rubrics that grade a sample of its tasks. It
reads `GET /api/measure?factory=<id>` and changes nothing. It is built to the owner's boards
`Scorers` and `ScorerDetail`, card for card. Its numbers are of the twelve weeks the server gives,
not of the board's ninety days, and say so; from a server that gives no weeks they are of all time
and say that. From top to bottom:

- The head: the title, what the page is, and **New scorer** (off).
- The filters with their funnel, and the range, drawn off.
- Four numbers, each with an "i" that says what it counts: **Overall pass rate**, **Tasks
  evaluated**, **Lowest pass rate** with its scorer, and **Validated**, how many of the scorers are.
- **Pass rate by scorer**: a line for each scorer by week, a chip with a box for each that takes its
  line away, the scale from the ten under the lowest value to 100%, each line's name at its end in
  its colour, and under the pointer (or the arrow keys) "Week of" with every line's value. The
  numbers are also a table that is not drawn, for a screen reader.
- **Built-in**, **Custom** and **Judges**. Every scorer of the runtime is a file of the factory, so
  all are under Custom, their lines dashed. A scorer's card is one link: its name, its pass rate,
  what it scores, its weeks as a small line with the area under it, how many tasks it scored, and
  under a line whether it is validated and how much it samples. The other two groups each say that
  nothing is there yet.
- A card at the foot: where the definitions live, with a button that is off.

`/<factory>/scorers/<slug>` is one scorer, and the path in the top bar ends with its name. Its head
has the way back, the name, whether it is validated and what it scores; then **Details** and
**Config**. Details has three numbers (pass rate, all-time cost, off, and agreement); **Trend**, the
pass rate by week (**Daily cost** is off); **Validation**, with the agreement record as it is;
**Scored tasks**, the last verdicts, narrowed by **Pass** and **Fail** with their counts, each task
by the first line of its request over the worker the verdict is of, leading to the task; and
**Proposals from its failed tasks**, which is not built. Config has the text of the scorer's file
as it is written, named by its path in the factory.

Drawn switched off, with "Not built yet":

| Control | Where | Why |
| --- | --- | --- |
| **New scorer** | The head | The control room writes no file; the board's page for it is not built |
| **Repo**, **Automation**, **Worker**, the range | Over the numbers | The read has one factory, no filter and twelve weeks |
| **Open scorers/ in editor**, **Open in editor** | The foot of the list; a scorer; its file | The page opens nothing on the reader's machine |
| **All-time scorer cost**, **Daily cost** | A scorer | The cost of an observer's turns is not summed by scorer |
| **On tasks it failed**, **On tasks it passed**, **Same label twice** | Validation | The record has one agreement over every label, and no verdict is asked for twice |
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
- **Built-in** and **Judges** are a line each that says nothing is there, not cards: the runtime has
  no scorer of either kind.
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
