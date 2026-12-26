# Results of the proof (slice 0)

What slice 0 of [the plan of the rebuild](../history/ui-transition.md) found: which libraries run under the control room's
Content-Security-Policy, what each needed for that, what the new server costs in memory, and how
large the built page is. The proof page was removed once the pages of the control room used the
libraries themselves, and with it cmdk and Base UI's select, which no page uses (decision
`D-unused-1`); the browser suite holds the rest to the policy on the pages and in the workbench. In the tables `ofs ui --next` is what `ofs ui` starts now,
and `ofs ui` the page before it, which was removed. The figures below are those of slice 0.

**No library was dropped, and the policy was not changed.** The header is the one today's page has
(`SECURITY_HEADERS` in `src/ui/server/http.ts`). Four libraries needed a
setting or another way of use, and slices that use them must keep to it.

## Each library

| Library | Result | What it needed |
| --- | --- | --- |
| Base UI 1.10.0: dialog, popover, toast | runs | Nothing. It places a popup by setting styles through the DOM, which the policy allows |
| Base UI: select | runs, with a setting | It adds a `<style>` element to hide a scroll bar. `CSPProvider` with `disableStyleElements` turns that off for every component (the scroll area and the password field add one too), and the one rule was in the proof page's stylesheet. Its list was put inside `<main>`, because axe reports a list outside every landmark |
| cmdk 1.1.1 | runs, one part left out | `Command.Dialog` is left out: it is Radix's dialog, whose scroll lock adds a `<style>` element. The plain `Command` inside Base UI's dialog does the same work |
| Recharts 3.11.3 | runs | Nothing for the policy. The two rules of the plan hold through its own options and are asserted: bars with a hatched pattern, a line with a dash array, and a missing value as a gap (`connectNulls` off). It colours the legend's words like the series; a rule in the stylesheet gives them the text's colour |
| Shiki 4.8.0 | runs, not with its defaults | Its default engine is WebAssembly, and its default output is markup with `style` attributes; the policy refuses both. Used instead: the JavaScript engine, the CSS variable theme with the colours in the stylesheet, and the tokens drawn by React. Six grammars are loaded: YAML, JSON, diff, shell, Markdown, TypeScript |
| react-markdown 10.1.0 | runs | Nothing. It makes React elements and drops raw HTML |
| TanStack Virtual 3.15.4 | runs | Nothing |
| Inter and JetBrains Mono (Fontsource, variable) | load from the page's own server | The server serves `.woff2`; the build keeps every font a file, because `font-src` falls back to `'self'` and a `data:` font would be refused. The fonts' licenses ship beside the page (`dist/app/font-licenses/`) |
| zod 4.6.7 | runs, with a setting | It tests whether it may compile code with `new Function`, which the policy refuses and reports. `z.config({ jitless: true })` before the first schema turns the test off (`app/src/no-eval.ts`) |
| Hono 5.0.4, `@hono/node-server` 2.1.13 | runs the old API handlers unchanged | The adapter replaces the global `Request` and `Response` unless told not to (`overrideGlobalObjects: false`), and answers some malformed requests before any middleware, without the security headers. The server reads the address first and gives the adapter an error handler that sends the same headers |

Not tried here, because the slice did not ask for them: TanStack Query, TanStack Router, Lucide,
tailwind-variants, and Tailwind in the new package (today's page already uses Tailwind under the
same policy). TanStack Query 5.108.9 came with slice 2 and runs under the policy without a setting.

axe-core finds no violation of any impact on the page, in light and in dark, at rest and with each
popup open.

## Memory of the server

Resident memory of the server process, idle with one page open (MB = 1,000,000 bytes):

