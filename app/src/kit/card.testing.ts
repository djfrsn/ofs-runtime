/** For the tests of what a line leaves to its card: focuses the line and reads the labelled facts. */
import { act, fireEvent } from "@testing-library/react";

/** The facts in the card under a line, by their labels; none where the line has no card. */
export function cardOf(line: Element): Record<string, string> {
  if (!(line instanceof HTMLElement)) throw new Error("no line");
  act(() => line.focus());
  // The card says that it is of this line: that of another may still be on its way out.
  const card = document.getElementById(
    line.getAttribute("aria-describedby") ?? "",
  );
  const facts = [...(card?.querySelectorAll("dl > div") ?? [])].map((fact) =>
    [...fact.children].map(({ textContent }) =>
      textContent.replaceAll(" ", " "),
    ),
  );
  fireEvent.keyDown(line, { key: "Escape" });
  act(() => line.blur());
  return Object.fromEntries(facts);
}
