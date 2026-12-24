/**
 * A shell command in colours: that they come after the text and change no word of it, that only the
 * command of a line has them, and that a hidden one asks for no highlighter.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { OpeningRows } from "./metric-table.tsx";
import { ShellText } from "./syntax-text.tsx";
import { AllowedLine, DeniedCard } from "./visit-card.tsx";

afterEach(cleanup);

const tokens = () =>
  [...document.querySelectorAll("[data-token]")].map(
    (piece) => piece.textContent,
  );

const coloured = () =>
  waitFor(() => expect(tokens().length).toBeGreaterThan(0));

/** The highlighter is here, and what waited for it had its turn. */
const settle = () =>
  act(async () => {
    await import("./highlighter.ts");
    await new Promise((done) => {
      setTimeout(done, 50);
    });
  });

const ROW = {
  id: "git push",
  name: "git push",
  count: "Denied 2",
  within: "In 1 task",
  lines: ['git push "origin"', 'Write "a.yaml"'],
  commands: ['git push "origin"'],
};

// First, while no test has loaded the highlighter: later it is there at once.
test("rows that open: all shut at first, and only a command is coloured, once its row is open", async () => {
  render(
    <OpeningRows head={["Kind", "Denied", "In"]} rows={[ROW]} empty="None" />,
  );
  const row = screen.getByRole("button", { expanded: false });
  await settle();
  expect(tokens()).toEqual([]);
  fireEvent.click(row);
  await coloured();
  expect(tokens()).toContain('"origin"');
  expect(tokens()).not.toContain('"a.yaml"');
  expect(
    [...document.querySelectorAll("li li")].map((line) => line.textContent),
  ).toEqual(ROW.lines);
});

test("a command of several lines keeps every word and every break", async () => {
  const text = 'git commit -m "one\ntwo" && echo $HOME\n';
  const { container } = render(<ShellText text={text} />);
  expect(container.textContent).toBe(text);
  await coloured();
  expect(container.textContent).toBe(text);
});

test("of a request the command is coloured, and the tool before it is not", async () => {
  const command = 'npm install "x"';
  render(
    <>
      <DeniedCard what={`bash: ${command}`} command={command} at="09:46" />
      <AllowedLine what='Write: "x"' at="09:47" />
      <AllowedLine what='Read "x"' command="ls" at="09:48" />
    </>,
  );
  await coloured();
  expect(
    [...document.querySelectorAll("code")].map((code) => code.textContent),
  ).toEqual([`bash: ${command}`, 'Write: "x"', 'Read "x"']);
  expect(document.querySelectorAll(".kit-syntax")).toHaveLength(1);
  expect(document.querySelector(".kit-syntax")?.textContent).toBe(command);
});
