/**
 * `ofs validate` on `x-ofs.taskTag` (docs/delivery.md): whatever is wrong with the tag, the one
 * diagnostic of its own says what a tag may hold.
 */
import { afterEach, describe, expect, it } from "vitest";
import { validateFactory } from "../../src/load/index.js";
import { Fixture } from "../helpers/fixture.js";
import { F } from "./rule-cases/support.js";

const made: Fixture[] = [];
afterEach(() => made.splice(0).forEach((f) => f.cleanup()));

describe("x-ofs.taskTag", () => {
  it.each(["", "acme task", "acme:task", "acme_task", "acme-task\n", 7, null])(
    "is refused as %j",
    async (tag) => {
      const f = Fixture.copy("full");
      made.push(f);
      f.set(F, ["x-ofs", "taskTag"], tag);
      const { diagnostics } = await validateFactory(f.root);
      expect(diagnostics).toMatchObject([
        {
          code: "x-ofs/invalid-task-tag",
          severity: "error",
          file: F,
          pointer: "/x-ofs/taskTag",
        },
      ]);
      expect(diagnostics[0]?.message).toContain(
        `x-ofs.taskTag is ${JSON.stringify(tag)}: a tag holds letters, digits and hyphens only`,
      );
    },
  );
});
