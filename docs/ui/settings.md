# Factory settings

A page of the control room ([`ui.md`](../ui.md#the-page)), in
[`app/src/pages/settings/`](../../app/src/pages/settings).

The page at `/<factory>/settings`: what this machine is set up as, and the one setting that is the
page's own, its look. It reads `GET /api/doctor`, `GET /api/themes`, for the factory's two
thresholds `GET /api/improve` and for its landing `GET /api/factory/<id>/landing`, and changes nothing on the machine. It is built to the owner's
boards `Settings`, `SettingsCategory` and `Land_*`: six groups as tabs, each with its sections one under
the other and the way to each beside them.

| Address | Shows |
| --- | --- |
| `/<factory>/settings` | The first group, Machine |
| `/<factory>/settings/<group>` | Every section of a group: `machine`, `agents`, `gates`, `landing`, `integrations`, `app` |
| `/<factory>/settings/<group>/<section>` | One section alone, its way marked beside it, and its name in the top bar after a link back to the group |

An address with a part the settings do not have says so, with a link back.

## What is shown

- **Machine.** *Local machine*: whether the runner runs, its pid and since when, how many tasks run
  now, and **Stop runner** or **Start runner**
  ([Starting and stopping the runner](dashboard.md#starting-and-stopping-the-runner)); the runtime's home, by those words and whether `OFS_HOME` names it or it is the default,
  never by its folder; how many tasks run at once (`limits.parallelRuns`). *Read this factory
  from*: the working tree or a branch, as it is registered, then the factory's folder (relative to
  the home or to its repository's checkout, or "Outside the runtime's home") and every registered
  factory with where it is read from. *Turn limits*, *Schedules* and *Task history*: drawn, off.
- **Agents.** *Agents and sign-in*: each agent, with its [mark](workers.md#marks) in a box, as **Set up**, **Not set up** or **Program not
  found**, the variable its credential comes from by name, any that is set and not passed, and
  which agent runs the workers that name none and how it was chosen. Whether an agent is signed in
  cannot be known without starting it, which the page does not ask for: it shows `ofs doctor`
  to copy. *Default model config*: each role of the machine config with its agent, model,
  reasoning level, the model of a high-risk review and the candidates after it; a model that a
  variable names is said by the variable's name. *Messages to agents*: drawn, off. *Agent
  sessions*: the commands that let an agent's own session work with the runtime, and what such a
  session can and cannot do.
- **Gates and autonomy.** *Answering in this app*: that the control room answers gates and sends
  messages as whoever started it, a person or a delegate within what the machine config gives it,
  and that any other does neither ([`ui.md`](../ui.md#acting-from-the-page)). The end of the
  session is drawn off, and no PIN or lock is drawn; then the delegates the machine config
  declares, each with the gates it may answer, the factories whose changed files it may accept and
  the commands it may run for a factory's tasks, and the command a gate is answered with.
  *Autonomy*: drawn, off. *Improvement*: the factory's two thresholds (`x-ofs.improve`).
- **Landing.** What the factory's own `factory.yaml` sets, each part with the line it is set on
  ("Set in factory.yaml:42, so it can't be changed here"). *How a change lands*: the merge queue
  or the factory's own check; merging without a queue and waiting for a person are said where the
  file sets them. *Other systems during review*: whether the forge's checks run beside the review
  and are waited for. *When main turns red*: ask, revert first, fix forward first, or a script of
  the team's own, by its path in the factory; and a warning when no automation that is on would
  start it. *Commit tag*: the tag and how it reads on a made-up commit. A part the file does not
  set has nothing chosen and says "This factory's file doesn't say"; the tag then shows what the
  runtime writes by itself.
- **Integrations.** *Plugins*: a card for each plugin enabled for the factory, as
  `ofs plugin list` has it: its name, id and version, how its deliveries stand (Up to date,
  Behind · retrying, Paused, Never synced, or Not started when it asks for more than was granted),
  the last delivery that worked, the failures since, when it is tried next, and what it adds; a
  warning when events were left out for it, and the command that puts a paused one right. Under
  the cards: what the plugins add for the factory (their views of it), the plugins of the machine
  that are not enabled here, and the records kept of plugins that are no longer installed. "Sync
  now", "Disable on this factory" and the way to the machine's plugins are drawn off; installing,
  enabling and disabling are commands to copy. The board's "Coverage" line and "to settle" link
  are not drawn: the runtime records neither. *CI* and *Notifications*: drawn, off.
- **App.** *Appearance*: the colour theme and the colour mode (below). *Tour*: drawn, off.
  *About*: the runtime's version and the runner.

Every control that would change the machine is drawn where the board has it, switched off, with
the tooltip "Not built yet": it shows what is so now where the server knows it (the number of
tasks at once, where the factory is read from) and nothing that is made up where it does not.
Where a command does the same, the page shows it to copy: `ofs doctor`, `ofs register`,
`ofs answer`, `ofs plugin install`, `ofs plugin enable`, `ofs plugin disable`,
`ofs plugin doctor`, `ofs mcp` and `ofs ui --theme`.

A machine config that cannot be used is said in the sections that read it; what is known without
it (the runner, the version, the home, the agents' programs) is still shown.

## The look of the page

**Colour mode** is System, Light or Dark. **Colour theme** is a card for each theme, drawn small in
its own colours, in light and in dark: **Default**, the page's own; **Harbor**, the design's second
theme; ten palettes many editors have (the table below); and the theme of a file given with
`ofs ui --theme <file.css>`, under the name its first line gives, which can be chosen only
while the server has one. Until the server has said which themes it has, the cards hold their
place under "Loading the themes" and none is drawn as chosen. A theme sets colours only, and every theme has a light and a dark mode:
the palette's own two, except Nord's light, which is put together here from its sixteen colours.

| Theme | Light, dark | Whose, and where its values were read | Licence |
| --- | --- | --- | --- |
| Harbor | both | this project's own, from the design's board | this project's |
| Solarized | Solarized Light, Solarized Dark | Ethan Schoonover, `github.com/altercation/solarized` | MIT |
| Dracula | Alucard, Dracula | Dracula Theme, `github.com/dracula/dracula-theme` and its specification | MIT |
| Nord | Snow Storm, Polar Night | Sven Greb, `github.com/nordtheme/nord` | MIT |
| Catppuccin | Latte, Mocha | Catppuccin, `github.com/catppuccin/palette` | MIT |
| Tokyo Night | Tokyo Night Light, Tokyo Night | Enkia, `github.com/tokyo-night/tokyo-night-vscode-theme` | MIT |
| Gruvbox | light, dark | Pavel Pertsev, `github.com/morhetz/gruvbox` | MIT/X11 |
| One | One Light, One Dark | GitHub (Atom), `github.com/atom/one-light-syntax`, `one-dark-syntax` | MIT |
| GitHub | light, dark | GitHub, the base colours of `github.com/primer/primitives` | MIT |
| Rosé Pine | Dawn, Rosé Pine | the Rosé Pine project, `github.com/rose-pine/palette` | MIT |

Each palette is a file of `app/src/styles/tokens/themes/`, with its colours by the part each plays
here (the grounds, the text, the accent, and the hues of what failed, is done, waits and runs).
`derive.ts` there makes every colour token from them, and `themes.css` is what it made; after a
change, `UPDATE_THEMES=1 npx vitest run src/styles/tokens/themes` (in `app/`) writes it again, and
a test holds the file to the palettes. The contrast rules of the default theme hold for each
(`src/theme/pairs.ts`): where a palette's colour does not reach a pair's ratio it is made darker
in light, or lighter in dark, with its hue kept, and the comment over each theme in `themes.css`
lists every token that moved. A palette's quiet text and its hues read as text are what moves
most; in One Dark, Catppuccin Latte and Rosé Pine Dawn the palette's text is so near its ground
that the steps of text come to nearly one colour and the washes to nearly the card. Solarized's
text is taken a tone stronger than the scheme's own, whose body text is under 4.5:1. Where a palette lacks a hue its file says what stands in: Dracula has no blue (what runs is
its cyan), Rosé Pine no green (what is done is its foam, what runs its pine), and Nord, Gruvbox,
One and Tokyo Night no pink. A test also holds a chart's five series, and the four states, apart
from each other in every theme.

Both are chosen with one click and shown at once. The browser keeps them in its `localStorage`
(`ofs-app-mode`, `ofs-app-theme`, and `ofs-app-theme-shown` for the theme shown last); nothing is
sent to the server, and another browser has its own. A reader who chose nothing sees the system's
mode, and the person's theme when the server was started with one. A theme that was chosen and
that the server no longer has gives way to the page's own.

So that a page opened again is never drawn in other colours first, `index.html` loads
`/first-paint.js` in its head, before the stylesheet is used and before the page's own script: it
reads the kept values and sets `data-mode` and `data-theme` on the root element. It is a file of
the page's own origin, which `script-src 'self'` allows; the policy is unchanged and the page has
no inline script. The page's own code then does the same again with what the server has
(`app/src/theme/`). With System, the root has no `data-mode` and the colours follow
`prefers-color-scheme` as it changes.

The contrast of every pair of colours is held in light and in dark by `app/src/theme/pairs.ts`,
and axe runs on every state of every page in both. The card of the page's own theme keeps its
colours under a person's theme: they are tokens of that part, held equal to the semantic ones by
a test.

## What the server says

`GET /api/doctor` (`src/ui/server/api/doctor.ts`, its types beside it in `doctor-types.ts`):

| Field | Holds |
| --- | --- |
| `runtime`, `runner`, `config` | The version; whether `OFS_HOME` names the home (`OFS_HOME` or `default`); the runner's pid, start and tasks now; whether the machine config can be used |
| `harness`, `agents` | The agent of workers that name none and how it was chosen; each agent: whether its program is on the PATH, whether it is set up, the variable its credential comes from, those set and not passed, the variables that name its models |
| `roles`, `otherRoles` | Each role's agent, model (or the variable that names it), reasoning level, escalation and candidates, and whether the config or the default gives it |
| `limits`, `delegates` | Tasks at once; each delegate's rules |
| `factories` | Each registered factory: id, name, branch, its own limit, and its folder as `{in: "home", path}`, `{in: "repository", repository, path}` or `{in: "elsewhere"}` |
| `checks`, `probed`, `checkedAt`, `leftOut` | The checks of `ofs doctor`, which the page does not show yet ([`ui.md`](../ui.md#the-page)) |

The route is built from a list of what it may say, field by field, and its answer is checked
against its schema before it is sent. What it does not do, held by `test/ui/doctor.test.ts`,
`test/ui/doctor-checks.test.ts`, `test/ui/doctor-probes.test.ts` and
`test/ui/doctor-probes-gh.test.ts`:

- Without `?probe=1`, which the page does not send, it starts no agent and no `gh` and opens no
  connection; it runs `git` on this machine for the checks. "Set up" means what the files and the
  names of variables show.
- It gives no value of a variable and no credential: a variable is named, never read out. A model
  that a variable names is given as that variable's name.
- It gives no folder of this machine: the home is `OFS_HOME` or `default`, a factory's folder is
  relative to the home or to its repository (`owner/name`), and one that is in neither is
  `elsewhere`. An agent's program is "found" or not, without where.
- It writes nothing, but for the program of the agents' watch on Windows when that is not there
  ([harness.md](../harness.md#when-the-runner-is-killed)), and answers only GET.
- The reason a machine config cannot be used is not passed on, since it can quote the file:
  `ofs doctor` says it.

`GET /api/factory/<id>/landing` (`src/ui/server/api/landing.ts`, its types beside it in
`landing-types.ts`) reads the factory's files as they are now and runs nothing:

| Field | Read from |
| --- | --- |
| `repositories` | The names under `repositories` |
| `base` | `LAND_BASE` of the landing stage, or the one the other stages agree on |
| `lands` | `LAND_BY` (`direct`, `queue`, `merge` or `person`) of the first stage that has it, that an edge goes to, and that has no `MEND_*` variable |
| `early` | The stage whose command names `early.mjs` takes `PULL_REQUEST` from the stage that opens the draft. `wait` is true when an edge goes to that one |
| `red` | `MEND_STRATEGY`. `does` is `ask`, `revert` or `fix` when the script only ever prints that word, and `custom` otherwise; `watch` is the automation whose `stage` is the stage that has the variable, and whether it is on |
| `tag`, `defaultTag` | `x-ofs.taskTag`, and what the runtime writes without it |
| `problem` | Said, with nothing else, when the file cannot be read |

Only `x-ofs.taskTag` is a setting of the runtime. The variables are conventions of the landing
scripts ([`delivery.md`](../delivery.md)), and this route is the one place of the control room that
knows them. A part the file does not set is absent; a value that is not known is given with its
line alone. `line` is absent for what is set through an alias. A script outside the factory's
folder, or behind a symlink, is named without its folder and not read.
`test/ui/landing.test.ts` holds this, also against this repository's own factory.
