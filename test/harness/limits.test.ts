/**
 * What an agent's failure says of a usage limit (`src/harness/limits.ts`, `limit-times.ts`): by its
 * protocol first and its sentence second, for each preset, and nothing for any other failure.
 */
import { describe, expect, it } from "vitest";
import { builtinAdapters } from "../../src/harness/adapters.js";
import {
  limitKeyOf,
  quotaWindows,
  refusedForLimit,
  repliedLimit,
  type LimitDialect,
} from "../../src/harness/limits.js";
import { statedReset } from "../../src/harness/limit-times.js";

const NOW = Date.parse("2026-12-23T20:00:00Z");
const RESET = "2026-12-24T19:00:00.000Z";

function read(dialect: LimitDialect, answer: unknown) {
  const windows = quotaWindows.parse({
    pools: [
      {
        poolId: "plan",
        meters: [
          { meterId: "five_hour", window: "PT5H", usedPercent: 40 },
          { meterId: "seven_day", window: "P7D", usedPercent: 100 },
          { meterId: "fable", label: "Weekly Fable limit", usedPercent: 3 },
        ],
      },
    ],
  });
  const limit = refusedForLimit(dialect, answer, { windows, now: NOW });
  if (limit === undefined) return undefined;
  const { what, resetsAt } = limit;
  return [what, resetsAt && new Date(resetsAt).toISOString()];
}

const quota = (meterId: string, resetsAt?: string) => ({
  code: -32003,
  message: "Quota exceeded",
  data: { poolId: "plan", meterId, resetsAt },
});

const internal = (message: string, data?: unknown) => ({
  code: -32603,
  message: `Internal error: ${message}`,
  data,
});

describe("a limit in the answer of an agent", () => {
  it.each(["claude-code", "codex"] as const)(
    "is told by the code of the protocol, with its window and time (%s)",
    (dialect) => {
      expect(read(dialect, quota("seven_day", RESET))).toEqual([
        "weekly limit",
        RESET,
      ]);
      expect(read(dialect, quota("five_hour"))).toEqual([
        "5-hour limit",
        undefined,
      ]);
      expect(read(dialect, quota("fable"))).toEqual([
        "weekly Fable limit",
        undefined,
      ]);
      expect(read(dialect, quota("unheard-of", "soon"))).toEqual([
        "usage limit",
        undefined,
      ]);
    },
  );

  it.each(["claude-code", "codex"] as const)(
    "has the time of the sentence when the protocol's data has none (%s)",
    (dialect) => {
      const message = "Usage limit reached. Try again in 3 hours.";
      const data = { poolId: "plan" };
      expect(read(dialect, { code: -32003, message, data })).toEqual([
        "usage limit",
        "2026-12-23T23:00:00.000Z",
      ]);
    },
  );

  it("is read from the sentence of Claude Code, with its time zone", () => {
    const said =
      "You've hit your weekly limit · resets Dec 24 at 11am (America/Los_Angeles)";
    expect(
      read("claude-code", internal(said, { errorKind: "rate_limit" })),
    ).toEqual(["weekly limit", RESET]);
    expect(read("claude-code", internal(said))).toEqual([
      "weekly limit",
      RESET,
    ]);
  });

  it("is a rate limit without a time when Claude Code names only the kind", () => {
    expect(
      read(
        "claude-code",
        internal("API Error: 429", { errorKind: "rate_limit" }),
      ),
    ).toEqual(["rate limit", undefined]);
  });

  it("is read from the sentence of Codex", () => {
    expect(
      read(
        "codex",
        internal(
          "You've hit your usage limit. Try again in 2 hours 5 minutes.",
        ),
      ),
    ).toEqual(["usage limit", "2026-12-23T22:05:00.000Z"]);
  });

  it("is told by the name OpenCode gives its failure", () => {
    const named = (errorName: string, retryAfterMs?: number) =>
      read("opencode", internal("no", { errorName, retryAfterMs }));
    expect(named("provider.quota", 60_000)).toEqual([
      "usage limit",
      "2026-12-23T20:01:00.000Z",
    ]);
    expect(named("provider.rate-limit")).toEqual(["rate limit", undefined]);
    expect(named("provider.auth")).toBeUndefined();
  });

  it.each<[string, LimitDialect, unknown]>([
    [
      "the context of the conversation",
      "claude-code",
      internal("Prompt is too long: 210000 tokens exceed the limit of 200000"),
    ],
    [
      "a limit of a tool the agent quotes",
      "claude-code",
      internal("npm: You've hit your rate limit for the registry"),
    ],
    [
      "a sentence of a limit with another kind",
      "claude-code",
      internal("You've hit your weekly limit", {
        errorKind: "invalid_request",
      }),
    ],
    [
      "the output tokens",
      "codex",
      internal("the response reached the maximum output token limit"),
    ],
    ["a disk quota", "opencode", internal("Disk quota exceeded")],
    [
      "words of another agent",
      "opencode",
      internal("You've hit your weekly limit"),
    ],
    ["no error of the protocol", "codex", new Error("usage limit")],
  ])("is not seen in a failure of %s", (_what, dialect, answer) => {
    expect(read(dialect, answer)).toBeUndefined();
  });
});

const reply = (text: string, dialect: LimitDialect = "antigravity") =>
  repliedLimit("agy", dialect, text)?.limit;

