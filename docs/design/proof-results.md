# Results of the proof (slice 0)

What slice 0 of [the plan](ui-transition.md) found: which libraries run under the control room's
Content-Security-Policy, what each needed for that, what the new server costs in memory, and how
large the built page is. The proof page is now at `/workbench/proof` of `ofs ui --next`; its tests
are in `test/browser/next/proof.test.ts`. The figures below are those of slice 0.

**No library was dropped, and the policy was not changed.** The header is the one today's page has
(`SECURITY_HEADERS` in `src/ui/server/http.ts`, used by both servers). Four libraries needed a
setting or another way of use, and slices that use them must keep to it.

## Each library

| Library | Result | What it needed |
| --- | --- | --- |
| Base UI 1.10.0: dialog, popover, toast | runs | Nothing. It places a popup by setting styles through the DOM, which the policy allows |
| Base UI: select | runs, with a setting | It adds a `<style>` element to hide a scroll bar. `CSPProvider` with `disableStyleElements` turns that off for every component (the scroll area and the password field add one too), and the one rule is in `app/src/styles.css`. Its list is put inside `<main>`, because axe reports a list outside every landmark |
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
`npm run build && npm run ui-memory` (`scripts/ui-memory.mjs`):

- Each run starts the built command as its own process (`node dist/cli/main.js ui … --port 0`),
  the two servers in turn, five times each, on one scratch home: one factory, three queued tasks.
- The server's first page is opened in Chrome. The page then reads `/api/overview` once, so that
  both servers have opened the stores: today's page does so by itself, the proof page does not.
- After 20 seconds with the event stream connected and nothing happening, the resident set size of
  the server process is read with `ps -o rss=`. The browser's own memory is not in it.
- Node 24.18.1, macOS on Apple silicon.

The home is small, and a large one was not measured. The figures say what the servers cost by
themselves, not what a view over thousands of tasks costs. They do not include a runner: one
process for the runner and the server was not tried.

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
