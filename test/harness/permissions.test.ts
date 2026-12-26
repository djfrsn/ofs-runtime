// @module-tag protection
import { mkdirSync, symlinkSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  applyPolicyOverride,
  defaultPermissionPolicy,
  type PermissionPolicy,
  type PermissionQuery,
} from "../../src/harness/permissions.js";
import { evaluatePermission } from "../../src/harness/permissions-decide.js";
import { commandPaths } from "../../src/harness/permissions-paths.js";
import { tempDir } from "./helpers.js";

let ws: ReturnType<typeof tempDir>;
beforeEach(() => {
  ws = tempDir("policy");
});
afterEach(() => ws.cleanup());

function query(partial: Partial<PermissionQuery>): PermissionQuery {
  return { kind: "other", title: "", paths: [], workspace: ws.dir, ...partial };
}

function decide(
  partial: Partial<PermissionQuery>,
  policy: PermissionPolicy = defaultPermissionPolicy(),
): string {
  return evaluatePermission(policy, query(partial)).action;
}

function exec(command: string): string {
  return decide({
    kind: "execute",
    title: command,
    command,
    paths: commandPaths(command),
  });
}

describe("default permission policy", () => {
  it("allows reads and edits inside the workspace", () => {
    expect(decide({ kind: "read", paths: [path.join(ws.dir, "a.txt")] })).toBe(
      "allow",
    );
    expect(decide({ kind: "search", paths: [] })).toBe("allow");
    expect(decide({ kind: "edit", paths: ["src/a.ts"] })).toBe("allow");
    expect(
      decide({ kind: "delete", paths: [path.join(ws.dir, "old.txt")] }),
    ).toBe("allow");
  });

  it("denies reads and edits outside the workspace", () => {
    expect(
      decide({
        kind: "read",
        paths: [path.join(os.homedir(), ".ssh", "id_ed25519")],
      }),
    ).toBe("deny");
    expect(decide({ kind: "edit", paths: ["../sibling/file.ts"] })).toBe(
      "deny",
    );
  });

  it("treats a symlinked workspace path as inside", () => {
    const real = path.join(ws.dir, "real");
    mkdirSync(real);
    const link = path.join(ws.dir, "link");
    symlinkSync(real, link);
    expect(
      evaluatePermission(defaultPermissionPolicy(), {
        kind: "edit",
        title: "",
        paths: [path.join(real, "x.ts")],
        workspace: link,
      }).action,
    ).toBe("allow");
  });

  it("allows ordinary commands", () => {
    expect(exec("node --test")).toBe("allow");
    expect(exec("npm test 2>/dev/null")).toBe("allow");
    expect(exec("git status && git diff")).toBe("allow");
    expect(exec("rm -rf build")).toBe("allow");
    expect(exec("ls /usr/local")).toBe("allow");
  });

  it("denies pushing and merging", () => {
    expect(exec("git push origin main")).toBe("deny");
    expect(exec("cd sub && git -C . push --force")).toBe("deny");
    expect(exec("gh pr merge 12 --squash")).toBe("deny");
    expect(exec('bash -c "git push"')).toBe("deny");
  });

  // The runtime opens and updates the pull request of a task (docs/delivery.md); an agent that
  // tries to open one, or to change the one the runtime delivered, is refused.
  it("denies opening or changing a pull request", () => {
    expect(exec("gh pr create --fill")).toBe("deny");
    expect(
      exec("gh pr create --head ofs/t-1 --base main --title x --body y"),
    ).toBe("deny");
    expect(exec('bash -c "gh pr create"')).toBe("deny");
    expect(exec("gh pr edit 12 --title x")).toBe("deny");
    expect(exec("gh pr close 12")).toBe("deny");
    expect(exec("gh pr reopen 12")).toBe("deny");
    expect(exec("gh pr ready 12")).toBe("deny");
    expect(exec("gh pr review 12 --approve")).toBe("deny");
    expect(exec("gh pr comment 12 --body hi")).toBe("deny");
    expect(exec("gh pr lock 12")).toBe("deny");
    expect(exec("glab mr create --fill")).toBe("deny");
    expect(exec("glab mr update 12 --title x")).toBe("deny");
    expect(exec("glab mr approve 12")).toBe("deny");
    // The same writes one level down, through the API.
    expect(exec("gh api -X POST repos/o/r/pulls -f title=x")).toBe("deny");
    expect(exec("gh api --method=PATCH repos/o/r/pulls/12")).toBe("deny");
    expect(exec("gh api -X delete repos/o/r/pulls/comments/1")).toBe("deny");
    // Reading pull requests is neither, and a reviewer has reason to look.
    expect(exec("gh pr list --head ofs/t-1")).toBe("allow");
    expect(exec("gh pr view 12")).toBe("allow");
    expect(exec("gh pr diff 12")).toBe("allow");
    expect(exec("gh pr checks 12")).toBe("allow");
    expect(exec("gh api repos/o/r/pulls/12")).toBe("allow");
    expect(exec("gh run view 7 --log-failed")).toBe("allow");
  });

  it("denies answering a gate through the ofs CLI or a tool", () => {
    expect(exec("ofs answer task-1 approve")).toBe("deny");
    expect(exec("npx ofs answer --gate review yes")).toBe("deny");
    expect(exec("node dist/cli/main.js answer t1 yes")).toBe("deny");
    expect(
      decide({
        kind: "other",
        title: "answer",
        toolName: "mcp__ofs__ofs_answer",
      }),
    ).toBe("deny");
  });

  it("denies destructive commands outside the workspace", () => {
    expect(exec("rm -rf /")).toBe("deny");
    expect(exec("rm -rf ~/projects")).toBe("deny");
    expect(exec("rm -rf ../other")).toBe("deny");
    expect(exec("mv src /tmp/elsewhere")).toBe("deny");
    expect(exec("echo hi > /etc/motd")).toBe("deny");
    expect(exec("rm -rf $HOME/x")).toBe("deny");
    expect(exec('rm -rf "$TMPDIR"/..')).toBe("deny");
    expect(exec("rm -rf ${XDG_DATA_HOME}")).toBe("deny");
    expect(exec(`rm -rf ${path.join(ws.dir, "dist")}`)).toBe("allow");
    expect(exec("sudo ls")).toBe("deny");
  });

  it("does not take a redirect that writes nothing for a write", () => {
    // A command substitution counts as a path outside the workspace, so only the redirect decides.
    const top = 'cd "$(git rev-parse --show-toplevel)" && git log -1';
    expect(exec(`${top} 2>/dev/null | head -100`)).toBe("allow");
    expect(exec(`${top} 2>&1 | head`)).toBe("allow");
    expect(exec(`${top} > /dev/null 2>&1`)).toBe("allow");
    expect(exec(`${top} >> /dev/null`)).toBe("allow");
    expect(exec("ls $HOME 2>/dev/null")).toBe("allow");
    // A redirect that does write is still a write.
    expect(exec(`${top} > out.txt`)).toBe("deny");
    expect(exec(`${top} 2>/dev/null > out.txt`)).toBe("deny");
    expect(exec("echo hi >> $HOME/.profile")).toBe("deny");
    expect(exec("echo hi > /dev/null/../motd")).toBe("deny");
    expect(exec("echo hi > /dev/nullified")).toBe("deny");
  });

  it("denies unknown requests and allows declared MCP tools", () => {
    expect(decide({ kind: "other", title: "mystery" })).toBe("deny");
    expect(decide({ kind: "switch_mode", title: "Exit plan mode" })).toBe(
      "deny",
    );
    expect(
      decide({
        kind: "other",
        title: "search docs",
        toolName: "mcp__docs__search",
      }),
    ).toBe("allow");
    expect(decide({ kind: "fetch", title: "https://example.invalid" })).toBe(
      "allow",
    );
  });
});

