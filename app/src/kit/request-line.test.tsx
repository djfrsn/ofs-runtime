/** The request as one line that opens in full, and how it closes again. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { RequestLine } from "./request-line.tsx";

afterEach(cleanup);

const draw = () => {
  render(
    <>
      <RequestLine
        label="Request"
        text={"# Search\n\nBuild the **index** at night."}
        from={{ name: "nightly", about: "issue 214" }}
      >
        <p>The whole of it.</p>
      </RequestLine>
      <button type="button">After</button>
    </>,
  );
  return screen.getByRole("button", { name: /^Request/ });
};
const whole = () => screen.queryByRole("region", { name: "The whole request" });

test("closed it is one line of the first words; a press opens all of it, and another closes it", () => {
  const line = draw();
  expect(line.textContent).toBe("Request Search Build the index at night.");
  expect(line.getAttribute("aria-expanded")).toBe("false");
  expect(whole()).toBeNull();
  fireEvent.click(line);
  expect(line.getAttribute("aria-expanded")).toBe("true");
  expect(whole()?.textContent).toBe("nightlyissue 214The whole of it.");
  expect(whole()?.tabIndex).toBe(0);
  fireEvent.click(line);
  expect(whole()).toBeNull();
});

test("Escape closes it and gives the focus back to its line", () => {
  const line = draw();
  fireEvent.click(line);
  whole()?.focus();
  fireEvent.keyDown(whole() ?? line, { key: "Escape" });
  expect(whole()).toBeNull();
  expect(document.activeElement).toBe(line);
});

test("it closes when the reader goes on to something else", () => {
  const line = draw();
  fireEvent.click(line);
  fireEvent.blur(line, { relatedTarget: whole() });
  expect(whole()).not.toBeNull();
  fireEvent.blur(line, {
    relatedTarget: screen.getByRole("button", { name: "After" }),
  });
  expect(whole()).toBeNull();
});
