# Random exploration of the control room

[Bombadil](https://github.com/antithesishq/bombadil) (MIT, by Antithesis) drives a web page with
random clicks, typing, scrolling, resizes and history moves, and checks rules that must always hold.
Here it explores the control room (`ofs ui`) over the fixture home. It is a search for
defects nobody wrote a test for, not a part of `npm run check` or `npm run test:browser`.

| File | What |
| --- | --- |
| `spec.ts` | The properties, and an action for the page's searches, which Bombadil's defaults skip |
| `probe.ts` | The facts the properties read from the page |
| `serve.mjs` | The fixture home and the control room's server, on a free port |

## Nightly runs

[The Bombadil workflow](../.github/workflows/bombadil.yml) checks main at 03:37 UTC each night.
If Bombadil already ran on the same commit, even if it found a violation, the workflow skips
the build and browser job. Any new commit on main qualifies, including documentation changes.
Choose **Actions → Bombadil → Run workflow** to explore again on demand. A manual run on main
also counts toward the nightly check. Each exploration uses full Chrome on Ubuntu and a new
fixture for 60 seconds.

If the job fails, check the exit code in the run summary. For code 2, read the violated
properties and the steps from each shortened trace. Download the `bombadil` artifact within
14 days for `bombadil.log`, the original `run.bin` and any `shrunk-<property>.bin` files.
If shrinking failed, the violation still counts. Check the log and try to reproduce it with
a fresh fixture. Confirm a page defect with Playwright and add a failing browser test before
fixing it. If the property misread the page, explain why and correct it. For other failures,
check the failed step's log for setup, server or browser errors.

## Run it locally

Take the binary for your platform from the
[v0.9.0 release](https://github.com/antithesishq/bombadil/releases/tag/v0.9.0) and check its SHA-256.
There is none for Windows. It needs an installed Chrome or Chromium.

| Binary | SHA-256 |
| --- | --- |
| `bombadil-x86_64-linux` | `8c5d4a2963a2856931f3251630c5627b8b5e84cd1c5f02f0198f6db23c00b7a4` |
| `bombadil-aarch64-darwin` | `032a89982290e4170f04ef723b8773d452eae7b18e00eeb7c7befb3a1209a837` |

```sh
npm run build
dir=$(mktemp -d)
node bombadil/serve.mjs "$dir/fixture"        # prints the address; leave it running

# in a second terminal, with that address
bombadil browser test --headless --time-limit 60s --no-screenshots \
  --output-path run.bin "$URL" bombadil/spec.ts
```

Exit code 0: every property held until the time limit. 2: a property was violated. 1: another error.

Serve the fixture home only, never a real `$OFS_HOME`: a trace holds text of the page and, without
`--no-screenshots`, a picture of every state.

## When a property is violated

Shrink the trace first, against the same running server. The whole trace is a poor reproduction:

```sh
bombadil browser shrink --headless --no-screenshots --time-limit 2m --property <name> \
  --trace run.bin --output-path shrunk.bin "$URL" bombadil/spec.ts
bombadil trace shrunk.bin
```

Then write the steps as an ordinary test in `test/browser/next/`, see it fail, and fix the page. Do
not weaken a property to make a run pass.

## What was run

On 2026-12-24 the properties were run against the control room for the first time, on one macOS
machine (Apple silicon) with the installed Chrome, 60 s each without screenshots, twice. One run
found nothing. The other, of 1,251 states, reported `neverStaysBlank` once: after a reload in quick
succession Bombadil's own interception of a script file timed out (`Fetch.getResponseBody` in its
log), so the page had no code until the next reload. It has not been run on Linux yet.

What follows is of the page before it, which was removed.

### Linux

GitHub-hosted Ubuntu runner, full Chrome, 60 s limit without screenshots. Wall time covers
`bombadil browser test` alone. States are the lines in `bombadil trace --json run.bin`.

| Run | Wall time | States | Exit code |
| --- | --- | --- | --- |
| [Clean 1](https://github.com/gigabrain-os/ofs-runtime/actions/runs/50654587423) | 60 s | 2,124 | 0 |
| [Clean 2](https://github.com/gigabrain-os/ofs-runtime/actions/runs/50654715239) | 60 s | 1,512 | 0 |
| [Clean 3](https://github.com/gigabrain-os/ofs-runtime/actions/runs/50654819685) | 60 s | 1,990 | 0 |
| [Pre-#29 header restored](https://github.com/gigabrain-os/ofs-runtime/actions/runs/50655005883) | 60 s | 1,563 | 2 |

The three clean runs used the fixes from #29. With just the old header restored,
`noSidewaysScroll` failed. Shrinking took 33 s and left one action, a resize to 761 × 768.
The run summary showed that action and the artifact contained the log and both traces.

### macOS

On 2026-12-20, on one macOS machine (Apple silicon) with the installed Chrome.

| Run | Wall time | States | Result |
| --- | --- | --- | --- |
| 60 s limit | 60 s | 1,948 | `noSidewaysScroll` violated |
| 5 min limit | 300 s | 10,875 | `noSidewaysScroll` violated |
| 60 s limit, no screenshots | 60 s | 1,880 | `noSidewaysScroll` violated |
| 60 s limit, no screenshots, twice, on the fix in pull request 29 | 60 s each | 2,611 and 2,450 | no violation |

- It found two defects the browser tests did not cover: the header too wide from 761 px, and the map
  too wide from 1101 px while a stage is open. Both were confirmed with Playwright.
- The trace with screenshots was 61 MB for a minute, without them 4.6 MB.
- One failing trace of 45 actions did not replay (0 of 3). Shrunk to one action in 9 s, it replayed
  3 of 3.
- Only `noSidewaysScroll` fired in these macOS runs.

There is no option for a seed, so two runs of one commit explore differently. That is why this is not
a check of a factory stage: a find need not come from the change under test.