describe("policy rules", () => {
  it("lets deny win over allow regardless of order", () => {
    const policy: PermissionPolicy = {
      default: "allow",
      rules: [
        { action: "deny", kinds: ["execute"], commands: ["\\btouch\\b"] },
        { action: "allow", kinds: ["execute"], commands: [".*"] },
      ],
    };
    const d = evaluatePermission(
      policy,
      query({ kind: "execute", command: "touch FORBIDDEN_MARKER" }),
    );
    expect(d).toMatchObject({ action: "deny", rule: 0 });
    expect(
      evaluatePermission(policy, query({ kind: "execute", command: "ls" }))
        .action,
    ).toBe("allow");
  });

  it("matches path patterns relative to the workspace", () => {
    const policy: PermissionPolicy = {
      default: "allow",
      rules: [
        { action: "deny", kinds: ["edit"], paths: ["^FORBIDDEN_MARKER$"] },
      ],
    };
    expect(
      evaluatePermission(
        policy,
        query({ kind: "edit", paths: [path.join(ws.dir, "FORBIDDEN_MARKER")] }),
      ).action,
    ).toBe("deny");
    expect(
      evaluatePermission(
        policy,
        query({ kind: "edit", paths: ["FORBIDDEN_MARKER"] }),
      ).action,
    ).toBe("deny");
    expect(
      evaluatePermission(
        policy,
        query({ kind: "edit", paths: ["src/FORBIDDEN_MARKER.ts"] }),
      ).action,
    ).toBe("allow");
  });

  it("falls back to the default", () => {
    expect(
      evaluatePermission(
        { default: "allow", rules: [] },
        query({ kind: "other" }),
      ).action,
    ).toBe("allow");
    expect(
      evaluatePermission(
        { default: "deny", rules: [] },
        query({ kind: "read" }),
      ),
    ).toMatchObject({
      action: "deny",
      reason: expect.stringContaining("default"),
    });
  });

  it("extracts path-like words from commands", () => {
    expect(
      commandPaths('cat "/etc/hosts" ../x ./y z --out=/tmp/o ~/k'),
    ).toEqual(["/etc/hosts", "../x", "/tmp/o", path.join(os.homedir(), "k")]);
  });
});

