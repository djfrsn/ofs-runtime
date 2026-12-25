/**
 * The pull request outcomes example (examples/plugins/pull-request-outcomes): what each rule of its
 * README makes of made-up GitHub answers, and that work which one run cannot finish is finished by
 * the next ones. The plugin runs in the test's process, between the host's own checks and store
 * (outcomes-host.ts); nothing opens a connection. The same plugin in a process of its own, packed and
 * installed, is in `pull-request-outcomes-host.test.ts`.
 */
import { afterEach, describe, expect, it } from "vitest";
import { useTemp } from "../runtime/helpers.js";
import { AUTHOR, MadeUpGitHub, sha } from "./made-up-github.js";
import {
  created,
  DAY,
  delivered,
  HOUR,
  MINUTE,
  OutcomesHost,
} from "./outcomes-host.js";

const temp = useTemp();
const hosts: OutcomesHost[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.close();
});

function setup(now: string) {
  const github = new MadeUpGitHub();
  const host = new OutcomesHost({
    env: { OFS_HOME: temp("home") },
    factory: "made-up",
    github,
    now: Date.parse(now),
  });
  hosts.push(host);
  return { github, host };
}

const at = (day: string, time: string) => `2026-03-${day}T${time}:00.000Z`;
const REVERTS = `Revert "Add discounts (#5)"\n\nThis reverts commit ${sha(5)}.`;

/** Six pull requests, one for each outcome of the README's table. */
function eachOutcome(github: MadeUpGitHub) {
  github.commit(at("01", "09:00"), sha(1000), "Where it began");
  github.pull("acme/shop#1", {
    created: at("02", "09:00"),
    merged: { at: at("02", "12:00"), sha: sha(1) },
    reviews: [
      { by: "dana", state: "COMMENTED", at: at("02", "09:30") },
      { by: "dana", state: "APPROVED", at: at("02", "11:00") },
    ],
  });
  github.commit(at("02", "12:00"), sha(1), "Add a cart (#1)");
  github.pull("acme/shop#2", {
    created: at("02", "11:00"),
    closed: at("02", "18:00"),
    reviews: [{ by: "lee", state: "CHANGES_REQUESTED", at: at("02", "15:00") }],
  });
  github.commit(at("02", "17:00"), sha(2), "Add search (#2)\n\nWith words.");
  github.pull("acme/shop#3", {
    created: at("03", "08:30"),
    closed: at("03", "10:00"),
  });
  // Neither lands it: one only names it, the other ends with a number that ends like its own.
  github.commit(at("03", "09:00"), sha(31), "Undo a part of (#3) for now");
  github.commit(at("03", "09:10"), sha(32), "Add labels (#33)");
  github.pull("acme/shop#4", {
    created: at("04", "08:00"),
    reviews: [{ by: AUTHOR, state: "APPROVED", at: at("04", "09:00") }],
  });
  github.pull("acme/shop#5", {
    created: at("04", "09:00"),
    merged: { at: at("04", "10:20"), sha: sha(5) },
    reviews: [{ by: "dana", state: "APPROVED", at: at("04", "09:30") }],
  });
  github.commit(at("04", "10:20"), sha(5), "Add discounts (#5)");
  github.commit(at("05", "09:00"), sha(6), REVERTS);
  return [
    created("t-1", at("02", "08:00")),
    created("t-2", at("02", "09:00")),
    delivered("t-1", at("02", "09:00"), "acme/shop#1"),
    // A second delivery of the same pull request opens nothing.
    delivered("t-1", at("02", "10:00"), "acme/shop#1", 2),
    delivered("t-2", at("02", "11:00"), "acme/shop#2"),
    created("t-3", at("03", "08:00")),
    delivered("t-3", at("03", "08:30"), "acme/shop#3"),
    created("t-4", at("04", "07:00")),
    delivered("t-4", at("04", "08:00"), "acme/shop#4"),
    created("t-5", at("04", "08:50")),
    delivered("t-5", at("04", "09:00"), "acme/shop#5"),
    created("t-6", at("05", "08:00")),
  ];
}

const kinds = (host: OutcomesHost, task: string) =>
  host.rows(task).map(({ kind, time }) => [kind, time]);

