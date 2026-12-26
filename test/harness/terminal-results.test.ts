// @module-tag data
/**
 * What a command wrote and how it ended, from the `_meta` of its call's reports (docs/harness.md,
 * "What came back"). The reports have the shape of those of live turns of `codex-acp` 2.16.1, with
 * short ids and made-up paths and texts.
 */
import type { SessionUpdate, ToolCallUpdate } from "@agentclientprotocol/sdk";
import { describe, expect, it } from "vitest";
import {
  call,
  callsIn,
  CWD,
  MemorySink,
  played,
  textOf,
} from "./conversation-kit.js";

const TERMINAL = { terminal_id: "exec-1" };
const wrote = (data: string) => ({
  terminal_output_delta: { data, ...TERMINAL },
});
const exit = (code: number | null) => ({
  terminal_exit: { exit_code: code, signal: null, ...TERMINAL },
});

/** The first report of a command that Codex shows in a terminal. */
const started = (command: string): SessionUpdate => ({
  sessionUpdate: "tool_call",
  toolCallId: "exec-1",
  name: "exec_command",
  kind: "execute",
  title: command,
  status: "in_progress",
  content: [{ type: "terminal", terminalId: "exec-1" }],
  rawInput: { command: `/bin/zsh -lc '${command}'`, cwd: CWD },
  _meta: { terminal_info: { cwd: CWD, ...TERMINAL } },
});

const report = (fields: Partial<ToolCallUpdate>): SessionUpdate => ({
  sessionUpdate: "tool_call_update",
  toolCallId: "exec-1",
  ...fields,
});

const command = (line: string, output: string, code = 0): SessionUpdate[] => [
  started(line),
  report({
    status: code === 0 ? "completed" : "failed",
    _meta: { ...(output !== "" && wrote(output)), ...exit(code) },
  }),
];

/** A command that Codex shows as a read or a search: without a terminal, and without the command. */
const looked = (
  start: Partial<ToolCallUpdate>,
  output: string,
  code = 0,
): SessionUpdate[] => [
  report({ name: "exec_command", status: "in_progress", ...start }),
  report({
    status: code === 0 ? "completed" : "failed",
    rawOutput: { exit_code: code },
    ...(output !== "" && { _meta: wrote(output) }),
  }),
];

const readFile = (path: string, output: string) =>
  looked(
    {
      kind: "read",
      title: `Read file '${CWD}/${path}'`,
      locations: [{ path: `${CWD}/${path}` }],
    },
    output,
  );

/** The one call of a turn, with its texts. */
function one(updates: SessionUpdate[], env: Record<string, string> = {}) {
  const sink = new MemorySink();
  const [entry] = callsIn(played(updates, sink, { env }).conversation);
  if (entry === undefined) throw new Error("no call was kept");
  const { kind, exitCode, parts } = entry.result;
  return {
    kind,
    exitCode,
    parts,
    path: entry.locations?.[0]?.path,
    texts: parts.flatMap((part) => (part.place ? [sink.text(part)] : [])),
    kept: sink.file.toString(),
  };
}

describe("a command of Codex (AC1)", () => {
  it("has its output and its exit code", () => {
    expect(one(command("node --test", "fail 1\n", 1))).toMatchObject({
      kind: "output",
      exitCode: 1,
      texts: ["fail 1\n"],
    });
  });

  it("has the whole of an output that came in pieces", () => {
    const updates = [
      started("npm test"),
      report({ _meta: wrote("one\n") }),
      report({ _meta: wrote("two\n") }),
      report({ status: "completed", _meta: exit(0) }),
      report({ _meta: wrote("late") }),
    ];
    expect(one(updates)).toMatchObject({
      kind: "output",
      exitCode: 0,
      texts: ["one\ntwo\n"],
    });
  });

  it("has what it wrote so far when the turn ends before it, and no exit code", () => {
    const begun = [started("npm start"), report({ _meta: wrote("ready\n") })];
    const stopped = report({ status: "failed", _meta: exit(null) });
    for (const updates of [begun, [...begun, stopped]]) {
      const { exitCode, texts } = one(updates);
      expect(texts).toEqual(["ready\n"]);
      expect(exitCode).toBeUndefined();
    }
  });

  it("that wrote nothing has its exit code alone", () => {
    expect(one(command("true", ""))).toMatchObject({
      kind: "output",
      exitCode: 0,
      parts: [],
    });
  });

  it("does not take its exit code from words it wrote", () => {
    const updates = [
      started("npm run show"),
      report({
        status: "failed",
        _meta: { ...wrote("Exit code 3\n"), ...exit(null) },
      }),
    ];
    expect(one(updates).exitCode).toBeUndefined();
  });

  it("that searches has what it found, or only that it found nothing", () => {
    const search = { kind: "search", title: "Search for 'add' in ." } as const;
    expect(one(looked(search, "./math.mjs:2:add\n"))).toMatchObject({
      kind: "matches",
      exitCode: 0,
      texts: ["./math.mjs:2:add\n"],
    });
    expect(one(looked(search, "", 1))).toMatchObject({
      exitCode: 1,
      parts: [],
    });
  });
});

