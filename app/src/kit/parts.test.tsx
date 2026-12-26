/**
 * What the other parts do and say, without a browser: pills, tooltip, popover, dialog, toast, card,
 * the states of data and the command. Their look and motion: `test/browser/next/controls.test.ts`.
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expect, onTestFinished, test, vi } from "vitest";
import { Button } from "./button.tsx";
import { Card, Divider, Section } from "./card.tsx";
import { Command } from "./command.tsx";
import {
  Empty,
  ErrorNotice,
  InPlace,
  Loading,
  READY,
  Stale,
  Unavailable,
} from "./data-state.tsx";
import { Dialog, DialogClose, Popover } from "./overlay.tsx";
import { Tile, tintOf } from "./icon.tsx";
import { Badge, Chip, CountPill, SourcePill, StatusPill } from "./pill.tsx";
import { StateWord } from "./state-word.tsx";
import { ToastProvider, useToast } from "./toast.tsx";
import { Tooltip } from "./tooltip.tsx";

test.each([
  ["ok", "Passed"],
  ["fail", "Failed"],
  ["run", "Running"],
  ["warn", "Needs a person"],
  ["merge", "Merged"],
] as const)(
  "the state %s has its word, also when it is given none",
  (state, word) => {
    const page = render(<StatusPill state={state} />);
    expect(page.container.textContent).toBe(word);
    page.rerender(<StatusPill state={state} word="  " />);
    expect(page.container.textContent).toBe(word);
    page.rerender(<StatusPill state={state} word="Another" />);
    expect(page.container.textContent).toBe("Another");
  },
);

test("only a live run beats", () => {
  const page = render(<StatusPill state="run" />);
  const live = () => page.container.querySelector(".kit-live");
  expect(live()).toBeNull();
  page.rerender(<StatusPill state="run" live />);
  expect(live()).not.toBeNull();
  page.rerender(<StatusPill state="fail" live />);
  expect(live()).toBeNull();
});

test("a tone has the mark of its state, and only one that is pending beats", () => {
  const tones = ["neutral", "good", "warning", "bad", "pending"] as const;
  const { container } = render(
    tones.map((tone) => <StateWord key={tone} tone={tone} word="" live />),
  );
  const marks = [...container.querySelectorAll(".kit-mark")];
  expect(marks.map((mark) => mark.getAttribute("data-state"))).toEqual([
    "none",
    "ok",
    "warn",
    "fail",
    "run",
  ]);
  expect(marks.map((mark) => mark.classList.contains("kit-live"))).toEqual([
    false,
    false,
    false,
    false,
    true,
  ]);
  expect(container.textContent).toBe(tones.join(""));
});

test("a part without its data says so in one line, with the mark of a run while it loads", () => {
  const page = render(<InPlace state={{ kind: "loading" }} empty="None" />);
  expect(page.container.textContent).toBe("Loading");
  expect(page.container.querySelector(".kit-live")).not.toBeNull();
  page.rerender(
    <InPlace state={{ kind: "error", message: "No store" }} empty="None" />,
  );
  expect(page.container.textContent).toBe("ErrorNo store");
  expect(page.container.querySelector(".kit-live")).toBeNull();
  page.rerender(<InPlace state={READY} empty="None" />);
  expect(page.container.textContent).toBe("None");
});

test("a count says of what, and a source that it is one", () => {
  const { container } = render(
    <>
      <CountPill count={1204} label="tasks" />, <SourcePill source="GitHub" />,{" "}
      <Badge text="Draft" />
    </>,
  );
  expect(container.textContent).toBe("1,204 tasks, From GitHub, Draft");
});

test("a tooltip is shown on focus, describes its control, and Escape hides it", async () => {
  render(
    <Tooltip text="Starts a new turn">
      <Button>Retry</Button>
    </Tooltip>,
  );
  const button = screen.getByRole("button", { name: "Retry" });
  expect(screen.queryByRole("tooltip")).toBeNull();
  act(() => button.focus());
  const tip = await screen.findByRole("tooltip");
  expect(tip.textContent).toBe("Starts a new turn");
  expect(button.getAttribute("aria-describedby")).toBe(tip.id);
  fireEvent.keyDown(button, { key: "Escape" });
  await expect.poll(() => screen.queryByRole("tooltip")).toBeNull();
});

test("a tooltip that stays is shown by a press and is still shown after it", async () => {
  render(
    <Tooltip text="Tasks that ended in the range" stays>
      <Button>About tasks finished</Button>
    </Tooltip>,
  );
  const button = screen.getByRole("button", { name: "About tasks finished" });
  expect(screen.queryByRole("tooltip")).toBeNull();
  fireEvent.click(button);
  const tip = await screen.findByRole("tooltip");
  expect(tip.textContent).toBe("Tasks that ended in the range");
  fireEvent.click(button);
  expect(screen.getByRole("tooltip")).toBe(tip);
  fireEvent.keyDown(button, { key: "Escape" });
  await expect.poll(() => screen.queryByRole("tooltip")).toBeNull();
});

test("a tooltip without a text is only its control", () => {
  render(
    <Tooltip text=" " open>
      <Button>Retry</Button>
    </Tooltip>,
  );
  expect(screen.queryByRole("tooltip")).toBeNull();
  expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
});

test("a popover opens and Escape closes it", async () => {
  render(
    <Popover trigger={<Button>Filter</Button>} title="Filter the tasks">
      Its content
    </Popover>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Filter" }));
  const popup = await screen.findByRole("dialog", { name: "Filter the tasks" });
  expect(popup.textContent).toContain("Its content");
  fireEvent.keyDown(popup, { key: "Escape" });
  await expect.poll(() => screen.queryByRole("dialog")).toBeNull();
});

/** Its button is hidden while the dialog is open, and found again once that is closed. */
async function openDialog() {
  fireEvent.click(await screen.findByRole("button", { name: "Cancel…" }));
  return screen.findByRole("dialog", { name: "Cancel this task?" });
}

