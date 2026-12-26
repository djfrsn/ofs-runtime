// @module-tag ordinary
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { NowCard, NowLine, type NowWords } from "./now.tsx";
import { Reader, StartChip } from "./start-mark.tsx";

afterEach(cleanup);

const CHECKS: NowWords = {
  tone: "run",
  icon: "checks",
  state: "Checks running",
  time: "2m",
  now: "browser",
  count: { done: 2, of: 3 },
  who: { text: "Implementer · Opus 5.6", adapter: "claude-code" },
};

test("a card reads as three lines: the state and its time, what happens, and who does it", () => {
  const { container } = render(<NowCard words={CHECKS} />);
  expect(container.textContent).toBe(
    "Checks running 2m browser 2/32 of 3 done Implementer · Opus 5.6",
  );
  expect(container.querySelector("[data-now=checks]")).not.toBeNull();
  expect(container.querySelector("[data-mark=claude]")).not.toBeNull();
  expect(
    [...container.querySelectorAll("[data-part]")].map((part) =>
      part.getAttribute("data-part"),
    ),
  ).toEqual(["done", "done", "now"]);
});

test("AC6: under the everyday name of a model its id is in sight", () => {
  const { container } = render(
    <NowCard
      words={{
        ...CHECKS,
        who: { text: "Implementer · Opus 5.6", model: "claude-opus-5-6" },
      }}
    />,
  );
  expect(container.textContent).toMatch(
    /Implementer · Opus 5\.6 claude-opus-5-6$/,
  );
});

test("a line of a row that is not known is not drawn", () => {
  const { container } = render(
    <NowCard words={{ tone: "quiet", icon: "queued", state: "Queued" }} />,
  );
  expect(container.textContent?.trim()).toBe("Queued");
  expect(container.querySelector(".ofs-now-what, .ofs-now-who")).toBeNull();
});

test("on a line it has the same words but for who does it", () => {
  const { container } = render(<NowLine words={CHECKS} />);
  expect(container.textContent).toBe(
    "Checks running browser 2/32 of 3 done 2m",
  );
});

test("many checks are a ring of a few parts, and the figures are the real ones", () => {
  const { container } = render(
    <NowCard words={{ ...CHECKS, count: { done: 120, of: 240 } }} />,
  );
  expect(container.querySelectorAll("[data-part]")).toHaveLength(12);
  expect(container.querySelectorAll("[data-part=done]")).toHaveLength(6);
  expect(container.textContent).toContain("120 of 240 done");
});

test("who started a thing is a mark and a name, and the reader is called You", () => {
  const sam = {
    kind: "person",
    name: "sam",
    detail: "Started by sam",
  } as const;
  const chip = (reader?: string) => (
    <Reader value={reader}>
      <StartChip start={sam} />
    </Reader>
  );
  const { rerender } = render(chip("sam"));
  expect(screen.getByTitle("Started by sam").textContent).toBe("Person: You");
  rerender(chip("alex"));
  const shown = screen.getByTitle("Started by sam");
  expect(shown.textContent).toBe("Person: sam");
  expect(shown.querySelector("[data-start=person]")).not.toBeNull();
});
