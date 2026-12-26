// @module-tag data
/**
 * What is kept of a turn beside its text (docs/harness.md, "What came back"): the calls with what
 * they were given and what came back, the thinking and the to-do list; what is cut, and what is
 * not kept.
 */
import type {
  SessionUpdate,
  ToolCallContent,
  ToolCallUpdate,
  ToolKind,
} from "@agentclientprotocol/sdk";
import { describe, expect, it } from "vitest";
import type { TestContext } from "vitest";
import {
  call,
  callsIn,
  change,
  CWD,
  MemorySink,
  plan,
  played,
  read,
  run,
  textOf,
  thought,
} from "./conversation-kit.js";
import { makeDriver, work } from "./driver-kit.js";
import { turn } from "./helpers.js";

/** Many lines that say nothing of an error. */
const lines = (word: string) => `${word}\n`.repeat(60_000);

const picture = (bytes: number): ToolCallContent => ({
  type: "content",
  content: {
    type: "image",
    mimeType: "image/png",
    data: Buffer.alloc(bytes, 1).toString("base64"),
  },
});

/** The one call of a turn, and the texts that came back from it. */
function one(updates: SessionUpdate[], env: Record<string, string> = {}) {
  const sink = new MemorySink();
  const [entry] = callsIn(played(updates, sink, { env }).conversation);
  if (entry === undefined) throw new Error("no call was kept");
  return { sink, entry, result: entry.result };
}

describe("a turn that thinks, plans, reads, changes and runs", () => {
  it("gives each call's input and what came back, in the order it happened (AC1)", () => {
    const sink = new MemorySink();
    const { conversation } = played(
      [
        thought("First the "),
        thought("greeting."),
        plan(["read", "pending"]),
        ...read(`${CWD}/src/a.ts`, "const a = 1;"),
        plan(["read", "pending"]),
        plan(["read", "completed"]),
        ...change(`${CWD}/src/a.ts`, "1", "2"),
        ...run("npm test", "1 failed", true),
      ],
      sink,
    );
    const seen = (conversation ?? []).map((entry) => {
      if (entry.type === "thinking") return sink.text(entry.text);
      if (entry.type === "todo") return JSON.parse(sink.text(entry.list))[0];
      const { n, input, locations, result } = entry;
      return {
        n,
        input: input && JSON.parse(sink.text(input)),
        path: locations?.[0]?.path,
        ...result,
        parts: result.parts.map((part) => sink.text(part)),
      };
    });
    const file = `${CWD}/src/a.ts`;
    expect(seen).toEqual([
      "First the greeting.",
      { content: "read", status: "pending", priority: "medium" },
      {
        n: 1,
        input: { file_path: file },
        path: "src/a.ts",
        kind: "file",
        parts: ["const a = 1;"],
      },
      { content: "read", status: "completed", priority: "medium" },
      {
        n: 2,
        input: { file_path: file, old_string: "1", new_string: "2" },
        path: "src/a.ts",
        kind: "change",
        parts: [
          JSON.stringify([{ path: "src/a.ts", oldText: "1", newText: "2" }]),
        ],
      },
      {
        n: 3,
        input: { command: "npm test" },
        path: undefined,
        kind: "output",
        exitCode: 1,
        parts: ["1 failed"],
      },
    ]);
  });

  it("keeps two thoughts apart that come one after the other (AC1)", () => {
    const sink = new MemorySink();
    const { conversation } = played(
      [
        thought("**Counting", "1"),
        thought(" pairs**", "1"),
        thought("**Summing**", "2"),
      ],
      sink,
    );
    expect(conversation).toHaveLength(1);
    expect(sink.file.toString()).toBe("**Counting pairs**\n\n**Summing**");
  });

  it("says which call a helper agent's calls are of", () => {
    const { conversation } = played(
      [
        ...call("helper", { kind: "think" }),
        ...call("inner", {
          kind: "read",
          _meta: { claudeCode: { parentToolUseId: "helper" } },
        }),
      ],
      new MemorySink(),
    );
    expect(callsIn(conversation).map(({ of }) => of)).toEqual([undefined, 1]);
  });

  it.each<[ToolKind, Partial<ToolCallUpdate>, string]>([
    ["search", { content: textOf("a.ts:1: x") }, "matches"],
    ["other", { rawOutput: '[{"id":1},{"id":2}]' }, "list"],
    ["other", { rawOutput: '{"id":1}' }, "record"],
    ["fetch", { content: textOf("a page") }, "text"],
    ["execute", { rawOutput: { stdout: "hi", exit_code: 0 } }, "output"],
    ["other", {}, "nothing"],
  ])("of a call of kind %s says what %j is: %s", (kind, end, expected) => {
    expect(one(call("a", { kind }, end)).result.kind).toBe(expected);
  });
});