const closed = () => expect.poll(() => screen.queryByRole("dialog")).toBeNull();

test("a dialog closes by its button after what the button does, by its cross and by Escape", async () => {
  const cancel = vi.fn<() => void>();
  render(
    <Dialog
      trigger={<Button>Cancel…</Button>}
      title="Cancel this task?"
      description="Its work so far is kept."
      actions={
        <DialogClose>
          <Button look="primary" onClick={cancel}>
            Cancel the task
          </Button>
        </DialogClose>
      }
    />,
  );
  const first = await openDialog();
  expect(first.textContent).toContain("Its work so far is kept.");
  fireEvent.click(within(first).getByText("Cancel the task"));
  await closed();
  expect(cancel).toHaveBeenCalledOnce();
  const second = await openDialog();
  fireEvent.click(within(second).getByRole("button", { name: "Close" }));
  await closed();
  fireEvent.keyDown(await openDialog(), { key: "Escape" });
  await closed();
  expect(cancel).toHaveBeenCalledOnce();
});

function Shows() {
  const show = useToast();
  return (
    <>
      <Button
        onClick={() =>
          show({ state: "fail", title: "The push", description: "Refused." })
        }
      >
        Push
      </Button>
      <Button
        onClick={() => show({ state: "ok", word: "Saved", title: "The plan" })}
      >
        Save
      </Button>
    </>
  );
}

