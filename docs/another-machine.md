# A factory on another machine

What a machine needs before it takes tasks of a factory that already runs elsewhere. A factory's
files hold nothing of a machine, so each of these is set up once on every machine.

1. **A sign-in for one coding agent**, and one for the forge where the factory delivers
   ([`harness.md`](harness.md#signing-in), [`delivery.md`](delivery.md)). The runtime signs nobody in.
2. **The factory and its checkouts**: `ofs register <folder>`, and
   `ofs checkout <repository> <folder>` for each repository it drives.
3. **What the repository's tests need**, a browser among them (below).
4. **`ofs doctor`**, before the first task.

How this repository's own factory divides its work between two machines is in
[`dogfood.md`](dogfood.md#a-second-factory-on-another-machine).

## A browser for the browser checks

Tests that open a page need a browser on the machine that runs them. Without one they fail for every
task, whatever the change. Two things have to be right.

**The browser is there, and is the one the installed Playwright accepts.** Each version of Playwright
starts one build of its own Chromium: with only the build of another version installed, it says that
the executable does not exist. So install it with the repository's own Playwright, in the checkout,
and again when the version of Playwright changes:

```sh
npm ci --no-audit --no-fund
npx playwright install chromium               # macOS, Windows
npx playwright install --with-deps chromium   # Linux, WSL included: with the system libraries
```

An installed Google Chrome or Microsoft Edge has no such build to match.

**The variables that choose it reach the commands.** A command the runtime runs for a factory, such
as a stage's check, gets a short list of variables and the names in `commands.env.pass`
([`config.md`](config.md#what-a-command-the-runtime-runs-sees-and-why)). A command an agent runs
itself gets the runner's environment. So a variable needs both: its value in the runner's
environment, for which `$OFS_HOME/.env` is one place, and its name in `$OFS_HOME/config.yaml`.

| Variable | When it is needed |
| --- | --- |
| `OFS_UI_BROWSER` | This repository's tests: `chromium` for Playwright's own build, `msedge` for Edge. Not set, they start the installed Google Chrome |
| `PLAYWRIGHT_BROWSERS_PATH` | Playwright's builds are kept in another folder than its default |

The line in `$OFS_HOME/.env`:

```sh
OFS_UI_BROWSER=chromium
```

and in `$OFS_HOME/config.yaml`:

```yaml
commands:
  env:
    pass: [OFS_UI_BROWSER]
```

Then run `ofs doctor`. For a repository with the script `check:browser` it starts the browser once,
with the variables a check gets, and names it, or says why it cannot be started. When the packages of
the checkout are not installed, or its Playwright is not the version in `package-lock.json`, which is
the one tasks install, it starts none and gives the command `npm ci`
([`cli.md`](cli.md#what-the-browser-line-means)).