describe("a change that is shown before the call ends", () => {
  const [start] = change("src/a.ts", "1", "2");
  const [shown] = change("src/a.ts", "1", "2").slice(1);
  const ends = (end: Partial<ToolCallUpdate>) =>
    one(
      [
        start,
        shown && { ...shown, status: "in_progress" as const },
        call("change src/a.ts", {}, end)[1],
      ].filter((update) => update !== undefined),
    ).result.kind;

  it("is what came back when the end brings only a confirmation", () => {
    expect(ends({ rawOutput: "File created" })).toBe("change");
    expect(ends({})).toBe("change");
  });

  it("did not come back when the call failed", () => {
    expect(ends({ status: "failed", rawOutput: "refused" })).toBe("text");
    expect(ends({ status: "failed" })).toBe("nothing");
  });

  it("stays when a later report has no content", () => {
    const later = call("change src/a.ts", {}, { rawOutput: "done" })[1];
    const updates = [...change("src/a.ts", "1", "2"), later];
    expect(
      one(updates.filter((update) => update !== undefined)).result.kind,
    ).toBe("change");
  });
});

it("reads the exit code where Codex and OpenCode put it", () => {
  const code = (rawOutput: ToolCallUpdate["rawOutput"]) =>
    one(call("a", { kind: "execute" }, { rawOutput })).result.exitCode;
  expect(code({ formatted_output: "no", exit_code: 2 })).toBe(2);
  expect(code({ output: "no", metadata: { exit: 3 } })).toBe(3);
});

describe("a large result (AC2)", () => {
  it("up to 500 KB is whole", () => {
    const text = "x".repeat(500_000);
    const { sink, result } = one(call("a", {}, { rawOutput: text }));
    expect(result.parts[0]).toMatchObject({ size: 500_000 });
    expect(result.parts[0]?.left).toBeUndefined();
    expect(sink.file.toString()).toBe(text);
  });

  it("above it has its first and last 100 KB, a note between, and its error", () => {
    const error = "TypeError: cannot read 'price' of undefined";
    const text = `${lines("begin")}${error}\n${lines("ended")}`;
    const { sink, result } = one(run("npm test", text));
    const [part] = result.parts;
    const kept = sink.text(result.parts[0] ?? {});
    expect(kept.slice(0, 100_000)).toBe(text.slice(0, 100_000));
    expect(kept.slice(-90_000)).toBe(text.slice(-90_000));
    expect(kept).toContain(error);
    const notes = [...kept.matchAll(/\[\.\.\. (\d+) bytes left out \.\.\.\]/g)];
    const left = notes.reduce((sum, [, bytes]) => sum + Number(bytes), 0);
    expect(notes).toHaveLength(2);
    expect(part?.left).toBe(left);
    expect(kept.length).toBeLessThan(310_000);
  });

  it("keeps a picture up to 2 MB, and says that a larger one is not kept", () => {
    const of = (bytes: number) =>
      one(call("a", { kind: "read" }, { content: [picture(bytes)] })).result;
    expect(of(2_000_000)).toMatchObject({
      kind: "picture",
      parts: [{ mime: "image/png", place: { bytes: 2_000_000 } }],
    });
    const [larger] = of(2_000_001).parts;
    expect(larger).toMatchObject({ size: 2_000_001, notKept: "too-large" });
    expect(larger?.place).toBeUndefined();
  });
});