test("a toast has the word of its state, and is closed", async () => {
  render(
    <ToastProvider>
      <Shows />
    </ToastProvider>,
  );
  const region = screen.getByRole("region", { name: "Notifications" });
  fireEvent.click(screen.getByRole("button", { name: "Push" }));
  expect(await within(region).findByText("The push")).toBeTruthy();
  expect(within(region).getByText("Failed")).toBeTruthy();
  expect(within(region).getByText("Refused.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await within(region).findByText("Saved")).toBeTruthy();
  // The newest is first, so the others keep their place under it.
  const [newest] = within(region).getAllByRole("button", { name: "Close" });
  if (newest === undefined) throw new Error("no toast has a close button");
  fireEvent.click(newest);
  await expect.poll(() => within(region).queryByText("The plan")).toBeNull();
  expect(within(region).getByText("The push")).toBeTruthy();
});

function ShowsEach() {
  const show = useToast();
  return (
    <Button
      onClick={() => {
        for (const state of ["ok", "fail", "run", "warn", "merge"] as const)
          show({ state, title: state });
      }}
    >
      All
    </Button>
  );
}

test("a toast has the mark of its state", async () => {
  render(
    <ToastProvider>
      <ShowsEach />
    </ToastProvider>,
  );
  const region = screen.getByRole("region", { name: "Notifications" });
  fireEvent.click(screen.getByRole("button", { name: "All" }));
  await within(region).findByText("merge");
  const toasts = [...region.querySelectorAll(".kit-toast")];
  expect(
    toasts.map((toast) => [
      toast.querySelector(".kit-toast-title")?.textContent,
      toast.querySelector(".kit-mark")?.getAttribute("data-state"),
    ]),
  ).toEqual(
    ["merge", "warn", "run", "fail", "ok"].map((state) => [state, state]),
  );
});

function ShowsAgain() {
  const show = useToast();
  return (
    <>
      <Button
        onClick={() =>
          show({
            id: "push",
            state: "run",
            word: " ",
            title: "The push",
            description: "It takes a minute.",
            timeout: 0,
          })
        }
      >
        Push
      </Button>
      <Button
        onClick={() => show({ id: "push", state: "ok", title: "Pushed" })}
      >
        End
      </Button>
    </>
  );
}

test("a toast with the id of another replaces it whole, and an empty word is the state's", async () => {
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());
  render(
    <ToastProvider>
      <ShowsAgain />
    </ToastProvider>,
  );
  const region = screen.getByRole("region", { name: "Notifications" });
  const toast = () => region.querySelector(".kit-toast-text")?.textContent;
  fireEvent.click(screen.getByRole("button", { name: "Push" }));
  await pass(10_000);
  expect(toast()).toBe("The pushRunningIt takes a minute.");
  expect(region.querySelector(".kit-live")).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "End" }));
  await pass(100);
  expect(toast()).toBe("PushedPassed");
  expect(region.querySelector(".kit-live")).toBeNull();
  // The first was to stay; the second goes by itself.
  await pass(10_000);
  expect(toast()).toBeUndefined();
});

test("a section is named by its heading, at the depth it is given", () => {
  render(
    <Card>
      <Section title="Checks" level={3} action={<Button>Add</Button>}>
        Two ran.
        <Divider />
      </Section>
    </Card>,
  );
  const section = screen.getByRole("region", { name: "Checks" });
  expect(within(section).getByRole("heading", { level: 3 })).toBeTruthy();
  expect(within(section).getByRole("button", { name: "Add" })).toBeTruthy();
  expect(within(section).getByRole("separator")).toBeTruthy();
});

test("a section may have a tile before its name, which is not read, in the tint of its id", () => {
  const tint = tintOf("storefront-00000001");
  render(
    <Section
      title="storefront"
      level={3}
      look="thing"
      before={<Tile icon="factory" tint={tint} />}
      under="one repository"
      foot="Last of all"
      footLook="sentence"
    />,
  );
  const section = screen.getByRole("region", { name: "storefront" });
  expect(section.lastElementChild?.className).toBe("kit-section-foot");
  expect(section.lastElementChild?.getAttribute("data-look")).toBe("sentence");
  expect(section.lastElementChild?.textContent).toBe("Last of all");
  const tile = section.querySelector(".kit-section-lead > .kit-tile");
  expect(tile?.getAttribute("aria-hidden")).toBe("true");
  expect(tile?.getAttribute("data-tint")).toBe(String(tint));
  expect(tile?.nextElementSibling?.textContent).toBe(
    "storefrontone repository",
  );
  // The same id has the same tint each time, and every id one of the six.
  expect(tintOf("storefront-00000001")).toBe(tint);
  const tints = Array.from({ length: 200 }, (_, at) => tintOf(`factory-${at}`));
  expect(new Set(tints)).toEqual(new Set([1, 2, 3, 4, 5, 6]));
});

