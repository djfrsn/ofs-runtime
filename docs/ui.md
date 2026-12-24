# The control room (`ofs ui`)

The control room is a page on this machine, over the event log of every factory registered in
`$OFS_HOME`. It shows what needs a person, how each factory is doing, and what happened in each
task, step by step. It acts too, as whoever started it: it answers a gate, starts a task, cancels
or retries one ([Acting from the page](#acting-from-the-page) has the whole list). With
`--read-only` it changes nothing and shows the command to run instead.

It reads one thing outside this machine: while the page of a task with a pull request is open, the
server asks the forge how that pull request and its checks stand
([The one read of the forge](#the-one-read-of-the-forge)).

The page before this one is served by `ofs ui --classic` for one release, and is then deleted. It
only reads. [Its views](#views-of-the-classic-page) and
[its themes](#themes-of-the-classic-page) are described below.

## Start it

```sh
ofs ui                 # http://127.0.0.1:7419/, opened in your browser
ofs ui --read-only     # the same, changing nothing
ofs ui --no-open       # print the address only (or set OFS_NO_OPEN=1)
ofs ui --port 0        # any free port
ofs ui --theme my.css  # your own colours
ofs ui --classic       # the page before this one, which only reads
```

The second line it prints says what the page does: `answers gates as sam`, `answers gates as
foreman-bot (delegate)`, `answers no gate, may start tasks` (started inside a coding agent's
session that names no delegate) or `read-only`.

It loads nothing from another site, and needs no network but for what it shows of a pull request:
without one that card says so and the rest is whole. If port 7419 is taken, it stops and says
to choose another with `--port`. Ctrl-C stops it. `ofs start --serve` serves the same page with
the runner ([One command, and a hosted one](#one-command-and-a-hosted-one)). `--next`, which asked
for this page before it was the default, is accepted and changes nothing; with `--classic` it is
refused. `--host` is not an option of `--classic`.

`npm run build` builds both pages, installing the dependencies of [`app/`](../app) and
[`ui/`](../ui) first when they are missing, so a git clone or `npm install github:…` builds them on
`npm install`.

The page stays live: a new event in any factory shows within about a second, with no reload.

## The page

It has the frame, a sidebar and a top bar, and the pages of [`docs/ui/`](ui): the Dashboard over every
factory, and for each factory its Inbox, Tasks, Blueprint, Workers, Automations, Scorers,
Self-improvement, Benchmarks, Metrics, definition and settings. A toast names
the task of a gate that opens, or says how many opened together. [Factory settings](ui/settings.md) says what this machine is
set up as and holds the one setting that is the page's own, its look. What the page can change is
in [Acting from the page](#acting-from-the-page). For everything else it shows the command.

**For what drives the page from outside** (a test, a script, a person's tooling): the root element
has the attribute `data-reading` while the page is asking its server for anything, and not when it
has every answer it asked for. Nothing is styled by it and nothing reads it in the page; wait for
it to be gone before reading or measuring what the page shows. A read that failed and is tried
again counts as under way until it is given up.

**The sidebar** has the Dashboard at its top, with a button that collapses it, then one group for
every registered factory, in the registry's order. The head of a group has the factory's icon with a
mark of its state, its name, and at its end what needs saying: how many of its gates wait, else
"Can't run here", how many errors its files have, or "Can't be shown" for one whose state cannot be
read. Under the head is the branch its files are read from ("Viewing main"; "Viewing its folder"
outside git) and its pages: Tasks with the number of its tasks that wait for a person, Blueprint,
Self-improvement with the number of proposals to answer (of the factory you are in), Benchmarks,
Metrics, the views of plugins (each with a plug at its end), and Factory settings. One group is open
at a time: the factory you are in. A click on another head opens that group and closes the open one,
and a click on the open head closes it. On the Dashboard, which is of no one factory, the group that
was open last stays open, which the browser keeps until its tab is closed; at first it is the
factory of the address. Under the factories, **Recents** lists up to four tasks with their factory
and age. No record says which tasks a person opened, so these are the tasks that changed last, in
any factory. The mark before each is its state: an amber square for one that waits for a person, a
blue dot for one that runs or waits to try again, a red cross for one that failed, a green dot for
one that completed or that a person finished by hand, and a grey dot for one that is queued or cancelled.
At the foot is the first letter and the name of who is here: the actor name the runtime
would record for this machine (`OFS_ACTOR`, else the machine config, else the operating system's
user). Collapsed, the sidebar is a rail with an icon for the Dashboard and one for each factory.

**The top bar** says the factory and the page, or the page alone on the Dashboard and on All tasks; then whether a
runner is online, which opens what that means and the command that starts one; then the runtime's
version. While the page does not hear of changes it says so there ("Paused since 10:42 · retrying").

**The window's title** begins with how many gates wait, in every factory together: "(3) Tasks ·
storefront · ofs control room". It is the sum of what the heads of the groups say, `99+` over 99,
and nothing when no gate waits. The [first-run pages](first-run.md), outside the frame, say it too;
they follow no stream, so they ask for the overview again every 30 seconds. The page before this one
counted failed tasks there too; here they are in the Inbox of the Dashboard.

**What is of every factory at once** is the Dashboard, whose Inbox lists every open gate, failed task
and held task of the machine ([`ui/dashboard.md`](ui/dashboard.md)), and [All tasks](ui/all-tasks.md),
the list of tasks that the Dashboard leads to. An old address of the Inbox or of the tasks that names
no factory leads to them, unless it names tasks (`ids=`): then it leads to the factory of the first of
those that exists.

**Drawn and not built yet.** These are where the design has them, greyed, with the tooltip "Not
built yet", and lead nowhere: the search beside the Dashboard.

The frame reads two routes of its own besides `/api/overview`, both only after the overview has
answered, so nothing new is asked before the frame is drawn: `GET /api/frame` (the version, the
actor name and the recent tasks; about a millisecond) and `GET /api/frame/factories` (for each
registered factory its branch, the number of errors in its files and whether this machine can run
it). The second loads every factory's files: with six registered copies of this repository's own
factory it took 108 ms the first time and 17 to 21 ms after. The page asks for it when it opens,
when its stream connects or a factory becomes readable, and otherwise every five minutes.

The Factory settings page reads `GET /api/doctor`: what this machine is set up as, from the machine
config, the names of the environment's variables and the files of the home. Its answer holds no
value of a variable, no credential and no folder of this machine. Its Landing tab reads
`GET /api/factory/<id>/landing`: how the factory's own file says its changes land
([`ui/settings.md`](ui/settings.md#what-the-server-says)).

The same read gives the checks of [`ofs doctor`](cli.md#ofs-doctor---no-sessions---offline---json),
in the order the command prints them (`checks`): the `name` of each, its `state` (`ok`, `warn` or
`fail`), a `message` of one line, and the `fix` where the doctor says what to do.

- **`GET /api/doctor`** makes the checks that reach nothing outside this machine, as
  `ofs doctor --offline` does. It runs `git` on this machine and starts no agent, no `gh` and no
  program that prints a token; the line of each check it left out says what was not done and
  "(no ?probe=1)", with the state `ok`, as the command has it.
- **`GET /api/doctor?probe=1`** makes those too: it opens a session with each agent that is used,
  with no prompt, asks `gh auth status`, and asks each identity a factory names for its token.
  The line `default branch checks` asks the forge (`gh api graphql`), so its answer is given only
  with the probe; without one it is "not checked (no ?probe=1)".
  `probed` says which of the two an answer is. The page of another site cannot ask for a probe
  (403, by the browser's `Sec-Fetch-Site`). No page asks for one yet.
- **Checks are kept for 30 seconds** (`checkedAt` says when they were made), each of the two apart,
  and requests that come while they are made share them. An edit of the machine config ends them.
  What the machine is set up as is read on every request. With six registered copies of this
  repository's own factory an answer without a probe took 30 to 53 ms when the checks were made
  and 2 ms when they were kept.
- **Folders and credentials are taken out** of every line: the home is `$OFS_HOME`, any other
  absolute path is `<path>` with all that is under it, and a value that a variable's name or its
  own form says is a credential is `<credential>`. A path may hold spaces, so the words between
  one and a later slash of the same clause may go with it.
- **The answer is bounded**: at most 200 entries of each list and 400 characters of each text.
  Failed checks are kept before warnings, and warnings before the rest; `leftOut` counts what was
  left out.
- **It writes nothing**, so a factory is checked from its files as they are here: a branch is not
  fetched, and one whose commit is not copied yet is a warning that says so.

**Mode and theme** are the reader's own and are chosen on the Factory settings page: light, dark
or the system's, and one of the built-in themes ([`ui/settings.md`](ui/settings.md#the-look-of-the-page)
names each and whose palette it is) or the colours of a file given with `--theme`. The browser
keeps both (`localStorage`), nothing of them is sent to the server, and a small script of the
page's own origin (`/first-paint.js`, no inline script: the policy is as it was) puts them on the
root before the first frame, so a page that is opened again never shows in other colours first.

### Adding a page

Each page that is built has a document of its own, in [`docs/ui/`](ui): the page whose folder is
`app/src/pages/<page id>/` is described in `docs/ui/<page id>.md`, and a test (`test/docs.test.ts`)
holds that every such folder has one.

A page adds no line to a list: the registry, the made-up server, the workbench and the browser tests
find what its folder and its files hold, so two branches that each build a page change no file in
common. A page branch changes these, and nothing else:

| Files | What |
| --- | --- |
| `app/src/pages/<page id>/` | The page: `page.ts` (its entry), its component, `reads.ts`, its made-up answers, `<page id>.bench.ts` (its states), its tests |
| `app/src/kit/<part>.tsx`, `.css`, `.bench.tsx`, `.test.tsx` | A part the kit lacks, as new files; the `.bench.tsx` exports its sections of the workbench |
| `app/src/styles/tokens/parts/<part>.css` | That part's own sizes, paddings and shadows. A page has no stylesheet, and so no tokens, of its own |
| `test/browser/next/sections-<page id>.ts`, `<page id>*.test.ts`, `<page id>-support.ts` | What the workbench must draw of it, and its tests in a browser |
| `docs/ui/<page id>.md`, `docs/decisions/<page id>.md` | What it shows, the parts it brought to the kit, and what was decided |
| `src/ui/server/api/<name>.ts`, `test/ui/<name>.test.ts` | A route of its own, where the server has none |

An icon, a colour, a step of a scale, a change to a part the kit has or to the frame, and a field
of an answer that other pages read are shared: each goes to main first, in a small change of its
own. [Adding a page](design/language.md#adding-a-page) of the design language says what each file
holds and why these stay shared.

Its addresses are `/<factory>/<page>`, where `<factory>` is the factory's id, and deeper:
`/<factory>/tasks/<task>` and `/<factory>/tasks/<task>/events/<event>`, and for a page that has
places of its own `/<factory>/<page>/<part>` (a proposal: `/<factory>/improvement/<proposal>`). An address of the
classic page (`/#/task/<id>` and every other form) leads to the one that has it here. [The
frame](design/language.md#the-frame) says how it is laid out, and [Adding a
page](design/language.md#adding-a-page) how a page is added to it.

The page is [`app/`](../app), built into `dist/app/page`, and its server is `src/app/server/`. The
server mounts the same API handlers as the classic page's and keeps every rule of the [security model](#security-model)
below; besides, it serves the page's fonts (`.woff2`) and answers any address of the page, however
deep, with the page. For those who build it there are the workbench (`/workbench`) and the page that
uses each library once (`/workbench/proof`). What the libraries needed to run under the policy, and what the server costs in memory, is in
[Results of the proof](design/proof-results.md). `npm run ui-memory` measures the memory again.

## Themes of the classic page

The classic page (`ofs ui --classic`) has three built-in themes: **Default** (quiet greys, one amber accent), **Terminal**
(square corners, heavy borders, one monospace face) and **Soft** (large radii, tinted surfaces,
cards on shadows). The switcher in the header chooses one and this browser remembers it. The
address can choose too: `http://127.0.0.1:7419/?theme=terminal` (before any `#`).

Your own theme is one CSS file, given at start:

```sh
ofs ui --classic --theme ~/square-teal.css
```

```css
/* theme: Square teal */
:root[data-theme="custom"] {
  --ofs-radius-sm: 0;
  --ofs-radius-md: 0;
  --ofs-radius-lg: 0;
  --ofs-radius-round: 0;
  --ofs-accent: light-dark(#0f766e, #2dd4bf);
  --ofs-accent-tint: light-dark(#f0fdfa, #042f2e);
  --ofs-accent-line: light-dark(#99f6e4, #115e59);
}
```

The server serves the file at `/theme.css`, and the page links it after its own stylesheet and
outside every cascade layer, so what it sets wins. It is read again on every request: edit it and
reload the page, no restart. The switcher lists it as **Custom**, or under the name a comment on
the file's first line gives (`/* theme: Square teal */`, at most 40 characters), and it is the
default: the order of choice is the address, then the choice this browser remembers, then the
file given with `--theme` (Default without one). If you once picked another theme in the
switcher, pick yours there once. Choosing it sets `data-theme="custom"` on the root element, so
write its rules for `:root[data-theme="custom"]` as above; a rule written for plain `:root` would
apply under every theme. Without `--theme`, `/theme.css` is an empty stylesheet.

What a theme can set is a set of CSS variables in three layers. **Primitives** are raw values
(the grey and amber scales, the font stacks) that only the token files read. **Semantic** tokens
say what a value is for: the page, a surface, a line, text, the accent and its tints, the fonts and
text sizes, `--ofs-density` for spacing, the corner radii and border widths. **Component** tokens
(`--ofs-card-radius`, `--ofs-button-*`, `--ofs-badge-radius`, …) let one component differ from the
rest, and each defaults to a semantic token. Every part of every component also carries a stable
`data-slot` attribute a theme may target. The full list of tokens and slots is in
[`ui/README.md`](../ui/README.md). The kit page, `#/kit`, shows every component in every state
under the theme chosen, so a theme can be checked in one place.

The file is the person's own, on their own machine, but it is served under the page's own policy
(see Security model): the browser blocks `@import` and `url()` that point at another origin, so a
theme cannot load a web font, an image or another stylesheet from the network, and fonts are
system stacks. Nothing in the file is parsed or checked by the server. `ofs ui --classic` stops at start
(exit 2) when the file cannot be read, is not a regular file, or is larger than 256 KiB; if it
becomes so later, `/theme.css` answers 500 with the reason and the page keeps its own look.

## Views of the classic page

This section is about the page of `ofs ui --classic`, which is [`ui/`](../ui), built into
`dist/ui/app`. It only reads: for every action it shows the command to run in your own terminal.

![Overview](images/ui/overview-light.png)

The page follows the event stream. The header badge says what it is about in its own text —
**event feed: live** — so it is never read as "a runtime process is running", which is a different
fact and is on the overview (decision 192). If the stream stops (the server stopped, the laptop
slept), it says **event feed: not live since HH:MM:SS · retrying**, and the page reconnects on its
own.

The views that show **open gates** (the overview, the inbox and a task page) also read their gates
again every minute. A gate carries one thing the log does not decide — whether the note on it is
stale, which the server works out from its own clock when it reads ([`cli.md`](cli.md#ofs-gate-note-gate-id---text-text---as-delegate---json-ofs-gate-note-gate-id---clear---as-delegate---json))
— and a gate nobody touches sends no event at all, so there would be nothing to follow.

The document title carries what needs a person while that is above zero: `(3) Inbox · ofs control
room`. It counts the same things the overview's **Needs you** does (open gates and failed tasks)
and follows the event stream, so a window in the background still says that something is waiting.

The header holds the product name, the views (Overview, Tasks, Inbox with the number of **open
gates** beside it — the badge says what it counts, in its text and in its tooltip — Map, Numbers,
Measure, Improve), a "read-only" note and the event-feed indicator. A window narrower than 976 px
shows the view icons alone; their labels stay in the markup for the keyboard, the tooltip and a
screen reader. Under 560 px (a phone) the header has two rows, the view icons on the second. The
page does not scroll sideways at any width from 320 px up. Every view has its own address, so
links and the back button work:

| Address | View |
| --- | --- |
| `#/` | Overview |
| `#/tasks` | Tasks (filters in the address: `?factory=`, `status=`, `stage=`, `q=`, `ids=`, `view=board`) |
| `#/inbox` | Inbox |
| `#/factory` | Map of the first registered factory (where the navigation's **Map** goes, from wherever it is clicked) |
| `#/factory/<factory-id>` | Map of one factory (`?stage=<name>` opens one stage) |
| `#/numbers` | Numbers (`?range=`, `factory=`, `split=`) |
| `#/measure` | Measure (`?run=<run-id>` shows one benchmark run) |
| `#/improve` | Improve, for the first registered factory (`?factory=<id>`, `proposal=<id>`) |
| `#/task/<task-id>` | One task |
| `#/task/<task-id>/e-<event-id>` | One task, scrolled to one event (event ids start with `e-`, so this reads `e-e-…`) |

**Overview.** At the top, in words as plain as the heading: **runtime process running**, or **no
runtime process: queued and running tasks will not move**. That is the one fact that decides
whether anything on the page is moving (the runtime process is the page's word for the runner,
`ofs start`). Beside it, run slots in use out of the machine limit; when
no process is alive and tasks are queued or running, a callout says they will not move until you
run `ofs start`.

Then **Needs you**: its count carries what it counts, in the same words as the lists under it —
*3 open gates · 1 failed task* — and the link beside the heading says the same (*Open 3 gates in
the inbox*), as the navigation's badge does (*3 open gates*): no number stands on its own
(decision 194). Under it: every open gate in every factory, oldest first, with its question, the
task, the permitted answers and the exact `ofs answer <gate-id> <answer>` command with a copy
button, followed by the failed tasks. Each failed task carries the exact `ofs retry <task-id>`
command, with the same copy widget the gates use and a note that **a person runs it, in their own
terminal, or a delegate given the command**.

Then one card per factory: its repositories, how many tasks are running, queued, at a gate,
failed, completed and cancelled (each number links to the filtered task list), open gates, and the
cost today and over 7 days. A factory registered but never run shows as a card with no tasks and
the `ofs run` command; a factory whose store cannot be read (a newer schema, say) is named below
the cards with the reason. Each card links to that factory's **Map**. An empty home says how to
begin (`ofs register`, `ofs run`).

**Tasks.** A list or a board (columns by stage). Filter by factory, status, stage, or free text
(id, **ticket key**, request, factory). Press `/` to jump to the filter. Each row shows the id with
the task's ticket key under it when it carries one (`ofs run --ticket`: which slice of the plan the
task is), the first line of
the request, the stage, the status with what it means (the meaning wraps over as many lines as it
needs; nothing is cut off), its age, the time in its current status, when it **finished**, the
cost, and the rework count. A card of the board names the key beside the id, and the task's own
page shows it beside the id in its title row. Long lists load in pages as you scroll. `?ids=t-a,t-b` narrows the list
to exactly those tasks and says so above it, with a button that drops the filter again: that is how
each number of the **Numbers** view and each pattern of the **Improve** view link to the tasks
behind them.

**Finished** is the time of the task's terminal event, and is empty for a task that has not
finished. The column header is a button that sorts the list by it, newest first, with the tasks
that have not finished after them; the sort is in the address (`?sort=finished`), so the order can
be linked to and survives a reload.

**Rework** is one number with one definition, stated under the list and used unchanged by the
Numbers view: *how often a task was sent back*, whatever the number of stages it then goes through
again (the whole definition is under [The numbers](#the-numbers); decision D-sent-back-1). A retry, a
rejected output, a failed check and another run of a waiting command are not counted by themselves.
A task with rejected outputs or a retry can therefore show `0` here — the column says what it
counts, in its header's tooltip and in the legend under the table, so the zero is never a bare one
(decision 195).

A task whose status is `running` while **no runner is alive** is shown as **running · no
runtime process** — in the list, on the board and on its own page. The status is what the log says;
whether anything is working on it is what the machine says, and the page says both.

**Inbox.** Everything a person has to decide, in one place. The "Needs you" strip of the overview
links here (*Open 3 gates in the inbox*), and the navigation carries the number of open gates with
those words beside it.

![Inbox](images/ui/inbox-light.png)

First the **open gates** of every factory, oldest first. Each one shows, for one gate:

- the question as the gate presented it, and what the stage presented (for a gate asked for
  mid-work, the worker's question alone);
- the permitted answers, or the expected free text;
- the exact `ofs answer <gate-id> <answer>` command for each permitted answer, each with a copy
  button, and the note that **only a person answers, in their own terminal**: this page cannot;
- when someone said they are looking at this gate, a line with who, how long ago and what they are
  doing, marked *stale* past the machine's limit (`ofs gate note`,
  [`cli.md`](cli.md#ofs-gate-note-gate-id---text-text---as-delegate---json-ofs-gate-note-gate-id---clear---as-delegate---json)). It is a note,
  not a claim: whoever may answer the gate still answers it, and this page writes no note. The
  overview's gates and the task page's open gates carry the same line (`note` in the API's gate
  record: `by`, `delegate?`, `text`, `at`, `stale`). Whether it is stale is the **server's** answer,
  by its own clock and the machine's limit, as it is for every other reader; the page shows what it
  was told and decides nothing of its own. Because a gate nobody touches sends no event — while its
  note goes stale, is withdrawn or is replaced — the three views that show gates (this one, the
  overview and a task page) **read their gates again every minute** besides the events they follow,
  so what is shown is at most a minute behind a fresh read, and a reload an event lost (one that
  arrived while a request was in flight) is picked up by the next read;
- the task's request, in full;
- the accepted outputs of the gate's stage, as they are stored;
- every commit of the task with its changed paths (the log keeps at most 50 per commit, and says
  how many more there were);
- a slot for the task's **evidence sheet**.

The evidence sheet is the same HTML `ofs evidence <task>` writes, made from the task's events. It
is shown when the task has an **approved proof plan**, in a frame with an empty `sandbox`
attribute, served from its own address (`/api/task/<id>/sheet`) under its own policy: inline style
and the images and videos it inlines as `data:` URIs, no script, nothing over the network, and
framing only by this page. When the task has no proof plan the slot says *no evidence sheet: this
task has no proof plan*; when it has one nobody has approved yet, it says so.

Below them, the **answered gates** of every factory, most recently answered first, twenty at a
time ("show more" loads the next page). Each shows the gate, the task, the answer, the person's
exact words, and `by`, `channel` and whether the answer was interactive. An answer recorded as
non-interactive, or from a script, test, CI or bot channel or operator, is labelled **not a
person**, never as one — the same rule as the timeline (decision 86). `by` and `channel` are read
as words separated by `-`, `_` or a space, so `ci-runner` and `bot-api` count as much as `ci` and
`bot` (decision 128).

Every text on this view comes from the event log and is shown as text.

**Map.** The blueprint of one registered factory, drawn as a graph.

![Map](images/ui/map-light.png)

The blueprint comes from the factory's files, loaded and resolved by the very functions a run uses
(`validateFactory`: the schemas, the invariants, `extends`, the §4 cascade and the post-expansion
checks; then the machine's role mapping, its adapters and its permission policy). Component sources
are opened **offline**: a git source is read from its cache or reported as unavailable, and nothing
is fetched or written (decision 95).

The graph shows, per stage: its name, its worker, the **adapter and model it runs on this machine**
(after the machine's `roles` mapping, so a role worker shows the model this machine gives it), its
**session mode** — `inline` when the stage's worker already drives its scope, `child` when the scope
worker opens a run of its own — and how many checks and gates it has, and its `maxVisits` when that
is not the runtime's default of five. A stage with `x-ofs.review: true` has **no one model**: its
box says *reviewer chosen per task*, and its panel, the workers list and the list under the graph
say **who reviews** — that the review policy picks the reviewer for each task, by independence from
the author's model, and the candidates in the order it would rank them on this machine (the role's
own mapping, then its `candidates`; ties go to the first), with the escalation models when the
mapping names them. The first entry of a role mapping is never shown as if that model reviewed
(decision 191; docs/review.md). A **nested scope** is a box that holds its own graph. Each transition carries its
`when` text; a transition back to a stage the task has already passed is drawn as a **loop**: dashed,
out of the top of the box, down a lane on the left and back in above the target, so it never runs
through another box. `start` and `end` are rounded boxes.

A **live layer** over the drawing marks each stage that has tasks in it with the number, and the
panel **Where the tasks are** lists every unfinished task with its stage and a link to it. Its
count says what it counts — *2 unfinished tasks of this factory* — beside the number (decision
194). Both follow the event stream: a task that moves shows within about a second, with no reload.

The panel **Triggers** lists the factory's poll triggers, as `ofs triggers --factory` prints them
([cli.md](cli.md#ofs-triggers-automation---factory-f---limit-n---failed---json)): each automation with its
schedule, the time and result of its last poll (`ok` or `failed` with the reason) and its counts,
how many polls in a row failed when the last one did, a link to each task that poll started, and
when it is next due. When no `ofs start` process runs
it says the triggers are not being polled and gives no due time; a factory without one says so.

A new poll shows in the panel within about a second, with no reload, also when it started no task
and so wrote no event. While a page is connected, the server reads the number of the newest poll in
each factory's poll log each time it looks for new events (every half second, one index lookup),
and announces a new one on the event stream as `polls`, with the factory's id. The page then asks
for the triggers again. It also asks when the stream opens, for a poll recorded while it was not
live, and on this factory's events, as the live layer does. With none of these it asks for nothing
and draws nothing again.

The panel's data is
`GET /api/factory/<id>/triggers`; `GET /api/factory/<id>/triggers/<automation>` (`?limit=`,
default 20) gives one trigger's polls newest first, as `ofs triggers <automation>` does. Both read
the poll log from the store opened read-only and never run a poll.

Click a stage, or Tab to it and press Enter or Space, and its **definition** opens beside the graph:
the scope, the worker and what it runs on, the session mode, the visit and attempt limits, every
transition with its condition, the prompt, the inputs, the outputs and the output schema, the checks
with their commands and timeouts, the gates (with **how each one opens**: always, by `when` — the
scope worker decides —, by `x-ofs.openIf`, a command, or only when the agent asks), the review and proof-plan settings, the
**permission policy** its agent answers tool requests under, and the **recent visits** of that stage
with a link to each task. The open stage is in the address (`?stage=<name>`), so it can be linked
to; a picker above the graph moves to another factory, and the navigation's **Map** always goes to
the first registered one.

The permission policy is the effective one, built as a run builds it (`defaultPermissionPolicy`,
then the machine config's `permissions`, then the factory's `x-ofs.permissions`): what applies when
no rule matches, then every rule in order with its action, the kinds, location, command, tool and
path patterns it matches, its reason, and **which layer it came from** — the runtime, this machine
or the factory. When a layer used `mode: replace`, the panel says that it dropped the rules before
it. `x-ofs` has no per-stage override, so one policy answers for every stage and the panel says so.

Beside the graph:

- **whether this machine can run the factory**: it says yes only when a run would start. It says no
  for an unmapped role, a harness type with no adapter, a declared repository with no checkout or
  whose checkout folder is gone (with `ofs checkout <owner>/<name> <directory>`), a `factory.yaml`
  that now names the factory something else than the registry does (with `ofs register`), a
  permission override the runtime refuses, and a setting the schema allows but the executor's
  readers cannot read;
- the **workers**: the role each declares, the adapter and model it runs on here, the shared
  component it extends, and what it runs in this blueprint;
- **from `extends`**: each resolved component with the reference as authored, the version chosen and
  the source it came from (never a path of this machine), and each stage an import supplied;
- the **validation diagnostics**, with their code, file and pointer.

The whole blueprint is also an ordered list under the graph (**Stages and transitions as a list**),
scope by scope, with every stage's worker, model, session and visit limit, each transition with its
condition in full, and how each gate opens: the drawing is never the only way to read it, and no
text a box had to clip is lost. Each entry in the list opens the same stage panel.

The drawing is SVG built element by element — no HTML string anywhere — laid out by the page's own
code (`ui/src/views/factory/layout/`, no dependency). The layout is a pure function of the
blueprint, so the same factory looks the same on every reload; it is tested on its own
(`ui/src/views/factory/layout/map-layout.test.ts`: determinism, no two boxes and no two condition
labels on each other, a blueprint with forty stages, nested scopes and loops). The graph scrolls, and the zoom buttons shrink it, enlarge it or fit it to
the window; it opens fitted.

A factory that does not load or does not validate has **no graph**: its diagnostics stand where the
graph would, with the `ofs validate` command. The live layer still works, because the event log is
readable even when the files are not. A factory whose files are fine but which this machine cannot
run (a checkout that is gone, a rename) keeps its graph and says so beside it.

![Map of a factory with a nested scope](images/ui/map-scopes-light.png)

![A review stage: who reviews is the candidates the policy ranks](images/ui/map-review-light.png)

**Numbers.** What finished, what it cost, and what needed a person.

![Numbers](images/ui/numbers-light.png)

Three controls sit above the numbers, and all three are in the address
(`#/numbers?range=30d&factory=<id>&split=model`):

- **Range**: today, 7 days, 30 days, 90 days, all.
  *A task counts in a range by the time of its last terminal event: the event that set its final status of completed, failed or cancelled.*
  A task that failed and was retried counts by whatever finished it in the end; a task still
  running counts in no range. **All** has no start of its own, so it never prints `1970-01-01`: it
  says **all time**, with the dates of the first and the last task that finished in that scope.
- **Scope**: *One registered factory, or every registered factory together.*
  Every registered factory is offered, readable or not; one whose state cannot be read has no
  numbers and says why, in the words of the read layer.
- **Split**: none, by worker, by model, by adapter. The whole range comes first, then one block per
  group.
  *The worker, model or adapter of the task’s last stage turn (a judge’s turn does not count); a task whose log records none is in the group “not recorded”.*

Every number carries its definition on the card under it, and its value is a link to the task list
filtered to exactly the tasks it counted (`#/tasks?ids=…`). A number the log does not report is
shown as **not reported**, never as zero — and it still leads to the tasks it is about: when no
completed task reported a cost, the sum says *not reported* and links to the completed tasks
themselves (decision 193). A range in which nothing finished shows no numbers at all: it says so,
says what to do, says how many tasks have finished in that scope in all, and offers **the next
wider range that has something** as a link (*Show 7 days — 7 tasks finished in it*). When no wider
range has anything either, it says that another scope does.

The numbers, as the code computes them (`src/numbers/report.ts`; each line is the one the page
shows under the number):

| Number | Definition |
| --- | --- |
| Completed | Tasks whose last terminal event in the range set the status completed. |
| Failed | Tasks whose last terminal event in the range set the status failed. |
| …resolved | Failed tasks in the range that are resolved and were not retried since: a person marked them as finished by hand (ofs resolve), or the runtime found their work in its target branch. They are counted as failed as well: the factory did not finish them. |
| Cancelled | Tasks whose last terminal event in the range set the status cancelled. |
| Cost, sum | The sum of usage.costUsd over every agent turn of the completed tasks in the range, judge turns included; a turn whose adapter reported no cost is never counted as zero, and a cost the runtime estimated is counted under “Estimated” instead, never here. It links to the completed tasks that reported a cost, or, when none did, to the completed tasks themselves. |
| Cost, median per task | The middle per-task cost of the completed tasks that reported one, the mean of the two middle ones when their number is even. |
| Estimated, beside the sum | The sum of usage.estimatedCostUsd over the agent turns whose adapter reported no cost and whose model has a price: what the runtime worked out from the turn's tokens, not a cost anybody reported. It is never part of the sum above, and a reported cost is never estimated over. |
| Tasks with no cost reported | Completed tasks in the range with neither a reported nor an estimated cost, a task whose agent turns have neither and a task with no agent turn alike. |
| Turns with no cost reported | Agent turns of the completed tasks in the range with neither a reported cost nor a price to estimate one from. A turn with an estimate is not one of these. |
| Gate answers | gate.answered events of the tasks in the range, without the answers an approval at an earlier gate gave (ofs answer --to), since nobody acted at those gates; the mean is that count divided by the tasks in the range. |
| …by a person | Gate answers recorded as typed by a person in an interactive terminal. |
| …not a person | Gate answers recorded as non-interactive, or from a script, test, CI or bot channel or operator: counted apart and never as a person’s. |
| Criteria given | Acceptance criteria given with the request (the criteria of task.created), summed over the tasks in the range; the mean is that sum divided by the tasks in the range, a task given none included. |
| Criteria in force | Acceptance criteria in force when the task finished: those of the last gate.answered that carries criteria, else those given with the request. |
| Answers that changed criteria | gate.answered events that carry criteria: answers at a gate that changed what the task is asked for. |
| …criteria added | Single criteria such answers added (criteriaOps with op add). An answer in a log written before criteriaOps existed counts every criterion it carries as added. |
| …criteria removed | Single criteria such answers removed (criteriaOps with op remove). An answer in a log written before criteriaOps existed counts every criterion in force before it as removed. |
| …criteria changed | Single criteria such answers gave a new text and left their id (criteriaOps with op change). |
| Decisions recorded | Decisions the request did not settle, as the task’s stages recorded them: the entries of outputs.decisions of every output.accepted marked decisions, summed over the tasks in the range; the mean is that sum divided by the tasks in the range, a task that recorded none included. |
| …named in an answer | Recorded decisions that a later gate.answered of the same task named by id (D1, D2, ...) in its text, each counted once however often it was named. |
| Kickbacks | edge.chosen events marked kickback: an edge that followed a gate answer and sent the work back to be done again, to a stage the task entered no later than the gate's own or after an answer its gate declares as a rework. An answer that takes the next step once more is not one. |
| Retries | task.retried events: a person made a failed task runnable again. |
| Cancels | task.cancelled events: a person stopped a task. |
| No intervention but a required gate answer | Of every task that ended in the range (completed, failed or cancelled), the share that completed without needing a person: no act that only exists when something went wrong (an answer to a gate opened at a limit, a retry, a resolution by a person, or work done on the task from outside the factory): a failed or cancelled task counts against it. |
| Time to completion, median | The middle time from task.created to the completing event, over the completed tasks in the range. |
| Time to completion, 90th percentile | The time from task.created to the completing event at the 90th percentile by nearest rank: the value at position ceil(0.9 × n) of the sorted times. |
| Rework | Rework is how often a task was sent back: the times it entered a stage it had been in before and had first entered earlier than the stage it left, or entered the stage it had just left once more. From review back to implement and on to review again is one. A retry, a rejected output, a failed check and another run of a waiting command are not counted by themselves: only entering a stage is. |
| Stage visits above one | Visits of each stage above one, summed over the tasks in the range: a stage a task entered three times adds 2. |
| Rejected outputs | output.rejected events: a stage result the runtime sent back, because it did not match the output schema or because a check failed. |
| Failed checks | check.ran events with passed false, by check name. |
| Permission denials | permission.decided events with the decision denied, by the class of the request: the first simple command of the line (wrappers and assignments skipped, a shell keyword as “shell <keyword>”), or, when the request named no command, the tool and whether its target was inside or outside the task’s workspace. No group holds a path of this machine; each row holds the reasons for the refusals and up to three of the requests as they were asked. |

`GET /api/numbers` also answers how often the factory needed a person (`hands`, `handKinds`,
`changesOfMind`, `mindKinds`, `notes` and `workBetweenInterrupts` of each group, and `days`). The
new control room's Reliability tab shows them, all but the notes ([`metrics.md`](ui/metrics.md)),
and calls them "Needed you" and "You steered"; their definitions come with the answer as the others do:

| Number | Definition |
| --- | --- |
| Needed you | Acts that only exist when something went wrong, on the tasks in the range: an answer to a gate the runtime opened at a limit (gate.opened with mode limit, such as visit-limit), a task.retried, a task.resolved by anyone but the runtime, and a task.intervened of the kinds take, push, merge, rerun, config and worktree. A push, a merge or an edit of the worktree that was told counts once with the push or merge the runtime noticed. The mean is that count divided by the tasks in the range. |
| What it needed you for | The times it needed a person in the range by what each was, most first: limit (an answer at a limit), retried (task.retried), resolved (task.resolved), and the kinds of task.intervened (take, push, merge, rerun, config, worktree). They add up to that number. A kind there was none of is left out. |
| You steered | Acts a person can do at any time for any reason, which the record cannot tell from a correction, on the tasks in the range: a message to a worker (message.sent), an answer at a gate the blueprint declares that sent the work back (edge.chosen marked kickback after such a gate), and a task.cancelled by anyone but the runtime. They are never counted as times it needed a person and never lower the share done autonomously. The mean is that count divided by the tasks in the range. |
| How you steered | The times a person steered in the range by what each was, most first: rework (sent back at a gate), cancelled (task.cancelled) and message (message.sent). They add up to that number. A kind there was none of is left out. |
| Notes | task.intervened events of the kind note, on the tasks in the range: something written down about a task. A note is not a time it needed a person. The mean is that count divided by the tasks in the range. |
| Mean work between interrupts | Mean work between interrupts (after SEMI E10): the tasks that ended in the range, divided by the interrupts among them. An interrupt is a failed task or a completed task that needed a person at least once. There is no value when there was no interrupt. |
| …interrupts that failed | Interrupts that were failures: tasks whose last terminal event in the range set the status failed, whether or not a person had stepped in. |
| …interrupts that were assists | Interrupts that were assists: completed tasks in the range that needed a person, each counted once however often it did. |
| By day | One point for each UTC day the range touches, over the tasks in the range that ended on that day: how many ended, completed, failed and were cancelled, how many needed a person, how often they did, how often a person steered them, the share done autonomously and the mean work between interrupts, each as defined for the range, and the share done autonomously over the seven days that end with that day, which reads the days before the range as well. An act counts on the day its task ended, not the day it was made. The first and the last day hold only what is inside the range; all time starts on the day the first task ended. A day on which no task ended has no share and no mean. |

The **Rework** line is the one the task list states under its own Rework column: one definition,
two views.

The **permission denials** are grouped by the *class* of the request, by the very function the
improvement report groups by (`src/model/commands.ts`, which both `src/improve` and `src/numbers`
import — one implementation, decision 190; the rule itself is decisions 166 and 168). So fifteen
different `rm …` lines are one row, `rm`, not fifteen. No row holds more than one line of text and
none holds a path of this machine. Under the class stand the reasons of the refusals, each with how
many it refused; a refusal from before the reason was recorded is counted in the row and in no
reason. A row opens on up to three of the requests as they were asked,
each cut at 300 characters.

A tool call is *inside* or *outside* **the task's own workspace folder**, which the view is told,
as the improvement report is: `$OFS_HOME/factories/<id>/workspaces/<task>`, and the same folder
with its links resolved (`workspaceSpellings` in `src/exec/home.ts`), because an agent writes the
path either way. Neither view reads the shape of the path instead: a path that merely looks like a
workspace, in another home, is outside this task's (decision 190).

Every number but the permission denials follows the split; the denials are always of the whole
range. A fifth control is not needed for the stages, the checks and the request classes: each of
those is a short list, with one row per name and its count.

**Measure.** How well the work scores, and what the benchmark runs compared. Read-only, from each
factory's own records: the scores in its event log, the agreement record of each scorer
(`factories/<id>/scorers/<slug>/agreement.json`) and the benchmark reports under
`factories/<id>/bench/runs/<run-id>/` in `$OFS_HOME`. Nothing here runs a scorer or a suite; for
that it shows the command.

![Measure](images/ui/measure-light.png)

**Scorers.** One card per scorer of each factory — a scorer with a verdict in the log, a scorer
with an agreement record, or both. Each one carries:

- its **state**, from its agreement record alone: **validated** only when the record's `n` and
  `agreement` meet the thresholds the record itself stores *and* it was computed under the rubric
  the latest verdict was made with. The numbers are checked again here; the record's own
  `validated` flag decides nothing, so a stale or hand-written file cannot turn an unvalidated
  judge into a measurement. The rubric must be named on **both** sides: a record that does not say
  which rubric it is of, and a latest score that does not say which rubric it was made under, each
  leave the scorer unvalidated, because neither can then be tied to the other. Only a scorer with
  no score in the log at all is judged on its record alone. Anything else is **unvalidated**, with
  the reason in words (no record yet, no rubric named, no thresholds to judge by, the rubric or the
  labels changed since the record, or the agreement is below the thresholds);
- its **pass rate** with the number of verdicts behind it (`passed / verdicts`), which is **not
  reported** when the log holds no verdict of it, never 0%;
- the record's own numbers: the agreement, `n`, Cohen's kappa (reported, never a threshold) and
  the thresholds it was judged against;
- its **last verdicts**, at most ten, newest first: the label, pass or fail, the target
  (`worker <id>`, `stage <name>` or `task`), the judge's reason as text, when it was recorded, and
  a link to the task it judged.

**Every score of a scorer that is not validated carries "unvalidated" beside it** — the rule of
docs/measure.md, in the view: an LLM judge is a measurement only after it agrees with a person's
labels. A validated scorer's scores say "validated" instead, by the scorer's state now, not by the
flag the event carried when it was written (decision 132).

**Benchmarks.** Every run of every factory, newest first, with its suite, its factory, when it
started and how much it holds. One of them is shown — the newest whose report file reads, or the
one `?run=<run-id>` asks for — as:

- its **configurations**: what each overrode, its code pass rate (`pass / (pass + fail)`), its cost
  and its mean duration. A configuration that did not run says so with the reason instead of a rate,
  and a cost no adapter reported is **not reported**, never `$0.0000`;
- a **chart of cost against pass rate**, one point per configuration, drawn by the page's own code
  as SVG (`ui/src/kit/chart-layout.ts`, no library): the pass-rate axis is always the whole of 0 to
  100%, and the cost axis runs from zero to a round number at or above the highest cost. A
  configuration with no reported cost **is not drawn at zero**: it stands under the chart as *cost
  not reported*. The same values are in a table beside it, so the drawing is never the only way to
  read them;
- a **table of configuration by task**: each cell holds that pair's trials with the outcome the
  task's **code checks** decided, the time and the cost. A cell that did not run says **not run**
  with the reason (a filter, a setup error, or a provider that refused), and a cost the adapter did
  not report says **not reported**;
- the **judge**: how many verdicts it gave and what its turns cost, apart from the configurations'
  cost and never counted in it, as the report of `ofs bench` prints it. The two are counted apart: a
  verdict is a label the judge gave, whether or not its adapter said what the turn cost, and a judge
  turn that gave no label still counts what it spent. A judge verdict is always unvalidated.

A run whose `report.json` cannot be read is still in the list, with the reason, and the newest
readable run is still shown: one broken file never takes the view down. A home with no scorer and
no run says what to do, with the commands (`ofs score`, `ofs bench`). Every text on this view comes
from a log or from a run file and is shown as text.

**Improve.** What repeats in one factory's log, and the changes a person has proposed from it
([improve.md](improve.md)). Read-only like every view: it starts no proposal and dismisses none.

![Improve](images/ui/improve-light.png)

A **factory** control sits above it, as the map has one, and is in the address
(`#/improve?factory=<id>`); the navigation's **Improve** goes to the first registered factory.
Under it stands the rule the report works by: *a pattern is a candidate with at least `minSignals`
signals from `minTasks` different tasks* — the thresholds in force for that factory
(`x-ofs.improve`) — and what was left out (the signals of a merged or dismissed proposal are not
counted again).

Then the **patterns**, candidates first and then the rest, in the order `ofs improve --report`
prints them. Each one shows its id, its label, how many signals it holds and from how many tasks,
when its last signal was, whether it is a **roll-up** (with its largest members and their counts)
and whether a proposal is open on it. Its tasks are a link to the task list filtered to exactly
them (`#/tasks?ids=…`). A candidate with no open proposal carries the exact command —
`ofs improve --pattern <id> --factory <name>` — with a copy button, and the note that **only a
person starts a proposal, in their own terminal**, and that it runs one agent session.

Below them the **proposals** of the factory, newest first: the state (open, merged, dismissed,
refused), the pattern, the branch or the patch file, the cost the record states or *not reported*,
and when it was started. Opening one (`?proposal=<id>`, so it can be linked to) shows:

- the agent's summary, who started it and from where, and the worker, adapter and model its
  session ran on;
- each **change**: the file, what changed, what it is expected to prevent, and the pattern and the
  event ids behind it — each event id a link to that task's timeline at that event;
- the **diff**: the text when the record holds one, otherwise the command that prints it
  (`ofs improve diff <id>`, from any folder) with a copy button. The server never runs git for a
  diff;
- the command that compares the current factory with the proposed one on its benchmark
  (`ofs improve compare <id>`, from any folder) with a copy button, or the record's note that the
  factory has no suite;
- for an open proposal, `ofs improve dismiss <id> --factory <name>`, with the note that **only a
  person runs it**;
- for a refused one, every reason the runtime gave, turn by turn, and that nothing was kept.

Everything on this view comes from the event log or from a proposal record, and is shown as text.

**Task.** The header holds the full request, the status and what it means, the position in the
blueprint, the workspace and branch, the base and head commit of each repository, duration,
tokens, cost and rework. **Duration** says what it measures beside the number and in its tooltip:
*wall time from the task's creation to its terminal event, waiting included* — not the time its
agents worked. A gap in the **cost** says what was not reported in words — *1 turn reported no
cost* — the same words the Numbers view uses for its *Turns that reported no cost*, never a bare
*(1 not reported)*. A cost the runtime **estimated** (a turn whose adapter reported tokens but no
cost, [events.md](events.md#what-a-turn-cost)) is shown as an estimate and never as a reported
one: the amount carries a `~` and the note says *~$0.0123 estimated from token prices over 2
turns*. An estimate is never added into a reported sum, so a mixed sum shows what was reported and
says beside it how much was estimated. A failed task carries the exact `ofs retry <task-id>` command here too, with
the same note of who may run it. An open gate shows its answer commands right there. A task
whose runtime delivered a **pull request** ([delivery.md](delivery.md)) has one more fact: its
number as a link, the head and base branches, and *draft* when it is one. There is no view of a
delivery; the header is where a reader already looks for the task's facts (decision 295). The
task's response also carries `onto` — the task it was started on top of and that task's branch —
and, on the delivery, `stack`, the pull requests of its stack bottom to top
([delivery.md](delivery.md#a-task-on-top-of-another-task)); the page does not show either yet.

Above the timeline stands the **stage summary**: one row per stage visit, in the order the task
made them (`src/numbers/visits.ts`). Each row holds the stage and its visit number (a second visit
is marked *rework*), the worker and the adapter and model its turns ran on — for a review stage,
the reviewer the **review policy** chose for that visit, with how independent it was, or the
reason the review was skipped — every check of the visit with the result that stood (a check that
failed and later passed shows the final result first and *after failing earlier in this visit*),
what the visit's own turns cost (*not reported* when no turn reported one), and when it ran. The
stage name is a link that scrolls the timeline to that visit; when that part of the log has not
loaded yet, it is scrolled to as soon as it has. The cost of a row is the cost of the stage's own
turns: an edge choice, a gate decision and a judge are counted on the task, not on the stage
(decision 196), and the rows say so.

Below is the **timeline**, grouped by stage visit (a stage entered twice has two groups, and the
second is marked *rework*). A rail on the left marks each event by kind:

- Agent turns: worker, adapter, model, the reasoning effort the agent reported and who decided
  it (*effort medium (default)*, *effort high (selected)*, or *effort not reported*; the event's
  `reasoning`, [`events.md`](events.md)), tool calls, tokens and cost — *cost not reported* when neither the
  adapter nor a price gave one, and *~$0.0031 estimated* when the runtime worked it out — and the
  first line of the reply. The full
  prompt and reply unfold in place, loaded only when you open them, in pages for large ones. A
  turn that was asked but has not answered yet shows as *Agent turn asked*, from its
  `turn.started`. A session the driver opened or loaded shows as *Session opened* or *Session
  loaded*, with the adapter, model and effort it was configured with (`session.configured`), and
  a kept session whose level the agent changed between turns as *Session kept, level changed*.
- Checks: the command, exit code and duration; the output on demand, or **no output** when the
  command printed nothing (never a button offering 0 B).
- Permission decisions (allowed or denied, with the command, and why when denied), outputs accepted or rejected (with
  the reason), commits (with paths), sessions, errors.
- Edges: every option with its condition, the one chosen and the reason. A *kickback* (back to
  a stage already visited) is marked.
- Gates opened and answered. Human interventions (a gate answer, a cancel, a retry) stand apart,
  with the person's exact words and the recorded `by` and `channel`. An answer given by a
  non-interactive operator (a script, a test, CI) is labelled **not a person**, never as a
  person.
- Proof plans, criteria and their evidence, the computed risk tier, the reviewer chosen, scores
  (always marked *unvalidated* unless the scorer's agreement with a person's labels validated it).

**A turn in flight.** At the foot of the timeline stands the turn the runtime is waiting for: the
task's latest `turn.started`, unless a `turn.completed` for the same session key came after it,
and while the task is still `running`. Only the latest one can be running — a task's turns are
asked one at a time — so an older announcement without an answer is a turn that died with its
process, and showing it would be a lie. It reads *Turn running since `<time>`*, with the stage (or
the decision), the attempt, and the worker, adapter and model the turn runs on. It goes away as
soon as the turn completes or the task leaves `running`. When **no runner is alive** — the
same fact the overview shows — it says *Turn started `<time>`; no runtime process is running it
now* instead: the turn was announced and nothing is working on it, which is what a runner that
died leaves behind. This changes nothing in the task list: its *In status* cell still says when
the status last changed.

### Documents of a task

Under the header stands a **Documents** block when the task has any
([execution.md](execution.md#documents-of-a-task)): a spec, a design or a mock-up
attached by the person who started the task or by one of its stages. It lists them —
title, kind, size, who attached it, version and when — and shows the chosen one below, with a link
that opens it in its own tab. The newest version of each name is what the page shows; an earlier
one is read with `ofs document <task> <name> --version n`.

A document is a page written by a person or by an agent, so it is **never part of the control
room's own page**. It is served the way the evidence sheet is: from its own address under the task
(`/api/task/<id>/document/<name>`, `?version=n`) as its own document, under its own policy —
`sandbox` with no allowances, `default-src 'none'`, `style-src 'unsafe-inline'`, `img-src
data:` and `media-src data:` so a self-contained page still looks right and a video it holds itself
plays with the browser's controls, `script-src 'none'`, `connect-src 'none'`,
`form-action 'none'`, `frame-ancestors 'self'` — with `X-Content-Type-Options: nosniff` and
`Cache-Control: no-store`, and never with a cookie or any header that would let it act as the
page. **Markdown and plain text are served as text** (`text/plain`), never rendered as HTML by the
server; the page reads them as text and shows them preformatted. An HTML document is shown in an
`iframe` with an empty `sandbox` attribute (so no script, no same origin, no form and no
navigation of the page that holds it). An unknown name or version is a 404; a name with path characters — a slash written as
one or as `%2F` — or a malformed `%` is a 400 and reaches no file system (a `..` segment written as
one is resolved away by the address before any route sees it, so it is a 404, decision 271);
and a document of another task cannot be read through this task's address, because the name is
looked up in this task's own events and the text is read from that event's blob.

What this does not stop: a page can still send its own frame to another address, with a
`<meta http-equiv="refresh">` or a link the reader follows. Neither the policy nor the `sandbox`
attribute forbids a frame navigating itself, so a document written by an agent can make one
request to an address of its choosing when someone opens it, and that address then fills the
frame. It cannot read the control room's page, run a script or reach the page's own address
with the reader's authority.

The block is built on the shared kit alone and is deliberately plain: the views are going to be
redesigned.

Chips above the timeline show or hide each kind of event. Runtime bookkeeping (steps, runners,
leases) is hidden at first. Each event has a link to itself and a **JSON** button that shows the
stored event as it is.

An event of a type this page does not know, or with a newer `schemaVersion`, is shown as a plain
row with its raw JSON. It is never dropped.

## The numbers

All numbers come from pure functions over events in `src/numbers/` (tested on their own), the
Numbers view's included: no view computes a number of its own. The ones the Numbers view shows are
in its section above; these are the ones the other views show.

| Number | Definition |
| --- | --- |
| Tasks by status | The status in the task's latest `step.committed` (or `queued` after `task.created` and `task.retried`, `cancelled` after `task.cancelled`). |
| Time in current state | Now minus the time of the event that set the current status. An event that repeats the same status does not reset it. |
| Finished (task list) | The time of the task's terminal event: the event that set `completed`, `failed` or `cancelled`. A task that has not finished has none, and sorting by it puts those last. |
| Duration (task page) | Wall time from `task.created` to the terminal event — to now while the task has not finished — waiting at a gate included. |
| Stage visits (task page) | One row per `stage.started`, closed by the `stage.ended` of the same stage: the worker, the adapter and model of its own turns (`turn.completed` with `kind: "stage"`), the reviewer a `review.assigned` names, each check of the visit with the result of its **last** run and whether an earlier run failed, and the cost of those turns. |
| Rework | How often the task was sent back: the `visit.counted` events that name a stage the task had been in before and had first entered earlier than the stage it left, or the stage it had just left. The stage it left is the one of the latest `visit.counted` or `stage.ended`, so leaving a stage that holds stages is judged from that stage. `edge.chosen` is not read: a delivery that meets a conflict sends the work back without one, and it counts. A retry, a rejected output, a failed check and another run of a waiting command write no `visit.counted` and are not counted by themselves. The task's page names beside it each stage with more than one visit, with its visits. |
| Needs you | Open gates plus failed tasks, over every factory. The navigation's badge is the open gates alone, and both say which they are. |
| A task running with no runtime process | A task whose status is `running` while no live process holds a slot in `runtime.db`: shown as `running · no runtime process`. |
| Cost | The sum of `usage.costUsd` over the task's agent turns (`turn.completed`), judge turns included. A turn that reported no cost is **not reported**, never zero; a sum says how many turns did not report. A task with no turn shows "—". |
| Cost today / 7 days (per factory) | The same sum over the turns whose event time falls since local midnight (today), or since local midnight six days ago (7 days), up to now. |
| Turn in flight | The task's latest `turn.started`, unless a `turn.completed` for the same session key came after it. An older unanswered announcement is a turn that died, not one still running: a task's turns are asked one at a time. It counts for nothing (not a turn, not a cost): it only says what is running now, and only on a task whose status is `running`. |
| Run slots | Slots held in `runtime.db` by live processes, out of `limits.parallelRuns` of the machine config. |
| Tasks at a stage (map) | Tasks whose status is `queued`, `running`, `waiting_gate` or `waiting_retry` (a command stage waiting to be run again, [`execution.md`](execution.md#running-a-command-again-later)) and whose latest `stage.started` names that stage. A task that has started no stage is at none. |
| Entries into a stage (map) | `stage.started` events for that stage, over every task of the factory. The ten most recent are kept with their task and visit number. |
| Scorer pass rate (measure) | `score.recorded` events of that scorer with `passed` true, over all of them. A scorer with no verdict in the log has no pass rate: "not reported", never 0%. |
| Scorer state (measure) | Validated only when the agreement record's `n` and `agreement` meet the thresholds it stores (the same test `meetsThresholds` makes, not the record's own `validated` flag) and its `rubricDigest` is the one the scorer's latest `score.recorded` names. A record or a latest score that names no rubric validates nothing; a scorer with no score at all is judged on its record alone. Anything else is unvalidated, with the reason. |
| Judge verdicts and cost (measure) | Verdicts are the judge labels of the run's trials; the cost is summed over the judge turns whose adapter reported one, which need not be the same trials. A verdict whose turn reported no cost is still a verdict, and a judge turn that gave no label still counts what it spent. |
| Cost against pass rate (measure) | One point per configuration of the shown run: the cost summed over the trials that reported one, against `pass / (pass + fail)`. A configuration that reported no cost, or that no code check decided, is listed under the chart instead of drawn at zero. |

## Security model

The control room is a window for the person at this computer. It reads, and it acts through one
folder of routes ([Acting from the page](#acting-from-the-page)) unless it was started with
`--read-only`; the classic page (`--classic`) has no such routes. Everything here holds for both
pages where it does not name one. What it does:

- **Listens on loopback only**: `127.0.0.1`, and `[::1]` when the machine has it. `ofs ui`
  listens on no other address: `--host <address>` refuses every one that is not this machine's own.
  The one way to another address is `ofs start --serve --host`, which does not start without
  access control ([One command, and a hosted one](#one-command-and-a-hosted-one)).
- **Refuses any other Host** with 403: only `127.0.0.1:<port>`, `localhost:<port>` and
  `[::1]:<port>` are served. This blocks DNS-rebinding pages from reading it.
- **Answers only GET**, but for the acting routes (`/api/act/`). Any
  other method gets 405 with `Allow: GET`. No other route changes state, and the server has no
  other code path that can: outside its acting folder its import graph reaches no human-only
  module (`runtime/human.ts`), and nowhere anything that runs a task (a test checks this).
- **Opens every store read-only** (SQLite's read-only flag): no folder, no migration, no write.
  The one exception is an act: the store it changes is opened for writing for the length of that
  act, and closed again. A
  store with a newer schema is named on the overview, not migrated. When no other process has a
  database open, SQLite itself creates its `-shm` and `-wal` files beside it on the first read; the
  database file and every other file stay byte-for-byte the same (a test checks this).
- **Reads a factory's own measurement records** for the Measure view — the agreement record of each
  scorer and the `report.json` of each benchmark run, under that factory's folder in `$OFS_HOME`.
  They are opened for reading, parsed defensively and shown as text; a file it cannot read is
  reported with its run, never guessed at. Nothing outside the factory's folder is opened: a scorer
  slug or run id that could leave it is refused. The same reports give what earlier trials of a suite
  took (`GET /api/bench-estimate`), for the form that plans a run
  ([`ui/benchmarks.md`](ui/benchmarks.md#planning-a-run)).
- **Reads a factory's files only to draw its map and to check it**, with the loader and resolver a run uses, and
  **offline**: a git component source is read from its cache or reported, never fetched, and
  nothing is written. No absolute path of this machine is ever in a response.
- **Sends a factory's own files as text, by the names of a listing**
  ([the file route](ui/definition.md#the-file-route)). The listing is what the loader reads to
  build the factory and the prompt files its blueprint names. A request names a file by its name
  in that listing and never composes a path: any other name, `..`, an absolute path and a symlink
  are the same 404. A file over 256 KiB or one that is not UTF-8 text is refused, and the page
  draws the text as text.
- **Reads the improve loop through its own read functions** (`improveReport`, `listProposals` in
  `src/improve/read.ts`): the event log, the factory's `x-ofs.improve` (parsed, not resolved) and
  the proposal records under `$OFS_HOME`. It reaches no module that starts a proposal session or
  writes a record (the import test checks this). The git commands it runs are read-only: the
  `git merge-base` that says whether a proposal's commit is in the repository's current branch,
  and, for the page of one proposal (`GET /api/improve/proposal/<id>/detail`), the `git diff` of
  its base and its commit, run plain (no external diff program, no text conversion, no colour)
  and cut at 2,000 lines. The older answer about a proposal still runs none and shows the command. A proposal record holds paths of this
  machine (the repository, the worktree, the patch file, the commands of its benchmark); the
  answers hold none of them: the repository and the patch file go by their names, the commands
  name the proposal alone (`ofs improve diff`, `ofs improve compare`), and the folder of the
  record is named from the runtime's home. The answer about one task
  (`GET /api/task/<id>`) of `ofs ui --classic` is the one that names folders of this machine, the task's
  workspace (`workspace`) and the worktree of each of its repositories (`repositories[].path`).
  `ofs ui` names them from the runtime's home: `workspace` is `folder`
  (`factories/<factory>/workspaces/<task>`) and `present`, whether it exists, and a repository has
  `folder` in place of `path`. `test/ui/no-paths.test.ts` holds both servers to that over a
  fixture home. Text a task's log holds, such as its request or the reason it failed, is sent as
  it was written.
- **Asks the forge one thing without a press of a button**, signed in as this machine's `gh` is
  ([The one read of the forge](#the-one-read-of-the-forge)).
- **No CORS header**, and these on every response: `Content-Security-Policy: default-src 'self';
  script-src 'self'; style-src 'self'; ... frame-src 'self'; frame-ancestors 'none'` (no inline
  script or style; the only thing it may frame is a document of its own), `X-Content-Type-Options:
  nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin`,
  `Cache-Control: no-store`.
- **Treats all log text as untrusted.** The page writes it as text (React's text nodes); nothing
  writes markup from a string (`ui/quality/source-rules.ts` checks the source for every HTML sink). A URL in a log is
  plain text: nothing is clickable or loaded. Blobs are served by SHA-256 only (64 lowercase hex
  characters, inside the factory's blob folder) as `text/plain`, in pages.
- **Keeps the evidence sheet apart.** The sheet is HTML the runtime generates (`src/proof/sheet.ts`,
  docs/proof.md), never built from log text by the page. It is served from `/api/task/<id>/sheet`
  as its own document, under its own policy — `default-src 'none'; style-src 'unsafe-inline';
  img-src data:; media-src data:; script-src 'none'; frame-ancestors 'self'` — and the page frames
  it with an empty `sandbox` attribute, so it gets an opaque origin, runs no script, submits no
  form and reaches nothing of the page. The route answers only for a task with an approved proof
  plan; anything else is a 404.
- **Keeps a task's documents apart in the same way.** A document is a page written by a person or
  by an agent ([execution.md](execution.md#documents-of-a-task)), never built from log text by the
  page. It is served from `/api/task/<id>/document/<name>` (`?version=n`) as its own document
  under its own policy — `sandbox` with no allowances, `default-src 'none'; style-src
  'unsafe-inline'; img-src data:; media-src data:; script-src 'none'; connect-src 'none'; object-src 'none';
  base-uri 'none'; form-action 'none'; frame-ancestors 'self'` — and the page frames it with an
  empty `sandbox` attribute. Markdown and plain text are served as `text/plain` and are never
  rendered as HTML by the server. The name never reaches the file system: it is looked up in this
  task's own `document.attached` events and the text is read from that event's blob, so a name
  with path characters — a slash written as one or as `%2F` — or a malformed `%` is a 400, an
  unknown name or version a 404, and a document of another task is not reachable through this
  task's address. A `..` segment written as one is resolved away by the address itself before any
  route sees it, so it names no document and is a 404 (decision 271); either way nothing of
  the name reaches a file system.
- **Serves only the page's own files** by name: `index.html` at `/`, and files whose path is
  lower-case letters, digits and dashes with one `.js`, `.css` or `.svg` extension, and `.woff2` for the fonts the classic page does not have (the page's
  build names its files to fit, and fails if it did not). Anything else is a 404, and a path that
  leaves the page's folder is refused.
- **Reads one more file, named on the command line only**: the theme of `--theme`, served at the
  fixed path `/theme.css` as `text/css` with `nosniff` and `no-store`, under the same policy as the
  page. No request can name a file: a query or a path under `/theme.css` reads nothing else. A
  file over 256 KiB or that is not a regular file is refused, and the reason given names no path.
- **A read writes nothing to disk.** What an act writes is what its command writes
  ([Acting from the page](#acting-from-the-page)). With `--read-only`, and on the classic page,
  the server writes nothing.

What it does **not** protect against:

- **Another user or process on this computer.** Any local process can connect to a loopback port;
  there is no login. On a shared machine, anyone with a shell can read what the page shows (they
  can usually read `$OFS_HOME` directly too, unless its permissions say otherwise), and, while the
  page may act, can act as whoever started it: the token of the acting routes is given to any
  local process that asks. Start it with `--read-only` there.
- **Malware on this computer**, or a **malicious browser extension**: these can read any page you
  open, this one included.
- **Secrets in the log.** The page shows what the log holds. If an agent printed a secret, it is
  on the page.

### The one read of the forge

`GET /api/task/<id>/pull-requests` answers how the task's pull requests stand on their forge: title,
description, state, the commit, and each check of it (check runs and outside statuses) with its
state, its times, its address and whether the target's rules require it. It is the one read a page
makes of something outside this machine without being asked to.

- **When.** Only while the page of a task that has a pull request is open and its tab is seen: about
  every 10 seconds while a check is under way or still to come, once a minute while the pull request
  is open and every check has ended, and not again once it is merged or closed and its checks have
  ended. The server decides the wait (`againMs`); nothing is read for a page nobody looks at. An
  answer serves every tab for 9 seconds, and "too many requests" for a minute. It is kept in the
  server's memory and written nowhere.
- **As whom.** One `gh api graphql` query for a pull request, as whoever `gh` is signed in as on the
  machine of the server, never as an identity a factory delivers with: the server mints no token and
  reads no key. `gh` starts without a shell, in the environment the runtime gives its commands (a
  `GH_TOKEN` reaches it only where `commands.env.pass` names it), and is ended after 15 seconds. The
  query changes nothing. In a hosted control room everyone who may open it sees what that sign-in
  may read of the task's pull requests.
- **Of what.** The request names a task. The address of the pull request comes from the task's own
  log and must be `https://<host>/<owner>/<name>/pull/<number>`, so a page cannot have another
  repository read. A page of another site is refused.
- **What is passed on.** Text, drawn as text, with the folders and credentials this machine knows of
  taken out; the description is Markdown without HTML; only `https:` addresses are links. Of a read
  that failed the answer gives one reason from a fixed list, never what `gh` printed.

A machine without `gh`, without a sign-in or without a network has the whole page; the card says
which of these it is, and keeps what it read last, marked with its age.

### Acting from the page

The control room (`ofs ui`, `ofs start --serve`) answers a gate, starts a task, gives a person's commands for one task
(cancel, retry, resolve and accept), dismisses a proposal of the improve loop, labels a sample of a
scorer, publishes the draft of a scorer, registers a factory or a checkout, and starts and stops
the runner of the machine. Those are the
things it changes, and what follows holds them. `--read-only` turns all of them off, and
`ofs ui --classic` has none of them.

**Who the page acts as** is whoever started its server, with exactly the rights the command line
would give that process, and nothing the reader of the page types changes it:

| The server was started | The page acts as | An answer is recorded |
| --- | --- | --- |
| by a person: no marker of an agent's session in its environment, the check `ofs answer` makes | that person, under the name their events carry (`OFS_ACTOR`, else the name `ofs` works out) | as `ofs answer` records one, with `channel: "control-room"`, `interactive: false` and the actor `{ kind: "person", via: "control-room" }` |
| inside a coding agent's session, with `OFS_ACTOR` naming a delegate | that delegate, and only at the gates where `delegates` in `$OFS_HOME/config.yaml` lets it answer: the check of `ofs answer --as`, made by the same function | as `ofs answer --as` records one, with the rule that allowed it, `channel: "control-room"` and the actor `{ kind: "delegate", via: "control-room" }` |
| inside a coding agent's session with no `OFS_ACTOR`, or as a worker of a task | nobody | never: the route answers 403 with the sentence a person-only command gives, and the command a person would run |
| with `--read-only` | nobody | never: every acting route answers 403, and the server's process does not load the acting code at all |
| on a network, behind an access token | nobody, for now | never: a token names no person. Acting from a hosted control room waits for sign-in |

Inside an agent's session `OFS_ACTOR` therefore names the delegate, where in a person's terminal
it names the person. A name that the config does not declare as a delegate may answer nothing, so
an agent that sets the person's name gains nothing by it.

**Starting a task is not a person's command alone**, on the page as on the command line: `ofs run`
lets an agent start one, and records it as an agent. So a control room that was started inside a
coding agent's session, or as a worker of a task, may start a task though it answers no gate, and
the task's `task.created` carries `{ kind: "agent", name: "agent", via: "control-room" }`; one a
person started records that person. `--read-only` and an access token refuse it as they refuse an
answer.

**Setting a machine up is a person's alone.** `POST /api/act/register` registers a factory from a
folder and `POST /api/act/checkout` maps a repository to its clone, as `ofs register` and `ofs
checkout` do; both write `$OFS_HOME/config.yaml` and nothing else. A delegate, an agent's session
and a worker get 403 with the command, which is stricter than the command line
([First run](first-run.md)). A folder is typed, and no answer names one but in the typed words.

**The session.** `GET /api/session` says which of these the page is (`acts`: `person` or
`delegate` with the name, or `none` with the reason), whether it may start a task (`start`: `may`,
and the reason when not) and, for a server that may do either, a `token`.
The token is 32 random bytes made when the server starts; it is kept in memory and is never
logged or written, and a server that is started again has another. `GET
/api/session/gate/<gate id>` says whether this session may answer one gate and with which of its
answers, or why not, in the words the command line uses. Where one of those answers may change the
task's criteria it also gives `criteria`: the list such an answer changes (criteria the factory
proposed that wait at this gate, else those in force) and the answers that may carry a change. That
is asked of the rule the answer itself is held to (`criteriaRefusalAt` in
`src/exec/rework-criteria.ts`), so the form and the route cannot disagree. `GET
/api/session/task/<task id>` says what this session may do with one task: `person`, whether it may
give the commands the page gives for a person alone (cancel, retry, resolve, say), and `accept`, whether it may
accept a change of the factory's files for the task, each with the reason when not. A delegate may
accept where `delegates.<name>.accept` in the machine config names the task's factory (the check of
`ofs accept --as`, made by the same function, `acceptEntryOf`), and gives no other command here: `delegates.<name>.commands` is for the CLI only. Whether
the task is in a state that takes the command is not said here: the runtime says it when the
command is given. All three only read.

**The acting route** is `POST /api/act/answer`. Its body is JSON, read by a schema the page
shares (`src/app/act.ts`): `gate`, and any of `choice`, `text`, and the changes of the criteria
that `ofs answer` takes (`criteria` for a whole list, or `addCriteria`, `removeCriteria`,
`changeCriteria`). It is answered only when all of these hold, and each has its own refusal:

| The request | Else |
| --- | --- |
| is a `POST` | 405, `Allow: POST` |
| has an `Origin` that is the server's own (`http://` and the `Host` it was asked by) | 403 |
| carries the session's token in the header `x-ofs-act-token` (compared in constant time) | 403 |
| has `Content-Type: application/json` | 415 |
| has a body of at most 256 KiB (a start: 20 MiB) | 413 |
| has a body the schema reads | 400 |
| comes from a session that acts as somebody, who may give this answer at this gate | 403, with the reason and the command |
| names a gate that is open, of a task that still runs, with an answer the gate takes | 404, 409 or 422, with the runtime's sentence |

A refusal is `{ "error": …, "command": … }`: the reason, and where there is one the `ofs answer`
command that gives the same answer from a terminal. No answer carries a CORS header, no cookie is
set, `form-action 'none'` stays in the policy, and no answer names a path of this machine.

**Starting a task** is `POST /api/act/start`, behind the same checks. Its body is `factory` (the
id), `request`, and any of `ticket`, `name`, `criteria` and `documents`. The criteria are text, in the format of
a criteria file ([`cli.md`](cli.md)), and never the path of one: the server opens no file a page
names. `documents` is a list of `name` and `content`, the whole text of each file a person chose,
under the rules of `--attach` ([`execution.md`](execution.md)); for them the body of this act alone
may have 20 MiB. The task is created through the function `ofs run --detach` calls, always detached: the
server queues it and runs no step of it, and the body has no field that could ask it to. The answer
is the task's id, its factory's id and `runnerAlive`. What the runtime refuses (a key that is not
one, a factory that requires criteria and got none, a factory that cannot run) is answered 422 in
its sentence, an unknown factory 404, each with the `ofs run --detach` command for the same task.
`--stage`, `--risk`, `--effort` and `--onto` are not taken: a task that
needs one is started from a terminal.

**A person's commands for a task** are `POST /api/act/task/cancel`, `.../retry`, `.../resolve`,
`.../confirm`, `.../refuse`, `.../accept` and `.../say`, behind the same checks. The address names the command, and a body that names one is
refused. The body is `task` (its id or its ticket key) and what the command takes: `reason` for a
cancel, `note` for a retry, `note` (required) and `commit` (4 to 40 hexadecimal digits) for a
resolve, `commit` (the whole id of the one the person was shown) for a confirm and a refuse, which
answer [a near match](cli.md#a-near-match), `text` (the exact words) and `to` (a worker; without it the one `ofs say` would choose) for
a message. Each goes through the function its command calls (`cancelTask`, `retryTask`,
`resolveTask`, `answerNearMatch`, `acceptFactoryChange`, `sendMessage`, and `acceptFactoryChangeAsDelegate` for a delegate), so the
log holds what `ofs cancel`, `ofs retry`, `ofs resolve`, `ofs accept` and `ofs say` write, with `channel:
"control-room"` and the actor's `via: "control-room"`. The answer is the task's id, its factory's
id, its status and `runnerAlive`. A session that is nobody, and a delegate that gives a person's
command or has no `accept` entry for the factory, is answered 403; a task or a worker that is not there 404; a
task that is not in a state for the command (one that ended, one that did not fail, one with no
change to accept, one with no near match that waits or with another commit than the one named) and a message without words 409, in the runtime's sentence; factory files that do not validate 422. Every
refusal carries the command for a terminal, and none names a folder of this machine.

The server continues no task after a retry or an accept: a runner does, and without one the task
waits for `ofs start`, which the page says. **One thing does run in the server's process.** A
cancel of a task that no live runner holds runs the factory's `x-ofs.finally` steps before the
route answers, exactly as `ofs cancel` does ([`cli.md`](cli.md)): they are commands the factory's
files declare, run with the environment the machine config lets commands have, and the request
takes as long as they do. A task a runner is working on is stopped by that runner, which runs the
steps itself. The page asks once before it cancels, and before it marks a task resolved.

**A factory file drafted on the page** has two acts, behind the same checks
([`ui-transition.md`](design/ui-transition.md), section 11.10). Both take `factory` and `scorer`,
the fields of a new scorer; neither takes a path or the text of a file. The server builds
`scorers/<slug>/scorer.md` from the fields with the function the page previews with
(`scorerFile`, `src/app/act-draft.ts`). `POST /api/act/draft/check` validates a copy of the
factory's folder, made under `$OFS_HOME`, with the file added, removes the copy, and answers with the diagnostics, each
marked as the draft's or as one the factory had before, and whether a file is already at the path.
A person or a delegate may ask it. `POST /api/act/draft/publish` is a person's alone and goes
through `publishDraft` (`src/runtime/draft.ts`): a new branch `ofs/draft-scorer-<slug>` from the
repository's target branch, in a worktree of the runtime's own under `$OFS_HOME`; the factory
validated there with the file; one commit of the one file, without the repository's hooks; the
branch pushed with the function a delivery pushes with, never forced; and a pull request opened
with `gh`. It refuses a file that exists, a branch that exists and a factory that does not
validate. Without a remote the branch is left and the answer says so; a push or a `gh` that fails
is said in the answer beside what was done. It never merges, and the person's working copy, its
branch and its index are not touched. The answer names the branch, the commit, the target branch
and the pull request, and no folder of the machine. **The owner decides** whether this stays: it
is the one act that runs `git push` and `gh` in the server's process and writes refs into the
factory's repository (`docs/decisions/acting-elsewhere.md`, 12 and 17).

**A label for a scorer's sample** is `POST /api/act/label`, behind the same checks: `factory`,
`scorer` (its slug), `key` (the sample, `<task>/<target>`) and `label` (one the scorer defines).
Only a person labels: a delegate and a session that is nobody are answered 403, since the labels
are what says whether a judge agrees with a person. It goes through `labelSample`
(`src/runtime/label.ts`), which writes the label with the person's name, `channel:
"control-room"` and the time into the scorer's `labels.json`, and, once the scorer's `minSamples`
are labelled, writes the agreement record through the function `ofs score agreement` calls
([`measure.md`](measure.md#labelling-one-sample-at-a-time)). The answer is the first place the
judge's verdict of that sample is said: its label, score and reason, whether the two agree, how
many are labelled and the record if one was written. The read beside it,
`GET /api/label-walk?factory=<id>&scorer=<slug>[&key=<sample>]`, gives the scorer's labels, how far
the walk is, the samples that wait and one of them with what the judge was shown, and never the
verdict of a sample the person has not labelled. A sample that is not there is 404, a label the
scorer does not define 422; the command of a refusal is `ofs score agreement`, which takes the
same labels from a file.

**Dismissing a proposal** is `POST /api/act/improve/dismiss`, behind the same checks of the
request (method, `Origin`, token, JSON, size, schema: `src/app/act-improve.ts`). Its body is
`factory` (the registered factory's id; a name or a path is not read), `proposal` and, when the
person gave one, `reason`. Only a session that acts as a **person** may: `ofs improve dismiss`
has no delegate, so a delegate gets 403 here whatever the config lets it answer at gates, and so
does a session that acts as nobody. The server calls the function the command calls
(`dismissImprovement`), which makes the person-only check again, and the record says who:
`dismissed.by` is the person's name, where the command line writes `human`. A proposal that is
not open is a 409, one that is not there a 404, each with the command
(`ofs improve dismiss <id> [--reason …] --factory <id>`), which names no folder. Nothing else of
a proposal is acted on: the runtime merges none, so approving stays the reader's own merge.

**A person's commands for the runner** are `POST /api/act/runner/start`, `.../drain` and
`.../stop`, behind the same checks, with an empty body (`{}`). They are a person's only: a delegate
and a session that is nobody are answered 403 with the command for a terminal (`ofs start`,
`ofs stop`, `ofs stop --now`), and the page shows that command in the button's place.

- **start** launches `ofs start` as a process of its own, as a terminal would: detached, in a
  session of its own, with no pipe to the server, in `$OFS_HOME`, with the server's environment. What
  it prints is appended to `$OFS_HOME/runner.log`. The server does not become the runner and runs no
  task; the runner goes on when the request ends, when the page is closed and when the server
  stops, and `ofs stop` in a terminal stops it. The route answers once `runtime.db` says who holds
  the home: `started` with the new process's id, or `running` with the id of the runner that already
  did (also when a terminal's `ofs start`, or a second click, took the lock first: the process that
  lost it exits, as a second `ofs start` does). One start runs at a time; a second request joins it.
  It is refused 409 while the runner is stopping, 422 in the config's own words where
  `config.yaml` is invalid, and 500 where the process exited before it held the home or did not
  hold it within 20 seconds.
- **drain** is `ofs stop`: the request is written where the runner looks (`runtime.db`), and the
  runner starts no new step, lets its running steps end, and exits. **stop** is `ofs stop --now`:
  it quits at once, and the next runner runs the cut steps again. Either works on whatever runner
  holds the home, wherever it was started. The route answers at once, `asked` with the runner's
  process and how many steps it ran then, or `none` where there was no runner to ask; it never
  waits for the runner to exit, which can take as long as an agent's turn. A runner whose heartbeat
  stopped, or one of a version that does not look for the request, is refused 409 in the words
  `ofs stop` uses.

The page reads `GET /api/runner` meanwhile (types in `src/ui/server/api/runner-types.ts`):
`alive`, `pid` and `startedAt` of the process that holds the home, `stopping` (`after-steps` or
`now`) once it was asked, `running` (the slots that process holds), `limit`, and `serves`: true when
that runner is the one that serves this control room (`ofs start --serve`: the runner's own record,
`control-room.json`, names this server's process). It reads `runtime.db` read-only and names no
folder. **Stopping the runner that serves the page stops the page**: the server ends when that
runner has exited. The page says so in the question it asks before it stops such a runner, and
again in a note that stays when the server is gone; start both again with `ofs start --serve`. A
start is refused while such a runner is stopping.

**Parallel tasks is not changed from the page.** `limits.parallelRuns` is a line of
`$OFS_HOME/config.yaml`, a person's file; there is no `ofs config`, and the one function that
writes that file (`updateConfig`) writes it anew without its comments. **Change** still shows how
to open the file.

**What the server does with an answer.** It opens the factory's store for writing, writes the
answer through the function `ofs answer` calls, and closes the store again; between answers it
holds every store read-only, as before. It does not run the task: a runner that is alive sees the
answer and goes on, and the route says whether one is (`runnerAlive`). The code that can do this is
one folder, `src/app/server/act/`, the only place of the server that may import the runtime's
human-only modules, and it takes from the runtime only the names its acts call (what answers a
gate, starts a task, gives a person's commands for a task and dismisses a proposal), which
`test/ui/imports.test.ts` lists one by one. Starting the runner adds one thing to what that
folder may do: it starts a process, `ofs start` of the same build and nothing else, with no word
of the request in its arguments or its environment.

**What this does not protect against.** The checks stop another site's page, a form, and a
well-behaved agent. They are no boundary against a process that runs as the same user: it can
read the token from `GET /api/session` and send the request itself, as it could run `ofs answer`
with the markers of its session removed. A control room a person started acts as that person for
any local process that asks, one of another user of the computer included. Start it with `--read-only` where that is not wanted.

## One command, and a hosted one

```sh
ofs start --serve                      # the runner and the control room, one command, on 127.0.0.1
ofs start --serve --host 10.0.0.5      # refused unless OFS_ACCESS_TOKEN_SHA256 is set
```

`ofs start --serve` runs the runner and the server of `ofs ui` with one command, one lock
and one stop ([`cli.md`](cli.md#ofs-start---drain---serve---port-n---host-address)). It is the
proof of two rows of [the direction](design/direction.md#decisions): the runner and the server
together, and a hosted mode that refuses to start open (decisions D-hosted-proof-1 to
D-hosted-proof-4). Sign-in and roles are not built.

**Two processes, one of them in charge.** The server runs in a process of its own
(`ofs control-room`), which the runner starts and supervises (`src/cli/actions/supervise.ts`):

- **Nothing in the server can end the runner or a task.** The runner loads none of the server's
  code. When the server's process ends, for any reason, the runner writes a line, goes on with its
  tasks and starts the server again on the same port: after 1 second, then 2, 4, 8, 16, and every
  30 seconds from then on. It never gives up while it lives. A page that was open loses its event
  stream and reconnects.
- **The runner says what happened.** Each stop is a line of its output with the reason (the
  server's own error, or how its process ended), and `ofs doctor` has a line `control room`: where
  it is served, how often it was started again, and when and why it last stopped; a warning while
  it is down. The runner keeps this in `$OFS_HOME/control-room.json` while it runs. It is working
  data, not a record: no event is written for a restart.
- **The server ends with the runner.** One signal, or `ofs stop`, ends both: the runner after its
  running steps, the server after the runner, so the page shows the steps ending. The runner stops
  the server by closing its input, and the server also ends by itself when the runner is gone,
  however it went: no server is left holding the port.
- **The server runs no task, twice over.** Its import graph reaches nothing that runs one
  (`test/ui/imports.test.ts`), and its process holds no runner either: the rule is a process
  boundary as well as a rule about imports. It answers a gate through its acting folder alone, and
  the runner beside it takes the task on. With `--read-only` it answers none, and opens
  `$OFS_HOME` read-only throughout.

What the second process costs in memory is in
[Results of the proof](design/proof-results.md#one-command-two-processes). The owner chose it:
the first build put both in one process, where an error in the server ended the runner, and that
trade of reliability for memory was refused.

**A server other machines reach** is one started with `--host <address>` where the address is not
this machine's own. Three things then hold, each in the server itself and not only in the command:

- **It does not start open.** Without `OFS_ACCESS_TOKEN_SHA256` the command is refused before a
  store, a port or the runner's lock is opened (exit 2).
- **Every request passes one check before any route**, the page's own files and the event stream
  included (`src/app/server/access.ts`): it must carry `Authorization: Bearer <token>`, and the
  SHA-256 of what it carries is compared with the configured one in constant time. Anything else
  is a 401 with the same headers as every answer and no word of a factory. The token is read from
  that header alone, never from an address or a cookie. When the variable is set, the check holds
  on loopback too.
- **It answers only to its name.** It listens on the one address given and not on loopback, and a
  request whose `Host` is not that address or name with the port is a 403. `0.0.0.0` and `::` are
  refused, because the server could not tell its name.

The runtime is given the digest when it starts, never the token: nothing in its environment, its
files or its output is a credential, and an agent that reads them learns nothing it can send. It
does read the token from each request's header, to hash it, and keeps neither. That is where the
rule "the runtime never reads a credential value" ([`CONTRIBUTING.md`](../CONTRIBUTING.md)) is
bent, and it is the owner's to accept (decision D-hosted-proof-4). So
the token must be one that cannot be guessed from its digest: make it with
`openssl rand -hex 32`, and never choose it by hand.

**What this does not give yet.** The page itself cannot be opened in a browser against a server
that asks for the token: a browser sends no `Authorization` header for a page or an event stream.
Until sign-in is built, a hosted server is read with a client that sends the header (`curl`, an
agent), or through a proxy of your own that adds it. The connection is plain HTTP: on a network the
token and everything read travel in the clear unless something in front of the server speaks TLS.
One token is one identity: it names no person and has no role.

### The rules, and what holds each

The server that `ofs start --serve` supervises is the one function `ofs ui` starts
(`startAppServer`), so a rule held for one is held for both. Every file of `test/ui/` runs
against that server (the `next-server` project of `vitest.config.ts`);
`test/runtime/serve.test.ts` asks the server of a running `ofs start --serve` once more, with a
task in flight.

| Rule | Written in | Held by |
| --- | --- | --- |
| Listens on loopback only, unless told one address and given access control | [Security model](#security-model); [`ui-transition.md`](design/ui-transition.md), section 10 | `test/ui/server.test.ts` ("binding"); `test/runtime/serve-host.test.ts` ("stays on loopback…", "starts on another address…") |
| Answers only to its own `Host` | the same | `test/ui/server.test.ts` ("refuses with 403 any Host…"); `serve.test.ts` ("keeps every rule…"); `test/app/access.test.ts` ("answers only to the name…") |
| One policy on every response, errors included; no CORS header; no cookie | the same | `test/ui/server.test.ts` ("sends the security headers…"); `test/app/server.test.ts`; `serve.test.ts` ("keeps every rule…"); `access.test.ts` (the 401 and the 403) |
| Two narrower policies for framed content | the same | `test/ui/documents.test.ts`, `test/ui/inbox.test.ts` |
| Serves only its own built files, by name | the same | `test/ui/server.test.ts` ("serves the page and its files…"); `test/app/server.test.ts` |
| Every read opens its store read-only, and reads write nothing, the session and a gate's rights included | the same | `test/ui/readonly.test.ts`; `test/app/act.test.ts` ("is the person who started it… writing nothing") |
| Runs no step of a task (a cancel runs the factory's `x-ofs.finally` steps where no runner holds the task, as the command does), and changes anything only through `src/app/server/act/`, which takes from the runtime the functions of its acts and nothing else | [Acting from the page](#acting-from-the-page) | `test/app/act-task.test.ts` ("cancel runs the factory's finally steps…", "retry makes a failed task runnable again…"); `test/ui/imports.test.ts`, which also starts from `src/cli/actions/serve.ts` and `control-room.ts`, all that the server's process runs. Under `ofs start --serve` it is a process boundary too: the server's process holds no runner (`test/runtime/serve-supervised.test.ts`) |
| The page acts as whoever started the server, with the rights of the command line: a person, a declared delegate, or nobody | the same | `test/app/act.test.ts` ("who a control room acts as", "an answer from the page"); `test/app/act-refused.test.ts` ("refuses a delegate what its rule does not allow…"); `test/runtime/serve-act.test.ts` |
| An act is a `POST` of JSON under a size limit, from the server's own origin, with the session's token; each refusal has its own answer | the same | `test/app/act-refused.test.ts` ("has its own answer for each rule it breaks…") |
| `--read-only` turns every acting route off, and the server loads no acting code | the same | `test/app/act.test.ts` ("is nobody on a server started read-only…"); `test/app/act-load.test.ts`; `serve-act.test.ts` ("with --read-only…") |
| A hosted control room does not act | the same | `test/app/act.test.ts` ("is nobody for whoever holds an access token…") |
| No path of this machine in an answer, but for the one about a task | the same | `test/ui/no-paths.test.ts` |
| The forge is asked only about a pull request of the task's own log, with a query that changes nothing, and an answer carries no token, no folder and nothing `gh` printed | [The one read of the forge](#the-one-read-of-the-forge) | `test/ui/pull-requests.test.ts` ("is of the pull request of the log…", "is not made for a page of another site"); `test/ui/pull-checks.test.ts` ("passes on nothing of what gh printed…"); `test/ui/no-paths.test.ts` |
| A draft is validated on a copy and published as one commit of one file at a path the format defines, on a branch of the runtime's own, by a person alone; the working copy is not touched, nothing is merged or forced. It is the one act that runs `git` and `gh` in the server's process (**the owner decides**) | the same | `test/app/act-draft.test.ts`; `test/browser/next/scorers-new.test.ts` |
| GET only, outside `/api/act/` | [Security model](#security-model) | `test/ui/server.test.ts` ("answers only GET…"); `serve.test.ts` ("keeps every rule…") |
| Text of a log is never markup | the same | the page's own check (`app/quality/source-rules.ts`, `app/src/page-source.test.ts`) |
| Every library of the page runs under the policy | [`proof-results.md`](design/proof-results.md) | `test/browser/next/proof.test.ts` (`npm run test:browser`), on the same server function; by hand once on `ofs start --serve` |
| The runtime never stores or logs a credential value, and the server reads one only from a request, to hash it | [`CONTRIBUTING.md`](../CONTRIBUTING.md), bent as said above | `serve-host.test.ts` ("…keeps the token nowhere"); `access.test.ts` ("refuses a value that is not a digest, without repeating it") |
| A hosted server refuses to start open | [`direction.md`](design/direction.md#decisions), "Serving" | `serve-host.test.ts` ("refuses to start open, before anything is opened"; `ofs restart` the same); `access.test.ts` ("does not start open…"); `serve-supervised.test.ts` (the server's process, started by hand, refuses as the runner does) |
| Nothing in the server ends the runner or a task; the server ends with the runner | this section | `serve-supervised.test.ts` (killed in a request; failing at every start; a home that cannot be written; the runner's stop); `test/runtime/stop-process.test.ts` (a runner that is killed takes its server with it) |
| A plugin runs in its own process, with a short list of variables | [`plugins.md`](plugins.md) | `test/plugins/`. Neither process of `ofs start --serve` starts a plugin: only `ofs plugin` does today |

Rules a server on a network needs that are written nowhere yet. They are **proposed, not built**:

- **TLS.** Refuse a hosted start that is not behind TLS, or speak it; and send
  `Strict-Transport-Security` then.
- **A limit on open event streams** and on connections from one client. Each stream is held open,
  and nothing bounds their number.
- **Time limits on a request** chosen for a network. The server has Node's defaults: 60 s for the
  headers, 300 s for a request.
- **A limit on failed tokens** from one address. A token made as said above cannot be guessed, so
  this guards a weak one.
- **No machine path to a remote reader.** `GET /api/task/<id>` names the task's folders on the
  server's disk, which a person at that machine may see and a remote reader need not.
- **A public name** that differs from the address listened on (a proxy that keeps the `Host` it
  was asked for), as a list the person who starts the server gives.
- **Requests from another site, once there is sign-in.** The acting routes check `Origin` and a
  token in a header, which a page of another site cannot read or send. Sign-in brings a cookie,
  which a browser sends with requests from any page, and with it the `SameSite` rule that section
  10 of the plan names.
- **Acting from a hosted control room.** Refused today: it needs a person behind the request.

## The fixture home

A reproducible `$OFS_HOME` for tests, screenshots and demos, made with the fake agent (no model,
no network) and a fixed clock:

```sh
npm run build
dir=$(mktemp -d)/fixture                                     # a folder of this run's own
node dist/ui/fixture/make-fixture-home.js "$dir"             # or: npm run ui:fixture -- "$dir"
OFS_HOME="$dir/home" node dist/cli/main.js ui
node dist/ui/fixture/make-fixture-home.js "$dir-large" --large   # plus 500 tasks and a task with 5,000 events
```

The folder must not exist or be empty. It holds three factories. Two of them have run: a task in
each status (queued, running, at a gate, completed, failed, cancelled), three open gates (one of
them on a task whose proof plan was approved, so it has an evidence sheet) and nine answered ones,
a kickback, a failed check, a result the runtime sent back because it did not match the stage's
output schema, a denied permission, a retry, a cancel, a turn with no reported cost,
scores of a validated and an unvalidated scorer, a proof plan with evidence and a
reviewer assignment, an event of an unknown type, one with a newer `schemaVersion`, and a reply
holding `<script>alert(1)</script>` and `<img src="http://example.invalid/x">`, as well as a
refused command holding the same markup. Every task of the first factory also carries two
**documents** its `plan` stage attached (`x-ofs.documents`): `design.html`, an ordinary design
with headings, a list, a table and a link, and `mock.html`, a mock-up holding a script that would
rename the page, set a global on it and call another origin — and that must never run. It also holds one **benchmark run** of three
configurations over two tasks: one configuration passes both, one fails a task's check, and one is
a model the provider refuses — so that run has a cell that did not run (with the provider's message,
which holds the same markup) and a configuration whose cost nobody reported. The second factory,
`docs-site`, also carries the **improve loop**: refused edge answers, reached visit limits and
recorded errors that repeat
(appended to its log the way the two events above are, because the fake agent never fails), which
make one candidate, one roll-up of two patterns and one pattern under the thresholds; its folder
is a git repository; and three proposal records written the way the runtime writes them, with no
model asked — one open (a branch with one commit and its worktree under `$OFS_HOME`), one
dismissed (a patch file), one refused (every turn refused, nothing kept). The third,
`release-train`, is registered but never run: it is the blueprint the map view needs — a nested
build scope, three loops back to an earlier stage, a gate a command opens (`x-ofs.openIf`),
per-stage `maxVisits`, a permission rule of its own (`x-ofs.permissions`), and a worker that
`extends` a shared component from the local registry in `components/` beside the factories. Human
actions go through `runtime/human.ts`, nearly all as a non-interactive operator, so the log carries
what such an operator leaves; one gate answer (the completed task's `ship`) is recorded as a
person's at a terminal, so a reader can tell the two apart. `fixture.json` maps each
role to its task and gate ids. Counts, costs and texts are the same on every run; ids and commit
SHAs differ. The fixture's clock ends on 2026-03-08; ages on the page are measured against the real
clock unless a test passes the fixture's.

The first factory also has **plugins**, five synthetic ones written to the raw protocol and run
through the host's own delivery (`src/ui/fixture/plugins.ts`), one for each state a page must draw:
`example.checks` works and adds to every place (a view of each task with a summary, a view of the
factory, a page of its own, observations, one of them holding the same markup), and one event was
skipped for it; `example.quiet` is enabled for `docs-site` alone and answers nothing;
`example.broken` supplied a view the control room refuses; the deliveries of `example.slow` failed
until it was paused, so one of its views is stale and its page was never supplied; and
`example.gone` was uninstalled with its records kept. `fixture.json` names them under `plugins`.

### What a plugin adds to a page's load

Measured on the fixture home on 2026-12-23, against the same home with its plugins taken away
(`ofs ui` on the loopback, Chrome, the median of seven loads of each page; the machine was
busy, with a load of 36, so the times say only that the difference is within their noise):

| | Without a plugin | With the fixture's plugins |
| --- | --- | --- |
| `GET /api/contributions?factory=…`, the list | 208 bytes, 2 to 4 ms | 4,516 bytes, 3 to 9 ms |
| …`&task=<id>` / `&summaries=tasks` / `&bodies=factory` / `&bodies=page` | not asked | 1,464 / 2,411 / 1,803 / 3,029 bytes, 3 to 9 ms each |
| Dashboard (three factories) | 3 requests more than before, 624 bytes; no code | the same 3 requests, 8.4 KB (4,516 bytes for the factory with plugins; the others list the machine's plugins); no code |
| Tasks | 1 request more, 208 bytes; no code | 2 requests, 6.9 KB; no code |
| A task's page | 1 request more, 208 bytes; no code | 2 requests, 6.0 KB, and the renderer: 522 KB of JavaScript in 7 files |
| Factory settings, Integrations | 1 request more, 208 bytes; no code | 2 requests, 6.3 KB, and the renderer |
| Time until the network is idle | 772 to 830 ms | 807 to 1,059 ms |

Sizes are of what is sent: this server compresses nothing. Each request is made a second time when
the live stream opens, as every read of a page is. The renderer is what `/workbench?section=views`
loads too: the schema, the table, the chart and the timeline; it is loaded once, by the first place
that has a view's body to draw, and a view's one line and a task's chip need none of it.

## Browser tests

```sh
npm run test:browser
```

Builds, then drives both pages (`dist/app/page` and the classic `dist/ui/app`) in a real browser with Playwright (a pinned dev dependency), from
vitest (`vitest.browser.config.ts`). Not part of `npm test`. The browser is chosen by
`OFS_UI_BROWSER`: `chrome` (default: the installed Google Chrome; nothing is downloaded),
`msedge`, or `chromium` (Playwright's own build: run `npx playwright install chromium` first; CI
does this and sets `OFS_UI_BROWSER=chromium`).

The fixture home of a run is made in a folder of that run's own (`mkdtemp` under `/tmp` when the
machine has a writable one, else the system temporary folder) and removed again when the run ends:
two runs at the same time never share one, and no fixed path is in the tests or in this document
(decision 197). The base is preferred for carrying no user name, because the fixture's paths are
in the screenshots.

The classic page's tests are in `test/browser/app/`. They check each view's content on the fixture home, that markup in a reply shows as text with no
dialog, that **no request leaves the page's origin** (all others are intercepted and fail the
test), that there is no CSP violation or console error, that an appended event shows within 2 s
without a reload, that a gate's answer command can be reached and copied with the keyboard only
(on the overview and in the inbox), that the inbox's evidence frame runs no script (a script put
into it does not execute) and makes no request outside the origin, that "not live since" shows
when the stream stops, and that no view scrolls sideways in a window from 1360 px down to 320 px
wide, under each built-in theme. For what the page says
in words: that "Needs you" carries what it counts and the document title the same count, that a
failed task shows its `ofs retry` command with the note of who may run it, that the
overview says whether a runner is alive and the header badge names the event feed, that a
`running` task with no runner says so in the list, on the board and on its page, that the
Finished column sorts the list and the address keeps the sort, that no status meaning is cut off,
that Rework is stated in the same words in the list and in the Numbers view, that a task's stage
summary names who ran each visit and links into the timeline, and that Duration, a cost gap and a
check with no output all say what they mean. For a task's **documents**: that the block lists them
with their kind, size, version and who attached them, that the chosen one is shown in a frame with
an empty `sandbox` attribute and no `allow-scripts`, and that the script inside the fixture's
mock-up does not run — the page's title, a global on it and the request it would make all stay
untouched. For the map: that every
stage of a flat and of a nested blueprint is drawn in its own box, that loops come out as back
edges, that a stage is reached and opened with the keyboard only and shows its definition, its
permission rules and its recent visits, that the live counts match the tasks, that zoom and fit
change the drawing and not the page, that each factory card and the navigation reach it, that a
checkout whose folder is gone makes it say the machine cannot run the factory while the graph
stays, that a factory that does not load shows its diagnostics and no graph, and that a review
stage names its reviewer candidates rather than one model. For the numbers:
that the fixture's values appear, that each range, scope and split control can be reached and
worked with the keyboard only and changes the numbers, that a number links to exactly the tasks
behind it, that a range in which nothing finished says so instead of showing zeros and offers the
next wider range that has something, that "all" says all time with the first and last finish and
never 1970, that refused requests are grouped by the class of the request, one line each, with the
commands behind them, and that a
command the log holds which carries `<script>` is shown as text. For the measure: that both
scorers show with their state, their pass rate and their verdicts, that every score of the
unvalidated one carries "unvalidated", that the run's cells hold the outcomes with the one that did
not run, that the chart draws a point per configuration with a cost and lists the one without under
it with the same values in a table, that the judge's cost stands apart, that a run of the list is
reached and opened with the keyboard only, and that a provider's message holding `<script>` is
shown as text. For improve: that the fixture's
patterns show with their counts, candidates first, with the thresholds and the roll-up's members;
that a candidate's `ofs improve --pattern` command and an open proposal's
`ofs improve dismiss` command can each be reached and copied with the keyboard only; that one
proposal opens with its changes, the event links into the task timelines, the diff command and the
bench commands, and a refused one with its reasons; that a record text holding `<script>` is shown
as text; and that a factory with no signal says so and what to do next.
A test of the control room that measures, takes a picture or reads what moves first waits for the page
to be at rest, in one way (`settled` in `test/browser/next/support.ts`): every font is loaded, no
read is under way (`data-reading`, above), no animation or transition that ends is running, and no
box that is drawn is somewhere else a frame later. It waits as long as a locator waits, and then
says which of the four did not hold. A state that is loading by design, and a test that holds a
read on purpose, say so (`{ reading: true }`), and only the read is then not waited for. This is
the state the test claims to measure, not a second try: a test never measures and then measures
again.

The control room's tests are in `test/browser/next/`: each library does its work under the strict
policy, no request leaves the page's origin, a new event shows without a reload, and axe-core finds
no violation of any impact. Those of its frame (`shell*.test.ts`) draw each of its states, walk the
navigation by keyboard, follow an old address, and read the sidebar and the toast frame by frame.

axe-core runs on each view under each built-in theme, in light and dark, and must
find no serious or critical violation; it is injected in a separate browser context that bypasses
the CSP, so the other tests keep the strict policy.

Each run writes one screenshot per view, theme and colour scheme to
`test-output/ui-screenshots/app/<theme>/` (git-ignored). `OFS_UI_DOCS_SCREENSHOTS=1 npm run
test:browser` also rewrites the screenshots of the classic page this document shows, in
`docs/images/ui/`: the Default theme in light, as the window first shows each view. The fixture of a run lives in that run's own temporary folder, whose name holds
no personal path, so none appears in a screenshot. The inbox shot waits until the evidence sheet's
frame has rendered, so the sheet is in the picture and not an empty slot.

## Adding a view to the classic page

The classic page gets no new view: a page is added to the control room ([Adding a
page](#adding-a-page)). Until it is deleted, this is how its views are built.

1. **Data.** Add a read-only route in `src/ui/server/api/<name>.ts` (a `Route` with a pattern and
   a `handle` that returns JSON, or a promise of it) and list it in `ROUTES` in
   `src/ui/server/routes.ts`. Read
   through `UiContext` (the `ReadHome` and the per-factory numbers index); never import
   `runtime/api.ts`, `runtime/runtime.ts` or `runtime/human.ts`. Put any new number in
   `src/numbers/` with unit tests. Add the response type to `src/ui/server/api-types.ts`.
2. **View.** Build it in `ui/src/views/<name>/`, as [`ui/README.md`](../ui/README.md) describes:
   the view's file, its parts from the component kit, and a `schema.ts` typed by the response type,
   so the compiler says when the page and the server drift apart. Add its address and its entry in
   the navigation to `ui/src/shell/routes.ts`, and show it from `ui/src/app.tsx`.
3. **Rules.** Every text from the API is untrusted: React writes it as text, and nothing writes
   markup from a string or loads anything from another origin (`ui/`'s gate fails on either). No
   inline style sets the look; tokens and `data-slot` names do, so themes reach it. Every status shows its shape and label. Every empty state says what to do,
   with the command. Use the accent colour only for what needs a person. Anything drawn is also
   available as text, as the map's list of stages is.
4. **Tests.** An HTTP test in `test/ui/`, the view's own tests in `ui/`, and a browser test in
   `test/browser/app/` (content, no outside request, axe under every theme in light and dark).
