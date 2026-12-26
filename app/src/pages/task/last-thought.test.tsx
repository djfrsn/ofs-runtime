// @module-tag ordinary
/**
 * A stage that runs quotes the last thought of its agent, in the opened stage of the timeline and in
 * the summary of its page: which thought it is, the way to it in the conversation, and what stands
 * there without one and at the end. The time is made up. That it is two lines high and moves
 * nothing: `test/browser/next/task-last-thought.test.ts`.
 */
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { TaskDetailView } from "../../../../src/ui/server/api-types.ts";
import type { ConversationTurnView } from "../../../../src/ui/server/api/conversation-types.ts";
import { seededServer } from "../../shell/seed.ts";
import { delivered } from "./seed-course-parts.ts";
import { callOf, InSight, openLive, thought, turnOf } from "./talk.testing.tsx";

type Entry = ConversationTurnView["entries"][number];

const scrolled = vi.fn<() => void>();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver", InSight);
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(scrolled);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const PLACES = ["on the timeline", "at work"] as const;
const TASK = "/api/task/t-depth2";
const OUTCOME = "The settings page has the toggle.";

const live = (
  newest: string,
  more: { readonly endedAt?: string; readonly of?: number } = {},
): Entry => ({
  type: "thinking",
  at: "2026-01-15T10:00:10.000Z",
  newest,
  ...more,
});
const ended = { endedAt: "2026-01-15T10:00:12.000Z" };
const read = callOf(1, { kind: "read", title: "Read src/a.ts" });

const never = (): never => {
  throw new Error("the made-up task has no such visit");
};

const quote = () =>
  document.querySelector<HTMLAnchorElement>(".ofs-last-thought");
const words = () =>
  quote()?.querySelector(".ofs-last-thought-words")?.textContent;
/** That the conversation is open at the newest thought. */
const there = () => {
  const row = document.activeElement;
  expect(row?.className).toBe("ofs-thought");
  expect(row?.textContent).toContain("Newest");
  expect(row?.closest(".ofs-talk-area")).toBeTruthy();
};
/** The block or the card the quote stands in. */
const around = () =>
  document.querySelector(".ofs-summary, .ofs-block:has(.ofs-block-by)");

test.each(PLACES)(
  "%s: the newest thought with words is quoted, and a newer one takes its place in the same link (AC1, AC5)",
  async (place) => {
    let now = turnOf([live("The **first** thought.", ended), read], true);
    const { tell } = await openLive(() => now, place);
    expect(words()).toBe("The first thought.");
    const link = quote();
    // Before its first words the next one is not quoted.
    now = turnOf([...now.entries, live("")], true);
    await tell();
    expect(words()).toBe("The first thought.");
    now = turnOf([...now.entries.slice(0, 2), live("A newer one")], true);
    await tell();
    expect(words()).toBe("A newer one");
    expect(quote()).toBe(link);
    expect(link?.textContent).toMatch(
      /^Last thought, opens the conversation there: /,
    );
  },
);

test.each(PLACES)(
  "%s: between two turns the thought is read from the record (AC1)",
  async (place) => {
    let now = turnOf([read, live("The whole")], true);
    const { tell } = await openLive(() => now, place);
    now = turnOf([read, thought(90)]);
    await tell();
    expect(words()).toBe("The whole of it");
  },
);

/** The made-up server's own answer about the task, whose fourth visit runs. */
async function answerOfTask() {
  const reply = await seededServer("task/stage-thinks")?.services.ask(TASK);
  return (await reply?.text()) ?? "";
}

test.each(PLACES)(
  "%s: in the first turn of a visit, of which no turn and no model is recorded yet, it is quoted (AC1)",
  async (place) => {
    const answer: { task: TaskDetailView } = JSON.parse(await answerOfTask());
    const { task } = answer;
    const {
      model: _model,
      adapter: _adapter,
      attempts: _attempts,
      ...visit
    } = task.stageVisits[3] ?? never();
    task.stageVisits[3] = { ...visit, turns: 0 };
    await openLive(
      () => turnOf([live("In the first turn")], true),
      place,
      new Map([[TASK, () => new Response(JSON.stringify(answer))]]),
    );
    expect(words()).toBe("In the first turn");
  },
);