describe("each outcome", () => {
  it("has the values worked out by hand", async () => {
    const { github, host } = setup(at("06", "09:00"));
    await host.deliver(eachOutcome(github));
    await host.run();

    expect(host.number("opened")).toEqual({ value: 5, counted: 5, without: 0 });
    // 1 and 5 were merged and 2 landed by a push; 3 was abandoned; 4 is open and in neither.
    expect(host.number("shipped")).toEqual({
      value: 3,
      counted: 4,
      without: 1,
    });
    expect(host.number("abandoned")).toEqual({
      value: 1,
      counted: 4,
      without: 1,
    });
    // 60, 120, 30, 60 and 10 minutes; the sixth task has opened nothing.
    expect(host.number("request-to-open")).toEqual({
      value: 60 * MINUTE,
      counted: 5,
      without: 1,
    });
    // 120, 240 and 30 minutes; nobody but its author reviewed 4, and nobody 3.
    expect(host.number("open-to-first-review")).toEqual({
      value: 120 * MINUTE,
      counted: 3,
      without: 2,
    });
    // 60, 120 and 50 minutes.
    expect(host.number("first-review-to-shipped")).toEqual({
      value: 60 * MINUTE,
      counted: 3,
      without: 2,
    });
    // One of the three that shipped.
    expect(host.number("reverted")).toEqual({
      value: 1 / 3,
      counted: 3,
      without: 2,
    });
  });

  it("has its row on the task, at the time it happened", async () => {
    const { github, host } = setup(at("06", "09:00"));
    await host.deliver(eachOutcome(github));
    await host.run();
    expect(kinds(host, "t-1")).toEqual([
      ["pull-request.settled", at("02", "09:00")],
      ["pull-request.first-review", at("02", "11:00")],
      ["pull-request.shipped", at("02", "12:00")],
    ]);
    expect(kinds(host, "t-2")).toEqual([
      ["pull-request.settled", at("02", "11:00")],
      ["pull-request.first-review", at("02", "15:00")],
      ["pull-request.shipped", at("02", "17:00")],
    ]);
    expect(kinds(host, "t-3")).toEqual([
      ["pull-request.settled", at("03", "08:30")],
      ["pull-request.abandoned", at("03", "10:00")],
    ]);
    expect(kinds(host, "t-4")).toEqual([
      ["pull-request.open", at("04", "08:00")],
    ]);
    expect(kinds(host, "t-5")).toEqual([
      ["pull-request.settled", at("04", "09:00")],
      ["pull-request.first-review", at("04", "09:30")],
      ["pull-request.shipped", at("04", "10:20")],
      ["pull-request.reverted", at("05", "09:00")],
    ]);
    expect(host.rows("t-5").at(-1)?.link).toEqual({
      kind: "outside",
      url: `https://github.com/acme/shop/commit/${sha(6)}`,
    });
  });

  it("is counted once for each pull request of a task that opened two", async () => {
    const { github, host } = setup(at("06", "09:00"));
    const merged = { at: at("03", "09:00"), sha: sha(7) };
    github.commit(merged.at, sha(7), "One (#7)");
    github.pull("acme/shop#7", { created: at("02", "09:00"), merged });
    github.pull("acme/docs#7", { created: at("02", "10:00") });
    await host.deliver([
      created("t-1", at("02", "08:00")),
      delivered("t-1", at("02", "09:00"), "acme/shop#7"),
      delivered("t-1", at("02", "10:00"), "acme/docs#7"),
    ]);
    await host.run();
    expect(host.number("opened").value).toBe(2);
    expect(host.number("shipped").value).toBe(1);
    // The one that is open may still be abandoned.
    expect(host.value("abandoned", "t-1")?.unknown).toMatch(/still open/);
    expect(host.number("request-to-open").value).toBe(HOUR);
  });
});