describe("a secret in what came back (AC3)", () => {
  const VALUE = 'pa"ss-word-1234';
  const FORM = `ghp_${"a1".repeat(18)}`;

  it("is replaced, in a result, an input, a thought and a to-do", () => {
    const sink = new MemorySink();
    const { conversation } = played(
      [
        thought(`it is ${VALUE}`),
        plan([`use ${VALUE}`, "pending"]),
        ...run(`echo ${VALUE}`, `it is ${VALUE}, ${JSON.stringify(VALUE)}`),
        ...change("a.ts", VALUE, FORM),
        ...run("gh auth token", FORM),
      ],
      sink,
      { env: { SHOP_API_KEY: VALUE, SHOP_NAME: "greeting" } },
    );
    expect(callsIn(conversation)).toHaveLength(3);
    const kept = sink.file.toString();
    for (const secret of ['pa"ss', 'pa\\"ss', FORM])
      expect(kept).not.toContain(secret);
    expect(kept).toContain("<credential SHOP_API_KEY>");
    // What an input was made of is JSON still.
    for (const { input } of callsIn(conversation))
      expect(() => JSON.parse(sink.text(input ?? {}))).not.toThrow();
  });

  it("is a private key, and not a text that speaks of one", () => {
    const speaks = "grep -----BEGIN here\nafter it";
    const key = "-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n";
    const kept = (rawOutput: string) =>
      one(call("a", {}, { rawOutput })).sink.file.toString();
    expect(kept(speaks)).toBe(speaks);
    expect(kept(`here: ${key}`)).toBe("here: <credential>");
  });

  it.each([
    [
      "[default]\naws_secret_access_key = wJalr/K7+x=\nregion = eu",
      "region = eu",
    ],
    ['{"SecretAccessKey": "wJalr/K7+x=", "UserName": "ann"}', "ann"],
    ['{"text":"{\\"password\\":\\"wJalr/K7+x=\\",\\"port\\":1}"}', "port"],
    ["DB_PASSWORD=wJalr/K7+x= npm start", "npm start"],
    ["db:\n  password: wJalr/K7+x= and more\n  port: 1", "port: 1"],
    ["const secret_key = 'wJalr/K7+x=';\nrun();", "run();"],
    ["private_key: wJalr/K7+x=", "private_key"],
    ["PASSWORD={wJalr", "PASSWORD="],
    ["Server=db;Password=wJalr;", "Server=db"],
  ])("is the value of a name that says so (AC3): %s", (output, stays) => {
    const kept = one(run("show", output)).sink.file.toString();
    expect(kept).not.toMatch(/wJalr|and more/);
    expect(kept).toContain("<credential>");
    expect(kept).toContain(stays);
  });

  it("leaves a change whole JSON that types a password, and hides one that sets it (AC3, AC4)", () => {
    const type = "interface Login {\n  password: string;\n}\n";
    const set = "DB_PASSWORD=wJalr/K7+x=\n";
    const { sink, result } = one(change("a.ts", set, type));
    expect(JSON.parse(sink.text(result.parts[0] ?? {}))).toEqual([
      { path: "a.ts", oldText: "DB_PASSWORD=<credential>\n", newText: type },
    ]);
  });

  it.each([
    ['{"url":"db?password=wJalr","n":1}', { url: "db?password=<credential>" }],
    [
      '{"text":"password: string;\\n}","n":1}',
      { text: "password: string;\n}" },
    ],
    [
      '{"text":"password=wJalr\\nport=1","n":1}',
      { text: "password=<credential>\nport=1" },
    ],
    [
      '{"text":"\\"password\\": Secret;\\n","n":1}',
      { text: '"password": "<credential>"\n' },
    ],
  ])("ends in JSON where its text ends (AC3): %s", (json, expected) => {
    const { sink, result } = one(run("show", `${json}\nExit code: 1`));
    const [line = ""] = sink.text(result.parts[0] ?? {}).split("\n");
    expect(JSON.parse(line)).toEqual({ ...expected, n: 1 });
  });

  it("is replaced so that JSON stays JSON, a number too (AC3)", () => {
    const rawOutput = '{"password":314159,"secret_key":"a\\"b","n":[1]}';
    const { sink, result } = one(call("a", {}, { rawOutput }));
    expect(JSON.parse(sink.text(result.parts[0] ?? {}))).toEqual({
      password: "<credential>",
      secret_key: "<credential>",
      n: [1],
    });
  });

  it.each([
    "function login(name: string, password: string): void {",
    "const user = { password: req.body.password, id };",
    "password = hash(input);",
    "this.password = password;",
    "  password: hashedPassword,",
    "  privateKey: KeyObject;",
    'if (password === "") return;',
    '{"password":{"type":"string"}}',
    "DB_PASSWORD=${DB_PASSWORD}",
    "passwords: 3 changed",
    '{"password":"","port":1}',
  ])("is not code that speaks of one (AC4): %s", (output) => {
    expect(one(run("show", output)).sink.file.toString()).toContain(output);
  });

  it("is replaced before a large result is cut, so no half of one stays", () => {
    const at = 100_000 - 8;
    const text = `${"x".repeat(at)}${VALUE}${"y".repeat(500_000)}`;
    const { sink } = one(call("a", {}, { rawOutput: text }), {
      SHOP_API_KEY: VALUE,
    });
    expect(sink.file.toString()).not.toContain('pa"');
  });
});