test("a pill may have its word alone, where the mark of the state stands elsewhere", () => {
  const { container } = render(
    <>
      <StatusPill bare state="held" word="Held" detail="why" />
      <Chip text="Manual" detail="Started by hand" />
    </>,
  );
  const pill = container.querySelector(".kit-pill");
  expect(pill?.querySelector(".kit-mark")).toBeNull();
  expect(pill?.getAttribute("data-state")).toBe("held");
  expect(pill?.textContent).toBe("Held: why");
  expect(screen.getByTitle("Started by hand").textContent).toBe("Manual");
});

test("what is loading is said, and what holds its space is not read", () => {
  render(<Loading label="Loading the tasks" sizedBy={<button>Task</button>} />);
  expect(screen.getByRole("status").textContent).toBe("Loading the tasks");
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByText("Task")).toBeTruthy();
});

test("each state of data says what is so and what comes next, with its word", () => {
  const { container } = render(
    <>
      <Empty what="No task is running." next="One starts when asked." />
      <Unavailable
        what="The plugin does not answer."
        next="Check that it is started."
      />
      <ErrorNotice
        what="The log cannot be read."
        next="Load it again."
        action={<Button>Load again</Button>}
      />
    </>,
  );
  const texts = [...container.children].map((notice) =>
    [...notice.children].map((part) => part.textContent),
  );
  expect(texts).toEqual([
    ["No task is running.", "One starts when asked."],
    ["Unavailable", "The plugin does not answer.", "Check that it is started."],
    ["Error", "The log cannot be read.", "Load it again.", "Load again"],
  ]);
  expect(screen.getByRole("alert").textContent).toContain("Error");
});

test("stale data stays, under the time it was last good", () => {
  const { container } = render(
    <Stale lastGood={new Date("2026-12-22T14:02:11Z")}>The tasks</Stale>,
  );
  expect(container.textContent).toMatch(/^StaleLast good data: .*2026/);
  expect(container.textContent).toContain("The tasks");
  expect(container.querySelector("time")?.dateTime).toBe(
    "2026-12-22T14:02:11.000Z",
  );
});

/** Lets `ms` of the fake clock pass, with what React does in it. */
const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

test("a command is copied and says so for 2 seconds after the last click", async () => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const write = vi
    .spyOn(navigator.clipboard, "writeText")
    .mockResolvedValue(undefined);
  render(<Command command="ofs watch t-12" />);
  const copy = screen.getByRole("button", { name: "Copy the command" });
  const click = async () => {
    fireEvent.click(copy);
    await pass(0);
  };
  await click();
  expect(write).toHaveBeenCalledExactlyOnceWith("ofs watch t-12");
  expect(screen.getByRole("status").textContent).toBe("Copied");
  await pass(1500);
  await click();
  await pass(1500);
  expect(screen.getByRole("button", { name: "Copied" })).toBe(copy);
  await pass(500);
  expect(screen.getByRole("button", { name: "Copy the command" })).toBe(copy);
  expect(screen.getByRole("status").textContent).toBe("");
});

test("a command that changes no longer says that it was copied", async () => {
  const write = vi
    .spyOn(navigator.clipboard, "writeText")
    .mockResolvedValue(undefined);
  onTestFinished(() => write.mockRestore());
  const page = render(<Command command="ofs watch t-12" />);
  fireEvent.click(screen.getByRole("button"));
  expect(await screen.findByRole("button", { name: "Copied" })).toBeTruthy();
  page.rerender(<Command command="ofs watch t-13" />);
  expect(screen.getByRole("button", { name: "Copy the command" })).toBeTruthy();
  expect(screen.getByRole("status").textContent).toBe("");
});

test("a command that cannot be copied says so, and what to do", async () => {
  const write = vi
    .spyOn(navigator.clipboard, "writeText")
    .mockRejectedValue(new Error("not allowed"));
  onTestFinished(() => write.mockRestore());
  render(<Command command="ofs watch t-12" />);
  fireEvent.click(screen.getByRole("button"));
  expect(
    await screen.findByRole("button", { name: "Not copied" }),
  ).toBeTruthy();
  expect(screen.getByRole("status").textContent).toContain("copy it by hand");
});
