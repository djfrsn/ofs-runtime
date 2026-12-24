/** What the parts of a setting that a file sets do and say. Their look: `test/browser/next/`. */
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import {
  DeclaredField,
  DeclaredIn,
  DeclaredOptions,
  DeclaredScript,
} from "./declared.tsx";

const options = [
  { value: "ask", label: "Ask me", aside: "default", detail: "It waits." },
  {
    value: "custom",
    label: "Custom",
    detail: "Your script decides.",
    more: <DeclaredScript script="land/ours.mjs" />,
  },
];

test("the one that is set is chosen, and a click changes nothing", () => {
  render(
    <DeclaredOptions legend="First" set chosen="custom" options={options} />,
  );
  const [ask, custom] = screen.getAllByRole("radio");
  if (ask === undefined || custom === undefined) throw new Error("no options");
  fireEvent.click(ask);
  expect(ask.getAttribute("aria-checked")).toBe("false");
  expect(custom.getAttribute("aria-checked")).toBe("true");
  expect(ask.textContent).toBe("Ask me · defaultIt waits.");
  // A button in the card of an option is beside the option, never inside it.
  expect(custom.querySelector("button")).toBeNull();
  expect(screen.getByText("land/ours.mjs")).toBeDefined();
});

test("the line is said where there is one, and the field holds what is set", () => {
  const { container } = render(
    <>
      <DeclaredIn line={42} about="the tag" />
      <DeclaredIn line={undefined} about="the way" />
      <DeclaredField label="Tag" set value="shop-task" />
    </>,
  );
  expect(
    [...container.querySelectorAll(".ofs-declared-bar-words")].map(
      (words) => words.textContent,
    ),
  ).toEqual([
    "Set in factory.yaml:42, so it can't be changed here.",
    "Set in factory.yaml, so it can't be changed here.",
  ]);
  const field = screen.getByRole("textbox", { name: "Tag" });
  expect(field).toHaveProperty("value", "shop-task");
  expect(field).toHaveProperty("readOnly", true);
});