| Server | Median | Lowest to highest of 5 runs |
| --- | --- | --- |
| `ofs ui` (today's) | 104.8 MB | 103.2 to 105.7 MB |
| `ofs ui --next` | 113.4 MB | 112.0 to 114.2 MB |

The new server takes about 9 MB more. How it was measured, the same for both, with
`npm run build && node scripts/ui-memory.mjs`:

- Each run starts the built command as its own process (`node dist/cli/main.js ui … --port 0`),
  the two servers in turn, five times each, on one scratch home: one factory, three queued tasks.
- The server's first page is opened in Chrome. The page then reads `/api/overview` once, so that
  both servers have opened the stores: today's page does so by itself, the proof page does not.
- After 20 seconds with the event stream connected and nothing happening, the resident set size of
  the server process is read with `ps -o rss=`. The browser's own memory is not in it.
- Node 24.18.1, macOS on Apple silicon.

The home is small, and a large one was not measured then; the guarantee `long-log-memory`
([`stress.md`](../stress.md)) does it now. The figures say what the servers cost by
themselves, not what a view over thousands of tasks costs. They do not include a runner; the next
section does.

## One command, two processes

`ofs start --serve` ([`ui.md`](../ui.md#one-command-and-a-hosted-one)) was first built as one
process for the runner and the server, and measured as that. The owner then refused its price (an
error in the server ended the runner), and the server became a process of its own that the runner
supervises. Both were measured the same way.

**In short:** the two processes together hold about 200 MB resident once they have settled, with
nothing to run and no page: the runner 113 MB and the server's process 86 MB. With a page open
it is 215 MB, and with a page open and a task running 221 MB. The one process held about 115 MB.
Keeping the runner safe from the server costs about 85 to 105 MB. In their first minute the two
read more, 245 to 275 MB, because neither has collected yet.

### Two processes (what is built)

Resident MB over time, the runner and the server's process added, 1 run of 300 seconds per row,
MB = 1,000,000 bytes:

| Process | 20 s | 60 s | 120 s | 180 s | 240 s | 300 s | of which runner | server's process |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `ofs start`, nothing to run | 119 | 125 | 99 | 101 | 102 | 104 | 104 | none |
| `ofs start --serve`, nothing to run, no page | 245 | 245 | 197 | 198 | 198 | 200 | 113 | 86 |
| `ofs start --serve`, one page open | 273 | 275 | 211 | 214 | 212 | 215 | 112 | 103 |
| `ofs start --serve`, one page open, one task running | 241 | 242 | 214 | 221 | 218 | 221 | 119 | 102 |

The runner's heap in use at 300 seconds: 26.0 MB alone, 28.1 MB with `--serve`, 29.2 MB with a
task running. The server's heap was not read.

What this says and does not say:

- Settled is from 120 seconds on: each row drops once and then moves by a few MB.
- The runner under `--serve` holds 8 to 9 MB more than the runner alone (113 against 104), though
  it runs none of the server. It loads the modules that check the options (`serve.ts` reaches the
  access and network modules) and the supervisor; which of them the 9 MB is was not looked into.
- One run per row, with much other work on the machine (load average 75 to 86). The spread
  between runs was not measured this time; in the five-run table below it was 2 to 5 MB.
- The server's process alone was not measured after a restart, beyond five minutes, with more than
  one task or page, with a large home, or on Linux.

### One process (the first build, replaced)

After 20 seconds, median of 5 runs, lowest to highest in brackets, MB = 1,000,000 bytes:

| Process | Resident at 20 s | Heap in use | Heap reserved |
| --- | --- | --- | --- |
| `ofs start`, nothing to run | 118.0 (116.9 to 118.9) | 25.1 | 61.8 |
| `ofs ui --next`, one page open | 133.3 (131.8 to 134.9) | 23.2 | 28.6 |
| `ofs start --serve`, nothing to run, no page | 142.6 (141.4 to 146.3) | 28.9 | 66.7 |
| `ofs start --serve`, one page open | 155.9 (155.2 to 158.4) | 30.1 | 102.3 |
| `ofs start --serve`, one page open, one task running | 113.5 (112.2 to 113.9) | 30.8 | 34.7 |

Over time, resident MB (the first three columns from 2 runs of 60 seconds, the last three from 1
run of 300 seconds; a dash was not measured):

| Process | 2 s | 20 s | 60 s | 120 s | 180 s | 300 s |
| --- | --- | --- | --- | --- | --- | --- |
| `ofs start`, nothing to run | 111 | 119 | 125 | 97 | 99 | 103 |
| `ofs ui --next`, one page open | 134 | 134 | 135 | - | - | - |
| `ofs start --serve`, nothing to run, no page | 137 | 143 | 154 to 157 | 170 | 115 | 117 |
| `ofs start --serve`, one page open | 149 | 157 | 175 | - | - | - |
| `ofs start --serve`, one page open, one task running | 151 | 114 | 117 | - | - | - |

What this says and does not say:

- The server added 5 MB of heap in use to the runner (30 against 25): its code and its own
  read-only handles on the stores. Settled, the one process held about 115 MB where the runner
  alone holds about 100 and `ofs ui --next` alone 134.
- The settled figure with a page open and nothing to run was not measured: at 60 seconds that
  process was still growing. With a page open and a task running it was 114 to 117 MB.
- The drop is the heap the process reserved while it started being given back (reserved 102 MB
  before, 34 after). Why a waiting process takes two minutes to do it was not looked into, and a
  full collection asked for from outside did not bring it about. A runner that keeps 40 to 70 MB
  it does not use for its first minutes is a cost to look at; it is the runner's own, and
  `ofs start` alone shows it too.
- Nothing was measured beyond five minutes, with more than one task, with a large home, or on Linux.

How it was measured, with `npm run build && npm run serve-memory` (`scripts/serve-memory.mjs`;
`--at` and `--rows` give the second table):

- Each run makes a scratch home: one factory whose agent is the scripted mock ACP agent of the
  tests, and one task run to its gate, so the stores hold a log. Each row is the built command
  started as its own process on that home.
- A page is the new control room opened in Chrome, following the event stream, after it read
  `/api/overview` once. A running task is a second task whose turn the agent holds open; the
  agent is a child process and its memory is not counted.
- The resident set size is read with `ps -o rss=`, for the command's process and, under
  `--serve`, for the server's process the runner names in `control-room.json`; the two are added. The heap is read from inside at the end: a
  preload given to that one process writes `process.memoryUsage()` after a full collection when
  it is signalled. The preload and `--expose-gc` are in every row, in the runner's process only.
- Node 24.18.1, macOS on Apple silicon, with other work on the machine (load average 12 to 31
  for the one process, 75 to 86 for the two).

The server alone reads 133 MB here and 113 MB in the table above: another home, a page that has
grown since slice 0, and the preload. Rows of one table compare; the two tables do not.

## Size of the built page

`dist/app/page`, as Vite reports it (kB = 1,000 bytes):

| Part | Size | gzip |
| --- | --- | --- |
| Script, one file | 1,610.08 kB | 429.19 kB |
| Stylesheet | 6.50 kB | 1.58 kB |
| `index.html` | 0.70 kB | 0.39 kB |
| Fonts, 13 `woff2` files (compressed already) | 305.02 kB | |
| **Together** | **1,922 kB** | |

A browser loads only the font files whose characters a page shows. Today's page, for comparison:
script 579.40 kB (168.03 kB with gzip), stylesheet 47.26 kB (9.81 kB). The server sends files as they
are, without compression, as today's does. The proof loads every library at once, in one file;
loading the charts and the highlighter only where a view needs them is open to a later slice.
