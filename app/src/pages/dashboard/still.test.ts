// @module-tag ordinary
/** When a row of a list the reader is at comes, goes and waits. */
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { useStill } from "./still.ts";

afterEach(cleanup);

const rowsOf = (...ids: string[]) => ids.map((id) => ({ id }));

test("a row the reader acted on goes under the pointer once; when it is back it waits as any other", () => {
  const { result, rerender } = renderHook(({ rows }) => useStill(rows), {
    initialProps: { rows: rowsOf("a", "b") },
  });
  const shown = () => result.current.rows.map(({ id }) => id);
  act(() => result.current.hold.onPointerEnter());
  act(() => result.current.asked("a"));
  expect(shown()).toEqual(["a", "b"]);
  rerender({ rows: rowsOf("b") });
  expect(shown()).toEqual(["b"]);
  expect(result.current.waiting).toBe(0);

  // It failed again, and somebody else retries it.
  act(() => result.current.hold.onPointerLeave());
  rerender({ rows: rowsOf("a", "b") });
  act(() => result.current.hold.onPointerEnter());
  rerender({ rows: rowsOf("b") });
  expect(shown()).toEqual(["a", "b"]);
  expect(result.current.waiting).toBe(1);
});