describe("what happens after a look", () => {
  it("is found by asking for what changed, and only that is read", async () => {
    const { github, host } = setup(at("06", "09:00"));
    await host.deliver(eachOutcome(github));
    await host.runAll();
    github.asked.length = 0;

    expect(await host.run()).toBe(0);
    expect(github.asked.map((path) => path.split("?")[0])).toEqual([
      "/repos/acme/shop/pulls",
      `/repos/acme/shop/compare/${sha(6)}...main`,
    ]);

    // The open one ships, and one that had shipped is reverted by a commit written days before.
    const now = new Date(host.now).toISOString();
    github.pull("acme/shop#4", {
      created: at("04", "08:00"),
      merged: { at: now, sha: sha(4) },
      reviews: [{ by: "lee", state: "APPROVED", at: at("06", "09:10") }],
    });
    github.commit(
      at("03", "07:00"),
      sha(8),
      `Undo\n\nThis reverts commit\n${sha(1)}.`,
    );
    github.commit(now, sha(4), "Add sizes (#4)");
    await host.run();
    expect(host.number("shipped").value).toBe(4);
    expect(host.number("reverted").value).toBe(2 / 4);
    expect(kinds(host, "t-1").map(([kind]) => kind)).toContain(
      "pull-request.reverted",
    );
  });

  it("replaces an outcome that did not hold: opened again, and landed after it was closed", async () => {
    const { github, host } = setup(at("06", "09:00"));
    await host.deliver(eachOutcome(github));
    await host.runAll();
    const reopened = new Date(host.now).toISOString();
    github.pull("acme/shop#3", {
      created: at("03", "08:30"),
      updated: reopened,
    });
    await host.run();
    expect(kinds(host, "t-3").at(-1)).toEqual([
      "pull-request.reopened",
      reopened,
    ]);
    expect(host.value("abandoned", "t-3")?.value).toBeUndefined();

    host.now += DAY;
    const closed = new Date(host.now).toISOString();
    github.pull("acme/shop#3", { created: at("03", "08:30"), closed });
    await host.run();
    expect(host.value("abandoned", "t-3")?.value).toBe(1);
    // The commit comes after it was closed, and the pull request itself does not change.
    host.now += HOUR;
    github.commit(new Date(host.now).toISOString(), sha(3), "Add gifts (#3)");
    await host.run();
    expect(host.value("shipped", "t-3")?.value).toBe(1);
    expect(host.value("abandoned", "t-3")?.value).toBe(0);
    expect(host.rows("t-3")).toHaveLength(2);
  });

  it("is followed for four weeks and no longer, then nothing is asked any more", async () => {
    const { github, host } = setup(at("06", "09:00"));
    const events = eachOutcome(github);
    github.pulls.delete("acme/shop#4");
    await host.deliver(events.filter(({ task }) => task.id !== "t-4"));
    await host.runAll();
    host.now = Date.parse(at("04", "10:20")) + 29 * DAY;
    github.commit(
      new Date(host.now).toISOString(),
      sha(9),
      `This reverts commit ${sha(1)}.`,
    );
    await host.run();
    expect(host.value("reverted", "t-1")?.value).toBe(0);
    github.asked.length = 0;
    await host.run();
    expect(github.asked).toEqual([]);
  });

  it("says that a revert was not looked for when it shipped long before it was first read", async () => {
    const { github, host } = setup("2026-05-01T09:00:00.000Z");
    await host.deliver(eachOutcome(github));
    await host.run();
    expect(host.value("shipped", "t-5")?.value).toBe(1);
    expect(host.value("reverted", "t-5")?.unknown).toMatch(/four weeks/);
  });
});

describe("a signal for ofs improve", () => {
  it("AC5: is given once for a pull request that stayed abandoned, without a request more", async () => {
    const { github, host } = setup(at("06", "09:00"));
    await host.deliver(eachOutcome(github));
    await host.runAll();
    const signal = {
      record: "signal",
      id: "signal/github.com/acme/shop#3",
      task: "t-3",
      time: at("03", "10:00"),
      kind: "pull-request",
      reason: "abandoned",
      text: "acme/shop#3 was closed, and a day later no landing of it had been found",
      link: { kind: "outside", url: "https://github.com/acme/shop/pull/3" },
    };
    expect(host.signals()).toEqual([signal]);
    github.asked.length = 0;
    host.now += DAY;
    // The look of the next day has nothing new to say, and asks for the two lists alone.
    expect(await host.run()).toBe(0);
    expect(github.asked).toHaveLength(2);
    expect(host.signals()).toEqual([signal]);
  });

  it("AC5: is not given for one whose commit lands soon after it was closed", async () => {
    const { github, host } = setup(at("03", "10:15"));
    await host.deliver(
      eachOutcome(github).filter(({ task }) => task.id === "t-3"),
    );
    await host.run();
    expect(host.value("abandoned", "t-3")?.value).toBe(1);
    expect(host.signals()).toEqual([]);
    github.commit(at("03", "10:20"), sha(3), "Add gifts (#3)");
    host.now += 3 * DAY;
    await host.runAll();
    expect(host.value("shipped", "t-3")?.value).toBe(1);
    expect(host.signals()).toEqual([]);
  });
});

/** Many pull requests, each merged half an hour after it was opened, the odd ones reviewed. */
function many(github: MadeUpGitHub, count: number) {
  const from = Date.parse(at("02", "00:00"));
  return Array.from({ length: count }, (_, n) => {
    const time = (minutes: number) =>
      new Date(from + (n * 10 + minutes) * MINUTE).toISOString();
    const id = sha(n + 1);
    github.pull(`acme/shop#${n + 1}`, {
      created: time(5),
      merged: { at: time(35), sha: id },
      reviews:
        n % 2 === 0 ? [{ by: "dana", state: "APPROVED", at: time(25) }] : [],
    });
    github.commit(time(35), id, `Change ${n + 1} (#${n + 1})`);
    return [
      created(`t-${n + 1}`, time(0)),
      delivered(`t-${n + 1}`, time(5), `acme/shop#${n + 1}`),
    ];
  }).flat();
}

