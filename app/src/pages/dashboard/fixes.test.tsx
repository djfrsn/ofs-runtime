/** What a card that cannot run lists, and what its rows send, in the frame over the made-up server. */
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

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`dashboard/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  server.services.addresses.go("/");
  render(<Shell services={server.services} />);
  await act(() => import("./dashboard.tsx"));
  await pass(3000);
  return server;
}

const card = (name: string) => within(screen.getByRole("region", { name }));

test("each thing a factory lacks is a row, and choosing an agent is drawn off", async () => {
  await open("what-it-lacks");
  const shop = card("storefront");
  expect(
    shop.getByText("Role editor isn't mapped to an agent on this machine"),
  ).toBeTruthy();
  expect(shop.getByText("No checkout of example-org/storefront")).toBeTruthy();
  const choose = shop.getByRole("button", { name: /^Choose agent/ });
  expect(choose.getAttribute("aria-disabled")).toBe("true");
  expect(
    card("docs-site").queryByRole("button", { name: /^Choose agent/ }),
  ).toBeNull();
});

test("a repository takes its folder from its row", async () => {
  const server = await open("what-it-lacks");
  const docs = card("docs-site");
  expect(docs.queryByLabelText(/^The folder of/)).toBeNull();
  fireEvent.click(docs.getByRole("button", { name: "Choose folder…" }));
  const use = docs.getByRole("button", { name: "Use folder" });
  fireEvent.click(use);
  expect(server.sent).toEqual([]);
  fireEvent.change(docs.getByLabelText("The folder of example-org/docs-site"), {
    target: { value: " ~/code/docs-site " },
  });
  fireEvent.click(use);
  await pass();
  expect(server.sent).toEqual([
    [
      "/api/act/checkout",
      { repository: "example-org/docs-site", path: "~/code/docs-site" },
    ],
  ]);
});

test("a folder the server refuses is said at its field, with the command", async () => {
  await open("folder-refused");
  const docs = card("docs-site");
  fireEvent.click(docs.getByRole("button", { name: "Choose folder…" }));
  fireEvent.change(docs.getByLabelText("The folder of example-org/docs-site"), {
    target: { value: "~/code/elsewhere" },
  });
  fireEvent.click(docs.getByRole("button", { name: "Use folder" }));
  await pass();
  expect(
    docs.getByText("~/code/elsewhere is not a git work tree"),
  ).toBeTruthy();
  expect(
    docs.getByText("ofs checkout example-org/docs-site '~/code/elsewhere'"),
  ).toBeTruthy();
});

test("a control room that may not act sends nothing and gives the command", async () => {
  // This state's server has no acting routes: the page then acts as nobody.
  const server = await open("cannot-run");
  expect(server.sent).toEqual([]);
  expect(screen.queryByRole("button", { name: "Choose folder…" })).toBeNull();
});
