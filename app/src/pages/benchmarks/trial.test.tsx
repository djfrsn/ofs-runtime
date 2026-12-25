/** What the page of a trial says and opens, and the ways to it from the page of its run. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { SHOP } from "./seed.ts";
import { nameIn, trialAddress } from "./trials.tsx";

const WIDE = window.innerWidth;
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  window.innerWidth = WIDE;
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`benchmarks/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./benchmarks.tsx"));
  await pass();
}

const main = () => screen.getByRole("main");
const words = () => main().textContent ?? "";
const press = async (name: string | RegExp) => {
  fireEvent.click(within(main()).getByRole("button", { name }));
  await pass();
};
const reply = () => screen.getByLabelText("Turn 1: its reply").textContent;
const RUN = `/${SHOP.id}/benchmarks/checkout/b-winner`;

test("AC6: a trial that failed says why, what it took and what its lost attempt makes of its cost", async () => {
  await open("trial-failed");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "Say when a coupon has expired",
  );
  expect(words()).toContain("Failedbalanced");
  expect(words()).toContain("Trial 1 of 3");
  expect(words()).toContain("The check unit-tests failed.");
  expect(words()).toContain("Time 22m");
  expect(words()).toContain("Cost ≥ $1.90");
  expect(words()).toContain(
    "An attempt before this one was cut, and what it cost is lost.",
  );
  expect(
    within(main())
      .getByRole("link", { name: "Trial 2 of the same" })
      .getAttribute("href"),
  ).toBe(`${RUN}/balanced/coupon-expiry/2`);
});

test("AC6: each check has its result, the one that failed is open at what it wrote, and all of it is one press away", async () => {
  await open("trial-failed");
  const rows = within(
    within(main()).getByRole("table", { name: "Checks of the trial" }),
  )
    .getAllByRole("row")
    .map((row) => row.textContent);
  expect(rows[1]).toBe("typesPassed: Passed9s");
  expect(rows[2]).toContain("unit-testsFailed, exit 1");
  expect(rows[3]).toContain("expected “Expired on Jan 3” to be shown");
  await press(/^Show all the setup and the checks wrote \(41,200 characters\)/);
  expect(
    screen.getByLabelText("What the setup and the checks wrote").textContent,
  ).toBe("npm test\nFAIL test/coupon.test.ts");
});

test("AC6: the change lists its files, and one opens to its lines", async () => {
  await open("trial-failed");
  expect(words()).toContain("2 files · +33 lines put in −1 lines taken away");
  await press(/src\/checkout\/coupon\.ts/);
  expect(words()).toContain("export function couponText(coupon)");
});

test("AC6: the conversation has what was sent, what was said and each call; a long text is cut with a way to the rest", async () => {
  await open("trial-failed");
  expect(words()).toContain(
    "Turn 1 of Implement with claude-code model-medium",
  );
  expect(words()).toContain("I did not run the tests.");
  expect(words()).toContain("the agent ended without a reply");
  await press("Show what it was sent (4,120 characters)");
  expect(screen.getByLabelText("Turn 1: what it was sent").textContent).toBe(
    "Say when a coupon has expired.",
  );
  await press("Show its reply (26,000 characters)");
  expect(reply()).not.toContain("That is all.");
  await press("Show more of it: 6,000 characters left");
  expect(reply()).toMatch(/has expired\. That is all\.$/);
  expect(words()).not.toContain("Show more of it");
  await press(/230 tool calls/);
  expect(words()).toContain("Read src/checkout/coupon.ts");
  expect(words()).toContain("npm install left-pad");
  expect(words()).toContain("Show more: 228 calls left");
});

test("AC6: a trial that never started says why, and has no checks, change or conversation", async () => {
  await open("trial-never");
  expect(words()).toContain("Never started");
  expect(words()).toContain(
    "The run was cancelled by sam before this trial started.",
  );
  for (const title of ["Checks", "Change", "Conversation"])
    expect(screen.queryByRole("heading", { name: title })).toBeNull();
});

test("a trial that is running says that it is kept when it ends", async () => {
  await open("trial-running");
  expect(words()).toContain(
    "This trial is running: what it did is kept when it ends.",
  );
});

test("AC6: a cell of By task, Open trials and Open its trials lead to the trials", async () => {
  await open("verdict-winner");
  const at = (name: string) =>
    within(main())
      .getAllByRole("link", { name })
      .map((link) => link.getAttribute("href"));
  expect(at("Open trials")).toEqual([`${RUN}/trials`]);
  expect(at("Open its trials")).toEqual(
    ["high-quality", "balanced", "fast"].map((one) => `${RUN}/${one}/trials`),
  );
  const cells = [
    ...within(main())
      .getByRole("table", { name: /^Task correctness/ })
      .querySelectorAll("a"),
  ].map((link) => link.getAttribute("href"));
  expect(cells).toHaveLength(60);
  expect(cells[0]).toBe(`${RUN}/high-quality/push-opt-in/1`);
});

test("the list of trials has a cell for each, and of one configuration only its own", async () => {
  await open("trials");
  expect(
    within(main()).getAllByRole("link", { name: /trial \d$/ }),
  ).toHaveLength(180);
  cleanup();
  await open("trials-of-one");
  const links = within(main()).getAllByRole("link", { name: /trial \d$/ });
  expect(links).toHaveLength(60);
  for (const link of links)
    expect(link.getAttribute("href")).toContain(`${RUN}/balanced/`);
});

test("a configuration with a slash in its name keeps it through the address", () => {
  const address = trialAddress(
    { factory: "shop-1", suite: "checkout", run: "b-one" },
    { configuration: "models/fast", task: "export", trial: 2 },
  );
  const part = address.split("/").at(-3) ?? "";
  expect(address.split("/")).toHaveLength(8);
  expect(nameIn(decodeURIComponent(part))).toBe("models/fast");
});

test("AC10: on a phone what came of a check stands under its name, in one column", async () => {
  window.innerWidth = 390;
  await open("trial-failed");
  const table = within(main()).getByRole("table", {
    name: "Checks of the trial",
  });
  expect(within(table).getByText("Failed, exit 1 · 1m")).toBeDefined();
  expect(
    within(table).queryByRole("columnheader", { name: "Time" }),
  ).toBeNull();
  const opens = within(main()).getByRole("button", {
    name: "Close unit-tests",
  });
  opens.focus();
  expect(document.activeElement).toBe(opens);
});
