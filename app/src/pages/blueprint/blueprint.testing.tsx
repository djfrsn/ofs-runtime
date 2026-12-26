/** The Blueprint page open in the frame over its made-up server, for its tests: what is there, and a press. */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";

export const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

export async function open(state: string) {
  const server = seededServer(`blueprint/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./blueprint.tsx"));
  await pass();
  return server;
}

export const main = () => screen.getByRole("main");
export const panel = () => within(main()).getByRole("complementary");
const drawing = () =>
  within(main()).getByRole("group", { name: /^The blueprint of/ });
export const boxes = () => [
  ...drawing().querySelectorAll<HTMLElement>("[data-id]"),
];
export function node(name: RegExp): HTMLElement {
  const found = boxes().filter((one) =>
    name.test(one.querySelector(".kit-spoken")?.textContent ?? ""),
  );
  const [one] = found;
  if (found.length !== 1 || one === undefined)
    throw new Error(`${found.length} cards are called ${name}`);
  return one;
}
export const chosen = () =>
  boxes()
    .filter((one) => one.getAttribute("aria-pressed") === "true")
    .map((one) => one.getAttribute("data-id"));
export const press = async (element: Element) => {
  fireEvent.click(element);
  await pass();
};
export const tab = async (name: string) => {
  // Base UI's tab answers to the pointer going down.
  // A tab may say how many it holds after its name.
  const one = within(panel()).getByRole("tab", {
    name: new RegExp(`^${name}( \\d+)?$`),
  });
  fireEvent.mouseDown(one);
  fireEvent.click(one);
  await pass();
};
