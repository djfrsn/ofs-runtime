// @vitest-environment node
import { expect, test } from "vitest";
import { z } from "zod";
import "./no-eval.ts";

test("zod parses without compiling, so the page never asks for eval", () => {
  expect(z.config().jitless).toBe(true);
});
