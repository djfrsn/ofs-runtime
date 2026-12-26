// Starts the browser the browser tests would use, once, and closes it (`npm run check:browser`):
// what `ofs doctor` runs to say whether a machine can run them (docs/cli.md, "What the browser line means").
//
// Prints one line. The browser, with exit 0; or, with exit 1, why none could be started and, after
// `; run: `, the command that mends it where there is one. It installs nothing.
//
// Environment: OFS_UI_BROWSER, as for the browser tests (test/browser/helpers.ts).

/** Below the 30 seconds `ofs doctor` waits, so that a browser that hangs is told with its command. */
const LIMIT_MS = 20_000;

const NAMES = {
  chrome: "Google Chrome",
  msedge: "Microsoft Edge",
  chromium: "Playwright's Chromium",
};

const chosen = process.env.OFS_UI_BROWSER;
const channel = chosen ?? "chrome";
const name = NAMES[channel];

function fail(why) {
  process.stdout.write(`${why}\n`);
  process.exitCode = 1;
}

/**
 * The first line of an error, without the name of the call it came from. When the browser was
 * started and died, that line only says that it is closed, and the cause is what the browser wrote,
 * further down in Playwright's log: so its first two lines too, or how it ended when it wrote less.
 */
function reason(error) {
  const [first, ...log] = error.message.split("\n").map((l) => l.trim());
  const found = (pattern) => log.flatMap((l) => pattern.exec(l)?.[1] ?? []);
  // The log is in the message twice, so a line is kept once.
  const cause = new Set([
    ...found(/\[pid=\d+\]\[(?:err|out)\] (.+)$/),
    ...found(/<(process did exit: .+)>$/),
  ]);
  return [first.replace(/^browserType\.launch: /, ""), ...cause]
    .slice(0, 3)
    .join("; ");
}

/** The command that installs the browser. On Linux Playwright's own build needs system libraries too. */
function install() {
  const libraries =
    channel === "chromium" && process.platform === "linux"
      ? "--with-deps "
      : "";
  return `npx playwright install ${libraries}${channel}`;
}

async function start({ chromium }) {
  try {
    const options = { timeout: LIMIT_MS };
    if (channel !== "chromium") options.channel = channel;
    const browser = await chromium.launch(options);
    const version = browser.version();
    await browser.close();
    process.stdout.write(`${name} ${version}\n`);
  } catch (error) {
    // The default is said, because a variable that does not reach this command looks like none set.
    const other =
      chosen === undefined
        ? " (OFS_UI_BROWSER is not set here, so it is Chrome; chromium or msedge chooses another, and commands.env.pass must list the name)"
        : "";
    fail(`${name}: ${reason(error)}${other}; run: ${install()}`);
  }
}

if (name === undefined)
  fail(
    `OFS_UI_BROWSER is ${JSON.stringify(channel)}; set it to chrome, msedge or chromium`,
  );
else {
  const playwright = await import("playwright").catch(() => undefined);
  if (playwright === undefined)
    fail(
      "Playwright is not installed in this checkout; run: npm ci --no-audit --no-fund",
    );
  else await start(playwright);
}