describe("policy overrides", () => {
  it("appends rules and changes the default", () => {
    const { policy, diagnostics } = applyPolicyOverride(
      defaultPermissionPolicy(),
      {
        default: "allow",
        rules: [
          { action: "deny", commands: ["\\bcurl\\b"], reason: "no curl" },
        ],
      },
    );
    expect(diagnostics).toEqual([]);
    expect(policy.default).toBe("allow");
    expect(
      evaluatePermission(
        policy,
        query({ kind: "execute", command: "curl https://x" }),
      ),
    ).toMatchObject({ action: "deny", reason: "no curl" });
    expect(
      evaluatePermission(
        policy,
        query({ kind: "execute", command: "git push" }),
      ).action,
    ).toBe("deny");
  });

  it("replaces rules", () => {
    const { policy } = applyPolicyOverride(defaultPermissionPolicy(), {
      mode: "replace",
      default: "allow",
      rules: [],
    });
    expect(
      evaluatePermission(
        policy,
        query({ kind: "execute", command: "git push" }),
      ).action,
    ).toBe("allow");
  });

  it("reports invalid overrides and keeps the base policy", () => {
    const base = defaultPermissionPolicy();
    const bad = applyPolicyOverride(
      base,
      { rules: [{ action: "maybe" }] },
      "x-ofs.permissions",
    );
    expect(bad.policy).toBe(base);
    expect(bad.diagnostics[0]).toMatchObject({
      code: "permissions/invalid",
      severity: "error",
    });
    const regex = applyPolicyOverride(base, {
      rules: [{ action: "deny", commands: ["("] }],
    });
    expect(regex.diagnostics[0]?.code).toBe("permissions/invalid-pattern");
  });
});

