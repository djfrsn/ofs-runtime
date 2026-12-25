/** The highlighter itself; what a diff makes of its pieces is in `change.test.tsx`. */
import { expect, test, vi } from "vitest";
import { highlight } from "./highlighter.ts";

test("a line is read to its end however long it takes, so the lines after it have their own colours", () => {
  // Every look at the clock is a minute later: a machine as slow as can be.
  let now = 0;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => {
    now += 60_000;
    return now;
  });
  try {
    const [comment, code] =
      highlight(["// why", 'const a = "1";'], "typescript") ?? [];
    expect(comment).toMatchObject([{ text: "// why", token: "comment" }]);
    expect(code?.map(({ token }) => token)).not.toContain("comment");
    expect(code).toContainEqual(
      expect.objectContaining({ text: '"1"', token: "string" }),
    );
  } finally {
    clock.mockRestore();
  }
});
