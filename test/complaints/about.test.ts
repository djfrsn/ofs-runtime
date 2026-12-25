/** What a complaint is about, and which complaints are therefore one group (docs/complaints.md). */
import { describe, expect, it } from "vitest";
import { aboutKey, aboutOf } from "../../src/complaints/about.js";

const about = (what: string, how = "Run it again.") => aboutOf({ what, how });
const same = (a: string, b: string) =>
  aboutKey(about(a)) === aboutKey(about(b));

describe("what a complaint is about", () => {
  it("is the test file, the named test, the file or the command it names", () => {
    expect(about("test/cart.test.ts:12 fails 1 time in 5")).toEqual({
      kind: "file",
      name: "test/cart.test.ts",
    });
    expect(
      about("`docs/api.md` says to run ./test/cart.test.ts alone").name,
    ).toBe("test/cart.test.ts");
    expect(about('The test "adds an item" fails')).toEqual({
      kind: "test",
      name: "adds an item",
    });
    expect(about("docs/api.md is out of date.")).toEqual({
      kind: "file",
      name: "docs/api.md",
    });
    expect(
      about("`ofs exec --weight 2 -- npm run lint` takes 9 minutes"),
    ).toEqual({ kind: "command", name: "npm run lint" });
    expect(about("The test `npm test` fails").kind).toBe("command");
  });

  it("takes a file from how to see it again, and no command", () => {
    expect(about("One test is flaky", "npx vitest run a/b.spec.ts").name).toBe(
      "a/b.spec.ts",
    );
    expect(about("One test is flaky", "`npm test` 5 times").kind).toBe("text");
  });

  it("names no folder of a machine", () => {
    expect(
      about("/home/a/.ofs/factories/f-1/workspaces/t-abc123/web/x.ts is odd")
        .name,
    ).toBe("web/x.ts");
    expect(about("/opt/tools/run.sh hangs").name).toBe("run.sh");
    expect(about("C:\\tools\\run.ps1 hangs").name).toBe("run.ps1");
  });

  it("takes no version, abbreviation or address for a file", () => {
    for (const text of [
      "Node v24.1 is slow, e.g. at the start",
      "https://example.test/a.html is gone",
    ])
      expect(about(text).kind, text).toBe("text");
  });

  it("is one thing whatever the numbers, and another for another file", () => {
    expect(
      same("The cart test fails 1 in 5", "the cart test fails 3 in 20"),
    ).toBe(true);
    expect(same("`npm test -- 5` hangs", "It hangs: `npm test -- 7`")).toBe(
      true,
    );
    expect(same("a.test.ts is flaky", "b.test.ts is flaky")).toBe(false);
  });
});