function expectAllCounted(host: OutcomesHost, count: number) {
  const all = { counted: count, without: 0 };
  expect(host.number("opened")).toEqual({ value: count, ...all });
  expect(host.number("shipped")).toEqual({ value: count, ...all });
  expect(host.number("abandoned")).toEqual({ value: 0, ...all });
  expect(host.number("reverted")).toEqual({ value: 0, ...all });
  expect(host.number("open-to-first-review")).toEqual({
    value: 20 * MINUTE,
    counted: count / 2,
    without: count / 2,
  });
}

describe("work that is more than one run can do", () => {
  it("is done by the next runs when there are more records than one answer may hold", async () => {
    const { github, host } = setup(at("06", "09:00"));
    expect(await host.deliver(many(github, 130))).toBeLessThanOrEqual(10);
    const runs = await host.runAll();
    expect(runs.length).toBeGreaterThan(2);
    expect(Math.max(...runs)).toBeLessThanOrEqual(500);
    expectAllCounted(host, 130);
  });

  it("is done by the next runs when a run has no time left", async () => {
    const { github, host } = setup(at("06", "09:00"));
    await host.deliver(many(github, 30));
    // Every answer takes two seconds, so a run has time for some twenty of them.
    github.instead = () => void (host.now += 2000);
    const before = host.now;
    await host.run();
    expect(host.now - before).toBeLessThan(52_000);
    expect(host.number("shipped").counted).toBeLessThan(30);
    await host.runAll();
    expectAllCounted(host, 30);
  });

  it("is done again from the same place when a run was stopped before its answer was kept", async () => {
    const { github, host } = setup(at("06", "09:00"));
    await host.deliver(many(github, 130));
    await host.runUnkept();
    await host.run();
    await host.runUnkept();
    await host.runAll();
    expectAllCounted(host, 130);
  });

  it("goes on in the middle of a long history, where a pull request that landed is found", async () => {
    const { github, host } = setup(at("20", "09:00"));
    github.pull("acme/shop#1", {
      created: at("02", "09:00"),
      closed: at("02", "18:00"),
    });
    github.commit(at("02", "17:00"), sha(1), "The one that is looked for (#1)");
    for (let n = 0; n < 950; n += 1)
      github.commit(
        new Date(Date.parse(at("03", "00:00")) + n * MINUTE).toISOString(),
        sha(n + 2),
        "Something else",
      );
    await host.deliver([delivered("t-1", at("02", "09:00"), "acme/shop#1")]);
    // Four or five answers in a run, and the history has ten pages.
    github.instead = () => void (host.now += 9000);
    await host.run();
    expect(host.value("shipped", "t-1")?.unknown).toBeDefined();
    await host.runAll();
    const pages = github.asked
      .filter((path) => path.includes("/commits?"))
      .map((path) =>
        Number(new URLSearchParams(path.split("?")[1]).get("page")),
      );
    expect(host.value("shipped", "t-1")?.value).toBe(1);
    expect(host.value("reverted", "t-1")?.value).toBe(0);
    // The first page is asked for once for each of the two searches, and each goes on from there.
    expect(pages.filter((page) => page === 1)).toHaveLength(2);
  });

  it.each([
    ["Retry-After", 429, { "retry-after": "2400" }],
    [
      "the time its limit is lifted",
      403,
      {
        "x-ratelimit-remaining": "0",
        "x-ratelimit-reset": String(Date.parse(at("06", "09:40")) / 1000),
      },
    ],
  ])(
    "waits as long as GitHub says with %s, and then goes on",
    async (_, status, headers) => {
      const { github, host } = setup(at("06", "09:00"));
      await host.deliver(many(github, 10));
      github.instead = () =>
        github.asked.length > 12
          ? new Response('{"message":"API rate limit exceeded"}', {
              status,
              headers,
            })
          : undefined;
      await host.run();
      const some = host.number("shipped").counted;
      expect(some).toBeGreaterThan(0);
      expect(some).toBeLessThan(10);

      github.instead = () => undefined;
      github.asked.length = 0;
      // 40 minutes: not at 09:15 and not at 09:30.
      for (let run = 0; run < 2; run += 1) {
        host.now += 15 * MINUTE;
        await host.run();
      }
      expect(github.asked).toEqual([]);
      host.now += 15 * MINUTE;
      await host.runAll();
      expectAllCounted(host, 10);
    },
  );
});