describe("a file of Codex (AC2)", () => {
  it("that is read has its location and its text", () => {
    expect(one(readFile("src/a.ts", "const a = 1;\n"))).toMatchObject({
      kind: "file",
      path: "src/a.ts",
      texts: ["const a = 1;\n"],
    });
  });

  it("that is changed has its location and the change", () => {
    const path = `${CWD}/src/a.ts`;
    const updates = [
      report({
        kind: "edit",
        title: "Editing files",
        status: "in_progress",
        content: [
          {
            type: "diff",
            oldText: "a - b\n",
            newText: "a + b\n",
            path,
            _meta: { kind: "update" },
          },
        ],
        locations: [{ path }],
      }),
      report({ status: "completed" }),
    ];
    const changed = one(updates);
    expect(changed).toMatchObject({ kind: "change", path: "src/a.ts" });
    expect(JSON.parse(changed.texts[0] ?? "")).toEqual([
      { path: "src/a.ts", oldText: "a - b\n", newText: "a + b\n" },
    ]);
  });
});

describe("a long or secret output of Codex (AC3)", () => {
  const SECRET = "nothing-like-a-token";

  it("is cut as any other", () => {
    const half = "x".repeat(400_000);
    const updates = [
      started("npm test"),
      report({ _meta: wrote(half) }),
      report({ status: "completed", _meta: { ...wrote(half), ...exit(0) } }),
    ];
    const { parts, kept } = one(updates);
    expect(parts).toMatchObject([{ size: 800_000, left: 600_000 }]);
    expect(kept).toContain("[... 600000 bytes left out ...]");
  });

  it("loses a secret, also one that came in two pieces", () => {
    const updates = [
      started("npm run show"),
      report({ _meta: wrote("it is made-up-") }),
      report({
        status: "completed",
        _meta: { ...wrote("value-1\n"), ...exit(0) },
      }),
    ];
    const { texts } = one(updates, { SHOP_API_KEY: "made-up-value-1" });
    expect(texts).toEqual(["it is <credential SHOP_API_KEY>\n"]);
  });

  const search = (title: string, output: string) =>
    looked({ kind: "search", title }, output);

  it.each<[string, SessionUpdate[]]>([
    ["read", readFile(".env.local", SECRET)],
    ["read by a pattern", readFile("config/.env*", SECRET)],
    ["read by a pattern of its endings", readFile(".env.*", SECRET)],
    ["printed", command("cat a.ts .env", SECRET)],
    ["searched", search("Search for 'PORT' in .env.local", SECRET)],
    ["searched by a pattern", search("Search for 'PORT' in .env*", SECRET)],
    ["searched for no word", search("Search in '.env'", SECRET)],
  ])("is not kept when a secret file was %s", (_, updates) => {
    const { parts, kept } = one(updates);
    expect(parts).toMatchObject([{ notKept: "secret-file" }]);
    expect(kept).not.toContain(SECRET);
  });

  it.each([
    "Search for 'credentials' in src",
    "Search for 'credentials'",
    "Search for 'PORT' in src/*",
    "Search",
  ])("is kept of a search with the title: %s", (title) => {
    expect(one(search(title, "a.ts:1:x")).texts).toEqual(["a.ts:1:x"]);
  });
});

describe("an agent beside Codex (AC4)", () => {
  it("that says `terminal_output` is read too", () => {
    const updates = call(
      "a",
      { kind: "execute" },
      { _meta: { terminal_output: { data: "hi", ...TERMINAL }, ...exit(2) } },
    );
    expect(one(updates)).toMatchObject({
      kind: "output",
      exitCode: 2,
      texts: ["hi"],
    });
  });

  it("that gives the result in `content` has that one", () => {
    const end = { content: textOf("whole"), _meta: wrote("a piece") };
    expect(one(call("a", { kind: "execute" }, end)).texts).toEqual(["whole"]);
  });

  it.each([
    {},
    { terminal_output_delta: "text", terminal_exit: 1 },
    { terminal_output: { data: 5 }, terminal_exit: { exit_code: "0" } },
  ])("that sends %j there has its calls as before", (_meta) => {
    const end = { rawOutput: "a.ts", _meta };
    expect(one(call("a", { kind: "execute" }, end))).toMatchObject({
      kind: "output",
      exitCode: undefined,
      texts: ["a.ts"],
    });
    expect(one(call("a", {}, { _meta }))).toMatchObject({
      kind: "nothing",
      parts: [],
    });
  });

  it("keeps a tool's own record that has only an exit code", () => {
    const end = { rawOutput: { exit_code: 0 } };
    expect(one(call("a", { kind: "other" }, end))).toMatchObject({
      kind: "record",
      texts: ['{"exit_code":0}'],
    });
  });
});