describe("a secret file (AC4)", () => {
  const SECRET = "nothing-like-a-token";

  it.each([
    ["read", read(`${CWD}/.env`, SECRET)],
    ["printed by a command", run("cat config/.env.local | head", SECRET)],
    ["changed", change(`${CWD}/.npmrc`, SECRET, SECRET)],
  ])("%s is not kept, and the record says so", (_, updates) => {
    const { sink, result } = one(updates);
    expect(sink.file.toString()).not.toContain(SECRET);
    expect(result.parts).toMatchObject([{ notKept: "secret-file" }]);
  });

  it("named only by a later report takes back what was written", () => {
    const path = `${CWD}/id_ed25519`;
    const [start, end] = read("somewhere", SECRET, "a");
    const later = call("a", {}, { locations: [{ path }] })[1];
    const { sink, result } = one(
      [start, end, later].filter((update) => update !== undefined),
    );
    expect(sink.file.toString()).not.toContain(SECRET);
    expect(result.parts).toMatchObject([{ notKept: "secret-file" }]);
  });

  it("found by a search loses its lines, and the other files keep theirs", () => {
    const found = [
      "src/a.ts:1:port",
      `.env:2:${SECRET}`,
      `config/.env-3-${SECRET}`,
      `C:\\shop\\.env:4:${SECRET}`,
    ].join("\n");
    const { sink, result } = one(
      call("a", { kind: "search" }, { content: textOf(found) }),
    );
    const kept = sink.text(result.parts[0] ?? {});
    expect(kept).toContain("src/a.ts:1:port");
    expect(kept).not.toContain(SECRET);
  });

  it.each<[string, SessionUpdate[]]>([
    ["an example of one", read(`${CWD}/.env.example`, "PORT=")],
    ["a source file named after a key", read(`${CWD}/src/keyboard.ts`, "1")],
    ...[
      "cat src/keyboard.ts src/key.ts",
      "jq '.key' a.json && jq .a.key b.json",
      "jq -r '.items[] | .tls.key' a.json",
      "gh api user --jq .a.key",
      "grep credentials src/",
      "grep -rn credentials docs",
      "cd ~/.aws && grep -A 3 -n credentials notes.md | head",
      "rg -g '*.ts' -e credentials src",
      "grep -rn -e port -e credentials src",
      "rg '\\.key' src",
      "sed -n '/credentials/p' notes.md",
      "npm test credentials",
      'cd app && git commit -m "credentials"',
      "cd ~/.aws && ls -l credentials",
      "node --env-file=.env a.js",
      "env A=1 node --env-file .env a.js",
      "docker compose --env-file .env -f config.yml up -d",
      "docker compose --env-file .env.example config",
    ].map((command): [string, SessionUpdate[]] => [command, run(command, "1")]),
  ])("is not %s (AC4)", (_, updates) => {
    expect(one(updates).result.parts[0]?.notKept).toBeUndefined();
  });

  it.each([
    "cat .env*",
    "cat ~/.aws/credentials",
    "openssl rsa -in a.key",
    "cd ~/.aws && cat credentials",
    "cd ~/.aws; python3 -c \"print(open('credentials').read())\"",
    "cd /srv/shop\nsudo head -5 credentials | tail -1",
    "/bin/zsh -lc 'cd ~/.aws && cat credentials'",
    "while read l; do echo $l; done < credentials",
    "grep key credentials",
    "grep --regexp=DB .env",
    "grep -e'^DB' .env",
    "grep --file=words .env",
    "grep -f words .env",
    'echo "$(cat .secret.key)"',
    "cat .secret.key",
    "cat .key",
    "openssl rsa -in .secret.key",
    "docker compose --env-file .env config",
    "docker compose --env-file .env \\\n  config",
    "docker compose config --env-file=.env | grep DB",
    "docker run --rm --env-file .env alpine env",
    "docker run --env-file .env alpine sh -c 'printenv | sort'",
    'node --env-file=.env -e "console.log(process.env)"',
  ])("is printed by %s (AC2)", (command) => {
    const { sink, result } = one(run(command, SECRET));
    expect(result.parts).toMatchObject([{ notKept: "secret-file" }]);
    expect(sink.file.toString()).not.toContain(SECRET);
  });
});

describe("the driver", () => {
  it("keeps the calls of an agent that reports no results, each with nothing, and the turn is as before (AC7)", async (t: TestContext) => {
    const driver = makeDriver(t);
    const sink = new MemorySink();
    const prompt = "@calls +a -a +b !b";
    const before = await driver.runTurn(turn(work.dir, prompt));
    const result = await driver.runTurn({
      ...turn(work.dir, prompt),
      results: sink,
    });
    expect(before.conversation).toBeUndefined();
    expect(result.text).toBe(before.text);
    expect(result.toolCalls.map(({ status }) => status)).toEqual([
      "completed",
      "failed",
    ]);
    const calls = callsIn(result.conversation);
    expect(calls.map((entry) => entry.result)).toEqual([
      { kind: "nothing", parts: [] },
      { kind: "nothing", parts: [] },
    ]);
    expect(sink.text(calls[0]?.input ?? {})).toBe('{"command":"a"}');
  });

  it("goes on when nothing can be written, and says so", () => {
    const full = { put: () => undefined, blank: () => undefined };
    const { conversation, toolCalls } = played(run("ls", "a.ts"), full);
    expect(toolCalls).toHaveLength(1);
    expect(callsIn(conversation)[0]?.result.parts).toMatchObject([
      { notKept: "not-written" },
    ]);
  });
});