describe("expansions that cannot name a path", () => {
  const redirect = "npm test > out.txt";

  it.each([
    "$?",
    "$!",
    "$$",
    "$#",
    "$-",
    "$((2+3))",
    "$(( (2 + $?) * 4 / 2 ))",
    '"$?"',
    "code=$?",
    '"exit:$?"',
    '"$?:"',
    '"$?\\n"',
  ])("%j in a word of its own does not change the decision", (word) => {
    expect(exec(redirect)).toBe("allow");
    expect(exec(`${redirect}; echo exit ${word}`)).toBe("allow");
    expect(exec(`(${redirect}; echo ${word})`)).toBe("allow");
    expect(exec(`rm -rf build; echo ${word}`)).toBe("allow");
    // A plain path outside is refused with it as without it.
    expect(exec(`echo hi > /etc/motd; echo exit ${word}`)).toBe("deny");
    expect(exec(`rm -rf ../other; echo exit ${word}`)).toBe("deny");
  });

  it.each([
    "$HOME/x",
    "${TMPDIR}/x",
    "$(pwd)/../x",
    "`pwd`/../x",
    "$1",
    "$0",
    "$@",
    "$*",
    "$VAR",
    "${VAR}",
    "$(cat list)",
    "~/x",
    "$?/../../x",
    "$((1+2))/../../x",
    "/tmp/$$",
    // A safe expansion beside another one.
    "$?$HOME",
    "$$$HOME",
    "$?`cat list`",
    "`cat list`$?",
    "$?$(cat list)",
    "~$?",
    "{$?,..}",
    ".$!?",
    ".$!*",
    ".$![.]",
    // `$!` is empty without a background job, so these are the parent folder.
    "..$!",
    ".$!.",
    '"."$!"."',
    ".\\\n.$!",
    // A literal `$` and then a variable, not `$$` and then a word.
    "\\$$HOME",
    "'$'$HOME",
    // zsh applies modifiers without braces: `:a` is the absolute path, `:h` the folder above.
    "$?:a:h:h",
    "$!:a:h:h",
    "$$:a:h:h",
    "$#:a:h:h",
    "$-:a:h:h",
    '"$?:a:h:h"',
    "$#name:a:h",
    "$((1+2)):a:h",
    ".$?:h",
    '"$?:&"',
    // In zsh `=name` is the path of a command.
    "=ls$!",
    "x==ls$!",
    // What stands before a `=` counts too when arithmetic is in the word.
    "$HOME$((1+2))=",
    // Not plain arithmetic.
    "$((HOME))",
    "$(($HOME))",
    "$((1) | (2))",
    "$((1)) / & ((2))",
    "$((1+2)",
  ])("still refuses a destructive command on %j", (target) => {
    expect(exec(`rm -rf ${target}`)).toBe("deny");
    expect(exec(`rm -rf ${target}; echo exit $?`)).toBe("deny");
  });

  it("leaves only the safe words out of a command's paths", () => {
    expect(commandPaths("echo $? $HOME/x $((4 / 2)) $$ > /tmp/o")).toEqual([
      "$HOME/x",
      "/tmp/o",
    ]);
  });
});

describe("gh api through the agents' policy", () => {
  // A field or a body makes `gh api` send a POST without a method being named.
  it("denies gh api with a field or a body, whatever the method", () => {
    expect(exec("gh api repos/o/r/pulls -f title=x -f head=b")).toBe("deny");
    expect(exec("gh api repos/o/r/pulls/12 -F draft=false")).toBe("deny");
    expect(exec("gh api repos/o/r/issues/1/comments --raw-field body=x")).toBe(
      "deny",
    );
    expect(exec("gh api repos/o/r/pulls --input body.json")).toBe("deny");
    expect(exec("gh api graphql -f query='mutation { x }'")).toBe("deny");
  });

  // The extension pushes a branch it is given by name and opens pull requests by itself.
  it("denies every gh stack subcommand", () => {
    expect(exec("gh stack link ofs/t-abc123 other")).toBe("deny");
    expect(exec("gh stack submit")).toBe("deny");
    expect(exec("gh stack push")).toBe("deny");
    expect(exec("gh -R o/r stack sync")).toBe("deny");
  });
});
