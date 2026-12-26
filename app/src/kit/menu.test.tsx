// @module-tag ordinary
/** The kit's two menus, by keys that come faster than the page draws. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ActionMenu, type MenuAction } from "./action-menu.tsx";
import { Menu } from "./menu.tsx";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** A key where the focus is. What is due at once is done; no timer and no frame passes. */
const press = (key: string) =>
  act(async () => {
    const at = document.activeElement ?? document.body;
    // The browser makes a click of Enter on a button; the menu does so on its own items.
    if (fireEvent.keyDown(at, { key }) && key === "Enter")
      if (at instanceof HTMLButtonElement) fireEvent.click(at);
    await Promise.resolve();
  });

test("a choice is made by keys that are faster than the page's next frame", async () => {
  const onChoose = vi.fn();
  render(
    <Menu
      trigger={<button type="button">Order</button>}
      label="Order"
      value="new"
      choices={[
        { value: "new", label: "Newest" },
        { value: "old", label: "Oldest" },
        { value: "cost", label: "Most expensive" },
      ]}
      onChoose={onChoose}
    />,
  );
  act(() => screen.getByRole("button", { name: "Order" }).focus());
  await press("Enter");
  await press("m");
  await press("o");
  await press("Enter");
  expect(onChoose.mock.calls).toEqual([["cost"]]);
});

/** A control that opens the menu of what can be done with it. */
function Row(props: { readonly actions: readonly MenuAction[] }) {
  const [at, setAt] = useState<HTMLElement | null>(null);
  return (
    <>
      <button
        type="button"
        onClick={({ currentTarget }) => setAt(currentTarget)}
      >
        Move
      </button>
      <ActionMenu
        open={at !== null}
        at={at}
        label="Move"
        actions={props.actions}
        onClose={() => setAt(null)}
      />
    </>
  );
}

test("an action is done by keys that are faster than the page's next frame", async () => {
  const [up, down] = [vi.fn(), vi.fn()];
  render(
    <Row
      actions={[
        { label: "Copy up", icon: "check", onAct: up },
        { label: "Send down", icon: "check", onAct: down },
      ]}
    />,
  );
  act(() => screen.getByRole("button", { name: "Move" }).focus());
  await press("Enter");
  await press("s");
  await press("e");
  await press("Enter");
  expect(down).toHaveBeenCalledTimes(1);
  expect(up).not.toHaveBeenCalled();
});