describe("a limit in the text of a turn that ended", () => {
  const UPGRADE =
    "upgrade your subscription to increase your limits. Resets in 3h22m19s.";

  it("is the notice Antigravity ends its text with, for either group of models", () => {
    const own = `\n⚠ Individual quota reached. Please ${UPGRADE}\n`;
    const other = `Done so far.\n\n⚠️ Third-party quota reached. Please switch to Gemini models or ${UPGRADE}`;
    expect(reply(own)?.what).toBe("usage limit");
    expect(reply(own)?.resetsAt).toBeGreaterThan(Date.now());
    expect(reply(other)?.what).toBe("limit for third-party models");
  });

  it("has no time when the notice names none", () => {
    const limit = reply("⚠ Individual quota reached.");
    expect(limit?.what).toBe("usage limit");
    expect(limit?.resetsAt).toBeUndefined();
  });

  it.each([
    ["a notice before the end", "⚠ Individual quota reached.\nThat is all."],
    ["a notice inside a line", "It says: ⚠ Individual quota reached."],
    // It comes to accounts with quota left too.
    [
      "a refusal that may be another",
      "⚠ API error: Resource has been exhausted (e.g. check quota).",
    ],
    ["a disk", "⚠ Disk quota reached."],
    ["nothing", ""],
  ])("is not seen in %s", (_what, text) => {
    expect(reply(text)).toBeUndefined();
  });

  it("is looked for in no other agent's text", () => {
    const text = "⚠ Individual quota reached.";
    for (const dialect of ["claude-code", "codex", "opencode"] as const)
      expect(reply(text, dialect)).toBeUndefined();
  });
});

describe("the time a sentence names", () => {
  it.each([
    ["Resets in 124h22m23s.", "2026-12-29T00:22:23.000Z"],
    ["Resets in 33m41s.", "2026-12-23T20:33:41.000Z"],
    ["resets 3:30pm (Europe/Berlin)", "2026-12-24T14:30:00.000Z"],
    ["resets 11pm (Europe/Berlin)", "2026-12-23T22:00:00.000Z"],
    // Now is 20:00 UTC: a time that has just passed is not the one of the next day.
    ["resets 7:59pm (UTC)", "2026-12-23T19:59:00.000Z"],
    ["resets 6pm (UTC)", "2026-12-24T18:00:00.000Z"],
    // Midnight there: the time was on the day before.
    ["resets 11:59pm (Asia/Karachi)", "2026-12-24T18:59:00.000Z"],
    ["resets 12:59am (Asia/Karachi)", "2026-12-23T19:59:00.000Z"],
    ["resets Jan 2 at 12am (UTC)", "2027-01-02T00:00:00.000Z"],
    [
      "try again at Dec 24th, 2026 11:00 AM (America/Los_Angeles)",
      "2026-12-24T19:00:00.000Z",
    ],
    // Summer time began in the night between the two.
    ["resets Mar 29, 2026 at 9am (Europe/Berlin)", "2026-03-29T07:00:00.000Z"],
    ["try again in 1 day 30 seconds", "2026-12-24T20:00:30.000Z"],
  ])("%s", (said, expected) => {
    expect(new Date(statedReset(said, NOW) ?? 0).toISOString()).toBe(expected);
  });

  it.each([
    "resets soon",
    "resets in 2 months",
    "resets 3pm (Mars/Olympus)",
    "resets Foo 3 at 3pm (UTC)",
    "try again later",
  ])("is not made up for: %s", (said) => {
    expect(statedReset(said, NOW)).toBeUndefined();
  });
});

describe("the windows an agent reports", () => {
  it("keeps what is known and leaves out what is not of the shape", () => {
    expect(
      quotaWindows.parse({
        pools: [
          null,
          { poolId: "plan", meters: "none" },
          {
            poolId: "plan",
            meters: [
              { meterId: "primary", window: "PT5H", usedPercent: 12.5 },
              { meterId: "secondary", usedPercent: "much", resetsAt: RESET },
              { meterId: "says-nothing", label: "Credits" },
              7,
            ],
          },
        ],
      }),
    ).toEqual([
      { id: "plan/primary", window: "PT5H", usedPercent: 12.5 },
      { id: "plan/secondary", resetsAt: RESET },
    ]);
    expect(quotaWindows.parse("nothing")).toEqual([]);
  });
});

const adapter = (limits: LimitDialect, env = {}) => ({ limits, env });

describe("whose limit it is", () => {
  const model = "vendor/model";

  it("is the agent's, and a provider's for an agent with several", () => {
    const key = (type: LimitDialect) =>
      limitKeyOf({ type, model }, adapter(type), {});
    expect(key("claude-code")).toBe("claude-code");
    expect(key("opencode")).toBe("opencode/vendor");
    expect(limitKeyOf({ type: "other", model }, undefined, {})).toBe("other");
  });

  it("is one of Antigravity's two groups of models", () => {
    const type = "antigravity";
    const preset = builtinAdapters()[type];
    const keys = ["gemini-4-carbon", "claude-opus-5-5", "default"].map((name) =>
      limitKeyOf({ type, model: name }, preset, {}),
    );
    expect(keys).toEqual([
      "antigravity/gemini",
      "antigravity/third-party",
      "antigravity",
    ]);
  });

  it("differs by the folder of the sign-in, without naming it", () => {
    const at = (folder: string) =>
      limitKeyOf({ type: "codex", model }, adapter("codex"), {
        CODEX_HOME: folder,
      });
    expect(at("/one")).toMatch(/^codex#[0-9a-f]{8}$/);
    expect(at("/one")).not.toBe(at("/two"));
    expect(
      limitKeyOf(
        { type: "codex", model },
        adapter("codex", { CODEX_HOME: "/two" }),
        { CODEX_HOME: "/one" },
      ),
    ).toBe(at("/two"));
  });
});