test.each([["with a pull request"], ["without one"]])(
  "a delivery %s whose agent takes a turn quotes it on the timeline (AC1)",
  async (pull) => {
    const made = delivered("t-depth2", 11);
    const { pullRequest: _pull, ...undelivered } = made.delivery ?? never();
    const visit = {
      ...made,
      n: 4,
      seq: 1,
      ...(pull === "without one" && { delivery: undelivered }),
    };
    await openLive(
      () => turnOf([live("Both sides are kept")], true),
      "on the timeline",
      new Map([
        [
          `${TASK}/course`,
          () => new Response(JSON.stringify({ visits: [visit] })),
        ],
      ]),
    );
    expect(words()).toBe("Both sides are kept");
    expect(
      quote()?.closest(".ofs-block")?.querySelector(".ofs-block-lead")
        ?.textContent,
    ).toMatch(pull === "without one" ? /^(?:Pushed|Delivering)/ : /^#/);
  },
);

test("what a helper agent thought is not the stage's last thought", async () => {
  const now = turnOf(
    [live("Of the agent", ended), read, live("Of a helper", { of: 1 })],
    true,
  );
  await openLive(() => now, "at work");
  expect(words()).toBe("Of the agent");
});

test.each(PLACES)(
  "%s: a press opens the conversation there at that thought, which has the focus, and does so again (AC2)",
  async (place) => {
    const now = turnOf([live("The first", ended), read, live("Newest")], true);
    const { tell } = await openLive(() => now, place);
    const inPlace = place === "on the timeline";
    expect(quote()?.getAttribute("href")).toMatch(
      inPlace
        ? /\/t-depth2\?conversation=4&thought=turn-5%2F0%2Fthought-1-1$/
        : /\?stage=4&conversation=open&thought=turn-5%2F0%2Fthought-1-1$/,
    );
    fireEvent.click(quote() ?? document.body);
    await tell();
    there();
    if (inPlace) {
      // The timeline is still there, and what the conversation shows is not said twice.
      expect(document.querySelector(".ofs-visit-main")).toBeNull();
      expect(quote()).toBeNull();
      fireEvent.click(
        screen.getByRole("button", {
          name: /: conversation of Implement, 3 turns$/,
        }),
      );
      await tell();
    }
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur();
    fireEvent.click(quote() ?? document.body);
    await tell();
    there();
  },
);

test.each(PLACES)(
  "%s: without a thought nothing is quoted (AC4)",
  async (place) => {
    const now = turnOf([read, live("")], true);
    await openLive(() => now, place);
    expect(around()).toBeTruthy();
    expect(quote()).toBeNull();
    expect(around()?.textContent).not.toMatch(/thought|thinking/i);
  },
);

test.each(PLACES)(
  "%s: at the end of the stage its outcome stands there (AC3)",
  async (place) => {
    const running = await answerOfTask();
    // The visit has its end, and its last attempt what it came to.
    const done = running.replace(
      /("attempt":3,"startedAt":"([^"]+)")\}\]/,
      `$1,"endedAt":"$2","outcome":"accepted","summary":"${OUTCOME}"}],"endedAt":"$2"`,
    );
    expect(done).not.toBe(running);
    let answer = running;
    const now = turnOf([read, live("Newest")], true);
    const { tell } = await openLive(
      () => now,
      place,
      new Map([[TASK, () => new Response(answer)]]),
    );
    const lead = () =>
      around()?.querySelector(".ofs-summary-lead, .ofs-block-lead");
    expect(words()).toBe("Newest");
    expect(lead()?.textContent ?? "").not.toContain(OUTCOME);
    answer = done;
    await tell("append");
    expect(quote()).toBeNull();
    expect(lead()?.textContent).toBe(OUTCOME);
  },
);
