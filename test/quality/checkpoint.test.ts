import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkpointScope } from "../../quality/checkpoint-scope.ts";
import { copyRepo } from "../helpers/repo-template.js";
import { git } from "../helpers/delivery.js";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();

function workspace() {
  const repo = copyRepo(temp("checkpoint"), {
    "docs/start.md": "old",
    "src/runtime.ts": "old",
    "ui/src/app.ts": "old",
    "app/src/app.ts": "old",
  });
  return { repo, base: git(repo, "rev-parse", "HEAD") };
}

describe("the implementation checkpoint", () => {
  it("sees earlier commits, untracked files, unstaged edits and the deleted side of a staged rename", () => {
    const { repo, base } = workspace();
    const scope = () => checkpointScope(repo, base);
    expect(scope()).toBe("both");
    writeFileSync(join(repo, "docs/start.md"), "new");
    expect(scope()).toBe("docs");
    git(repo, "commit", "-am", "docs");
    expect(scope()).toBe("docs");
    git(repo, "mv", "src/runtime.ts", "docs/moved.md");
    expect(scope()).toBe("both");
    git(repo, "mv", "docs/moved.md", "src/runtime.ts");
    writeFileSync(join(repo, "package-lock.json"), "new");
    expect(scope()).toBe("both");
  });
  it("limits isolated edits and broadens unknown or shared changes", () => {
    const { repo, base } = workspace();
    writeFileSync(join(repo, "src/runtime.ts"), "new");
    expect(checkpointScope(repo, base)).toBe("runtime");
    expect(checkpointScope(repo, undefined)).toBe("both");
    expect(checkpointScope(repo, "0".repeat(40))).toBe("both");
    expect(checkpointScope(repo, "--help")).toBe("both");
    writeFileSync(join(repo, "src/runtime.ts"), "old");
    writeFileSync(join(repo, "ui/src/app.ts"), "new");
    expect(checkpointScope(repo, base)).toBe("ui");
    writeFileSync(join(repo, "app/src/app.ts"), "new");
    expect(checkpointScope(repo, base)).toBe("both");
    writeFileSync(join(repo, "ui/src/app.ts"), "old");
    expect(checkpointScope(repo, base)).toBe("app");
    mkdirSync(join(repo, "src/ui"));
    writeFileSync(join(repo, "src/ui/api.ts"), "new");
    expect(checkpointScope(repo, base)).toBe("both");
  });
});
