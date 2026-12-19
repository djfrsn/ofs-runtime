import { expect, test } from "vitest";
import { fakeFetcher, json } from "../testing/fakes.ts";
import { BUILT_IN_LIST } from "../theme/themes.ts";
import { loadThemes } from "./themes.ts";

const SERVED = {
  themes: [
    { id: "default", label: "Default" },
    { id: "terminal", label: "Terminal" },
    { id: "soft", label: "Soft" },
    { id: "custom", label: "Mine" },
  ],
  default: "custom",
};

test("reads the server's themes, the person's own included", async () => {
  const fetcher = fakeFetcher(new Map([["/api/themes", json(SERVED)]]));
  expect(await loadThemes(fetcher)).toEqual(SERVED);
  expect(fetcher.asked).toEqual(["/api/themes"]);
});

test("falls back to the built-in themes when the request fails or the answer is not a list", async () => {
  expect(await loadThemes(fakeFetcher(new Map()))).toBe(BUILT_IN_LIST);
  const odd = fakeFetcher(
    new Map([["/api/themes", json({ themes: [{ id: "x" }], default: 1 })]]),
  );
  expect(await loadThemes(odd)).toBe(BUILT_IN_LIST);
});
