/**
 * Pattern keys from fixture logs shaped like a real one: tool denials keyed by tool and place
 * (no path in a key), command classes, roll-ups of one kind in one stage, and a review loop as one
 * pattern with the reviewer's output for the session.
 */
import { describe, expect, it } from "vitest";
import {
  buildReport,
  commandClass,
  extractSignals,
  patternId,
  scrubPaths,
  toolLocation,
} from "../../src/improve/index.js";
import {
  firstPrompt,
  promptSignals,
  signalText,
} from "../../src/improve/prompt.js";
import type { SignalOptions } from "../../src/improve/signals.js";
import { commandClass as sharedCommandClass } from "../../src/model/commands.js";
import type { JsonObject } from "../../src/model/types.js";
import { taskNumbers } from "../../src/numbers/index.js";
import { fieldsOf } from "../../src/numbers/payload.js";
import { ev } from "./helpers.js";

const OPTS = { improveScorers: new Set<string>() };
const SETTINGS = { settings: { minSignals: 3, minTasks: 2 } };
const HOME = "/planted/home-QX7/.ofs/factories/f-1/workspaces";
const at = { stage: "implement", worker: "implementer" };
const deniedTool = (task: string, title: string, kind = "read") =>
  ev(
    task,
    "permission.decided",
    { tool: title, toolKind: kind, decision: "denied" },
    at,
  );
const deniedCommand = (task: string, command: string) =>
  ev(
    task,
    "permission.decided",
    { tool: "Terminal", toolKind: "execute", command, decision: "denied" },
    at,
  );

describe("tool denials: keyed by the tool and where the target is", () => {
  // Two tasks read an agent's own tool-results file outside the workspace: one problem.
  const log = [
    deniedTool(
      "t-aaaaaa",
      `Read /planted/home-QX7/.agent/projects/-planted-home-QX7--ofs-factories-f-1-workspaces-t-aaaaaa/s1/tool-results/b90edsng4.txt (1 - 5000)`,
    ),
    deniedTool(
      "t-bbbbbb",
      `Read /planted/home-QX7/.agent/projects/-planted-home-QX7--ofs-factories-f-1-workspaces-t-bbbbbb/s2/tool-results/k2m4pqzz1.txt (1 - 5000)`,
    ),
    deniedTool("t-bbbbbb", "Read ~/notes.txt"),
    deniedTool("t-aaaaaa", `Read ${HOME}/t-aaaaaa/repo/src/a.ts`),
    deniedTool("t-aaaaaa", "Fetch https://example.com/page", "fetch"),
    deniedTool("t-aaaaaa", "`**/*.ts`", "search"),
  ];
  const roots = (t: string) => [`${HOME}/${t}`];

  it("one pattern for the same tool outside the workspace, whatever the path", () => {
    const report = buildReport(
      extractSignals(log, { ...OPTS, workspaceOf: roots }),
      { settings: { minSignals: 2, minTasks: 2 } },
    );
    // Ties in count are ordered by id.
    const sorted = report.patterns
      .filter((p) => !p.rollup)
      .map((p) => [p.label, p.count, p.taskIds]);
    expect([sorted[0], ...sorted.slice(1).toSorted()]).toEqual([
      [
        "permission denied: tool Read, outside the workspace (stage implement, worker implementer)",
        3,
        ["t-aaaaaa", "t-bbbbbb"],
      ],
      [
        "permission denied: tool Fetch, no path (stage implement, worker implementer)",
        1,
        ["t-aaaaaa"],
      ],
      [
        "permission denied: tool Read, inside the workspace (stage implement, worker implementer)",
        1,
        ["t-aaaaaa"],
      ],
      [
        "permission denied: tool search, no path (stage implement, worker implementer)",
        1,
        ["t-aaaaaa"],
      ],
    ]);
    const read = report.patterns.find(
      (p) => p.key.detail === "tool Read, outside the workspace",
    )!;
    expect(read.id).toBe(
      patternId({
        kind: "permission-denied",
        stage: "implement",
        worker: "implementer",
        detail: "tool Read, outside the workspace",
      }),
    );
    // The whole title stays in the signal, under `target`, for the session.
    expect(read.signals.map((s) => s.target)).toEqual(
      [log[0]?.payload, log[1]?.payload, log[2]?.payload].map(
        (p) => fieldsOf(p)["tool"],
      ),
    );
  });

  it("inside means under the workspace folder (a path prefix), not a name that contains it", () => {
    expect(
      toolLocation(
        `Read ${HOME}/t-aaaaaa/src/a.ts`,
        "t-aaaaaa",
        roots("t-aaaaaa"),
      ),
    ).toBe("inside");
    expect(
      toolLocation(`Read ${HOME}/t-aaaaaa`, "t-aaaaaa", roots("t-aaaaaa")),
    ).toBe("inside");
    expect(
      toolLocation(
        `Read ${HOME}/t-aaaaaa-old/src/a.ts`,
        "t-aaaaaa",
        roots("t-aaaaaa"),
      ),
    ).toBe("outside");
    expect(
      toolLocation(
        `Edit ${HOME}/t-aaaaaa/a.ts and /etc/hosts`,
        "t-aaaaaa",
        roots("t-aaaaaa"),
      ),
    ).toBe("outside");
    expect(toolLocation("Read src/a.ts", "t-aaaaaa", roots("t-aaaaaa"))).toBe(
      "no path",
    );
    // Without the roots: the segment /workspaces/<task>/.
    expect(
      toolLocation(`Read ${HOME}/t-aaaaaa/src/a.ts`, "t-aaaaaa", undefined),
    ).toBe("inside");
    expect(
      toolLocation(
        "Read /x/-workspaces-t-aaaaaa/tool-results/a.txt",
        "t-aaaaaa",
        undefined,
      ),
    ).toBe("outside");
  });

  it("no path of the machine in a pattern id, key or label; reasons and details are scrubbed", () => {
    const report = buildReport(
      extractSignals(
        [
          ...log,
          ev(
            "t-aaaaaa",
            "output.rejected",
            {
              visit: 1,
              attempt: 1,
              reason: "cannot read /planted/home-QX7/secret.txt: no such file",
            },
            at,
          ),
          ev("t-bbbbbb", "error", { during: "turn", message: "x" }, at),
        ],
        { ...OPTS, workspaceOf: roots },
      ),
      SETTINGS,
    );
    const visible = JSON.stringify(
      report.patterns.map((p) => ({
        id: p.id,
        key: p.key,
        label: p.label,
        rollup: p.rollup,
      })),
    );
    expect(visible).not.toContain("/planted");
    expect(visible).not.toContain("home-QX7");
    expect(
      report.patterns.find((p) => p.key.kind === "output-rejected")?.label,
    ).toBe(
      "output refused: cannot read <path> no such file (stage implement, worker implementer)",
    );
    expect(scrubPaths("copy C:\\Users\\x\\a.txt to ~/b and /c/d (e)")).toBe(
      "copy <path> to <path> and <path> (e)",
    );
  });
});

describe("command denials: the class of a command, and roll-ups", () => {
  it("the command label rule", () => {
    expect(commandClass('for n in 1 2 3; do rm "file $n"; done')).toBe(
      "shell for",
    );
    expect(commandClass("while true; do sleep 1; done")).toBe("shell while");
    expect(commandClass("(cd /tmp && ls)")).toBe("shell subshell");
    expect(commandClass("cat a.txt | grep -n x | head")).toBe("cat");
    expect(commandClass("cd /x && npm test")).toBe("cd");
    expect(commandClass("env VAR=1 npm test")).toBe("npm test");
    expect(
      commandClass('env -u HOME VAR=1 /usr/bin/python3 -c "print(1)"'),
    ).toBe("python3");
    expect(commandClass("env")).toBe("env");
    expect(commandClass("FOO=1 BAR=2 sudo -u ci git push --force")).toBe(
      "git push",
    );
    expect(commandClass('"/opt/my tools/run.sh" --fast')).toBe("run.sh");
    expect(commandClass("'/opt/my tools/run.sh'")).toBe("run.sh");
    expect(commandClass("cat README.md")).toBe("cat");
    expect(commandClass("npx eslint .")).toBe("npx eslint");
    expect(commandClass("npm run lint")).toBe("npm run");
    expect(commandClass("git -C /x status")).toBe("git");
    expect(commandClass("")).toBe("(empty command)");
  });

  /**
   * One implementation: the improvement report and the Numbers view of the control room group a
   * refused request by the same function, from `src/model/commands.ts` (decision 190).
   */
  it("the numbers group refused requests by the very same rule", () => {
    expect(commandClass).toBe(sharedCommandClass);
    const taskId = "t-aaaaaa";
    // Both sides are told where the workspace is, or neither is: what they must never do is
    // disagree, which is what happened while only the report knew the roots.
    const of = (
      payload: JsonObject,
      workspaceOf?: (task: string) => readonly string[],
    ) => {
      const options: SignalOptions = { ...OPTS };
      if (workspaceOf) options.workspaceOf = workspaceOf;
      const signal = extractSignals(
        [
          ev(
            taskId,
            "permission.decided",
            { decision: "denied", ...payload },
            at,
          ),
        ],
        options,
      )[0];
      const numbers = taskNumbers(
        taskId,
        [
          {
            type: "permission.decided",
            time: "2026-03-01T10:00:00Z",
            taskId,
            payload: { decision: "denied", ...payload },
          },
        ],
        workspaceOf ? { workspaceOf } : {},
      );
      return [signal?.detail, Object.keys(numbers.denials)[0]];
    };
    const payloads: JsonObject[] = [
      { tool: "Terminal", toolKind: "execute", command: "env VAR=1 npm test" },
      {
        tool: "Terminal",
        toolKind: "execute",
        command: "for n in 1 2; do rm $n; done",
      },
      { tool: `Read ${HOME}/${taskId}/src/a.ts`, toolKind: "read" },
      { tool: "Read /etc/hosts", toolKind: "read" },
      { tool: "Fetch https://example.com", toolKind: "fetch" },
      // A path of the shape a workspace has, in another home: inside only if nobody knows better.
      {
        tool: `Read /elsewhere/factories/f-9/workspaces/${taskId}/secret.txt`,
        toolKind: "read",
      },
    ];
    // The workspace reached through a link, as `workspaceSpellings` gives it.
    const rooted = (task: string) => [
      `/linked${HOME}/${task}`,
      `${HOME}/${task}`,
    ];
    for (const payload of payloads) {
      for (const workspaceOf of [undefined, rooted]) {
        const [improve, numbers] = of(payload, workspaceOf);
        expect(numbers, JSON.stringify(payload)).toBe(improve);
      }
    }
    // And the roots are what decide: the planted path is outside the workspace once they are known.
    expect(of(payloads[5]!, rooted)[1]).toBe(
      "tool Read, outside the workspace",
    );
    expect(of(payloads[5]!)[1]).toBe("tool Read, inside the workspace");
  });

  // The real report: 15 denials over 4 tasks in implement, no single command at the threshold.
  const commands: Array<[string, string]> = [
    ["t-aaaaaa", "cat src/a.ts"],
    ["t-bbbbbb", "cat /etc/hosts"],
    ["t-aaaaaa", "rm -rf dist"],
    ["t-cccccc", "rm out.txt"],
    ["t-bbbbbb", "sed -i '' s/a/b/ x.ts"],
    ["t-dddddd", "sed -n 1,5p y.ts"],
    ["t-aaaaaa", "cd .."],
    ["t-bbbbbb", "ls -la"],
    ["t-cccccc", "cp a b"],
    ["t-dddddd", "env"],
    ["t-aaaaaa", "perl -pi -e 's/a/b/' x"],
    ["t-bbbbbb", "python3 script.py"],
    ["t-cccccc", "test -f a"],
    ["t-dddddd", "npx eslint src"],
    ["t-aaaaaa", "for n in 1 2; do npm run build; done"],
  ];
  const log = () => [
    ...commands.map(([t, c]) => deniedCommand(t, c)),
    deniedCommand("t-eeeeee", "npm run lint"),
  ];

  it("no single command is a candidate; the roll-up is, with the total, the tasks and the top entries", () => {
    const report = buildReport(extractSignals(log(), OPTS), SETTINGS);
    expect(report.signals).toBe(16);
    const candidates = report.patterns.filter((p) => p.candidate);
    expect(candidates).toHaveLength(1);
    const roll = candidates[0]!;
    expect(roll.id).toBe(
      patternId({
        kind: "permission-denied",
        stage: "implement",
        rollup: true,
      }),
    );
    expect([roll.label, roll.count, roll.taskCount, roll.why]).toEqual([
      "permission denied, every kind together (stage implement) [roll-up of 13 patterns]",
      16,
      5,
      "rollup",
    ]);
    expect(roll.taskIds).toEqual([
      "t-aaaaaa",
      "t-bbbbbb",
      "t-cccccc",
      "t-dddddd",
      "t-eeeeee",
    ]);
    expect(roll.rollup?.members).toHaveLength(13);
    // The largest first (ties by id): the three seen twice, then two seen once.
    const top =
      roll.rollup?.top.map((t) => [
        t.label.replace(" (stage implement, worker implementer)", ""),
        t.count,
      ]) ?? [];
    expect(top.slice(0, 3).toSorted()).toEqual([
      ["permission denied: cat", 2],
      ["permission denied: rm", 2],
      ["permission denied: sed", 2],
    ]);
    expect(top.slice(3).map((t) => t[1])).toEqual([1, 1]);
    expect(
      report.patterns
        .filter((p) => !p.rollup)
        .map((p) => p.key.detail)
        .toSorted(),
    ).toEqual([
      "cat",
      "cd",
      "cp",
      "env",
      "ls",
      "npm run",
      "npx eslint",
      "perl",
      "python3",
      "rm",
      "sed",
      "shell for",
      "test",
    ]);
    // Another stage's denials are not in it, and one pattern alone is no roll-up.
    const other = buildReport(
      extractSignals(
        [
          ...log(),
          ev(
            "t-aaaaaa",
            "permission.decided",
            {
              tool: "T",
              toolKind: "execute",
              command: "cat x",
              decision: "denied",
            },
            { stage: "review", worker: "reviewer" },
          ),
        ],
        OPTS,
      ),
      SETTINGS,
    );
    expect(other.patterns.filter((p) => p.rollup).map((p) => p.count)).toEqual([
      16,
    ]);
  });

  it("a signal used through the roll-up is used for its member, and the other way round", () => {
    const signals = extractSignals(log(), OPTS);
    const first = buildReport(signals, SETTINGS);
    const roll = first.patterns.find((p) => p.rollup)!;
    const afterRoll = buildReport(signals, {
      ...SETTINGS,
      used: new Set(roll.eventIds),
    });
    expect(afterRoll.excluded.used).toBe(16);
    expect(afterRoll.patterns).toEqual([]);
    const cat = first.patterns.find((p) => p.key.detail === "cat")!;
    const afterCat = buildReport(signals, {
      ...SETTINGS,
      used: new Set(cat.eventIds),
    });
    expect(afterCat.patterns.some((p) => p.key.detail === "cat")).toBe(false);
    expect(afterCat.patterns.find((p) => p.rollup)?.count).toBe(14);
  });

  it("the session gets signals of every member, taken in turn, with each command's text", () => {
    const roll = buildReport(
      extractSignals(log(), OPTS),
      SETTINGS,
    ).patterns.find((p) => p.rollup)!;
    const shown = promptSignals(roll);
    expect(new Set(shown.map((s) => s.detail)).size).toBe(13);
    const prompt = firstPrompt({
      factoryName: "f",
      pattern: roll,
      files: ["factory.yaml"],
      factoryYaml: "name: f\n",
      maxTurns: 3,
    });
    for (const [, c] of commands) expect(prompt).toContain(`target: ${c}`);
    expect(prompt).toContain("This is a roll-up of 13 patterns");
    // More signals than the prompt shows: every member still appears.
    const many = Array.from({ length: 40 }, (_, i) =>
      deniedCommand(`t-${i % 2 ? "aaaaaa" : "bbbbbb"}`, "cat x"),
    );
    const big = buildReport(
      extractSignals([...many, ...log()], OPTS),
      SETTINGS,
    ).patterns.find((p) => p.rollup)!;
    expect(new Set(promptSignals(big).map((s) => s.detail)).size).toBe(13);
    expect(promptSignals(big)).toHaveLength(30);
  });
});

describe("a review loop: one pattern, keyed by the edge that sent the work back", () => {
  /** The real order of a loop (from a run of the fake agent): edge, visit, start, output. */
  function loop(task: string, rounds: number, findings: (v: number) => string) {
    const events = [
      ev(
        task,
        "edge.chosen",
        {
          scope: "root",
          from: "start",
          to: "implement",
          how: "code",
          options: [{ to: "implement" }],
          kickback: false,
        },
        { worker: "foreman" },
      ),
      ev(task, "visit.counted", { visit: 1, maxVisits: 5 }, at),
      ev(task, "stage.started", { visit: 1 }, at),
      ev(
        task,
        "output.accepted",
        { visit: 1, attempt: 1, outputs: { summary: "done" } },
        at,
      ),
    ];
    for (let v = 1; v <= rounds + 1; v += 1) {
      events.push(
        ev(
          task,
          "edge.chosen",
          {
            scope: "root",
            from: "implement",
            to: "review",
            how: "code",
            options: [{ to: "review" }],
            kickback: false,
          },
          { stage: "implement", worker: "foreman" },
        ),
        ev(
          task,
          "visit.counted",
          { visit: v, maxVisits: 5 },
          { stage: "review", worker: "reviewer" },
        ),
        ev(
          task,
          "stage.started",
          { visit: v },
          { stage: "review", worker: "reviewer" },
        ),
        ev(
          task,
          "output.accepted",
          {
            visit: v,
            attempt: 1,
            outputs:
              v <= rounds
                ? { approved: false, findings: findings(v) }
                : { approved: true },
          },
          { stage: "review", worker: "reviewer" },
        ),
      );
      if (v > rounds) break;
      const options = [
        { to: "implement", when: "The reviewer asked for changes." },
        { to: "end", when: "The reviewer approved." },
      ];
      events.push(
        ev(
          task,
          "edge.chosen",
          {
            scope: "root",
            from: "review",
            to: "implement",
            how: "model",
            choice: 1,
            reason: "changes requested",
            options,
            kickback: false,
          },
          { stage: "review", worker: "foreman" },
        ),
        ev(task, "visit.counted", { visit: v + 1, maxVisits: 5 }, at),
        ev(task, "stage.started", { visit: v + 1 }, at),
        ev(
          task,
          "output.accepted",
          { visit: v + 1, attempt: 1, outputs: { summary: "fixed" } },
          at,
        ),
      );
    }
    return events;
  }

  it("the loop is one pattern, not one per stage entered again", () => {
    const log = [
      ...loop("t-aaaaaa", 1, () => "the error message is missing"),
      ...loop("t-bbbbbb", 1, () => "no test"),
      ...loop("t-cccccc", 2, (v) => `round ${v}: still no test`),
    ];
    const report = buildReport(extractSignals(log, OPTS), SETTINGS);
    expect(
      report.patterns.map((p) => [p.label, p.count, p.taskIds, p.candidate]),
    ).toEqual([
      [
        "work sent back: review -> implement (stage review)",
        4,
        ["t-aaaaaa", "t-bbbbbb", "t-cccccc"],
        true,
      ],
    ]);
    const p = report.patterns[0]!;
    expect(p.id).toBe(
      patternId({
        kind: "rework",
        stage: "review",
        detail: "review -> implement",
      }),
    );
    // The id is the visit.counted's (as before); the edge and the reviewer's output are related.
    expect(p.signals.map((s) => s.related?.length)).toEqual([2, 2, 2, 2]);
  });

  it("each signal carries the sending stage's accepted output of that visit, cut when long", () => {
    const long = "x".repeat(3000);
    const log = [
      ...loop("t-aaaaaa", 2, (v) =>
        v === 1 ? "the error message is missing" : long,
      ),
    ];
    const signals = extractSignals(log, OPTS);
    expect(signals.map((s) => s.excerpt)).toEqual([
      'visit 2 of implement, at most 5\nedge taken: The reviewer asked for changes.\nwhy: changes requested\nreview\'s accepted output (visit 1): { "approved": false, "findings": "the error message is missing" }',
      expect.stringMatching(
        /^visit 3 of implement, at most 5\nedge taken: The reviewer asked for changes\.\nwhy: changes requested\nreview's accepted output \(visit 2\): \{ "approved": false, "findings": "x+… \[cut: \d+ more characters\]$/,
      ),
    ]);
    expect((signals[1]?.excerpt ?? "").length).toBeLessThan(1700);
  });

  it("an edge counts for the visit it led to only: a later re-entry with no edge is its own signal", () => {
    const log = [
      ...loop("t-aaaaaa", 1, () => "no test"),
      ev(
        "t-aaaaaa",
        "visit.counted",
        { visit: 3, maxVisits: 5 },
        { stage: "review", worker: "reviewer" },
      ),
    ];
    expect(
      extractSignals(log, OPTS).map((s) => [s.kind, s.detail ?? null]),
    ).toEqual([
      ["rework", "review -> implement"],
      ["rework", null],
    ]);
  });

  it("a denied command's text is cut in the prompt", () => {
    const [s] = extractSignals(
      [deniedCommand("t-aaaaaa", `cat <<EOF\n${"y".repeat(5000)}\nEOF`)],
      OPTS,
    );
    const line = signalText(s!, 40_000);
    expect(line).toMatch(
      /target: cat <<EOF[\s\S]*… \[cut: \d+ more characters\]$/,
    );
    expect(line.length).toBeLessThan(1200);
  });

  it("a person kicking the work back is a kickback, not also rework; it carries the output too", () => {
    const t = "t-aaaaaa";
    const log = [
      ev(t, "visit.counted", { visit: 1, maxVisits: 5 }, at),
      ev(
        t,
        "output.accepted",
        { visit: 1, attempt: 1, outputs: { summary: "first" } },
        at,
      ),
      ev(
        t,
        "gate.answered",
        {
          gateId: "g-1",
          gate: "ship",
          choice: "reject",
          text: "too big",
          by: "human",
          channel: "cli",
        },
        { stage: "implement" },
      ),
      ev(
        t,
        "edge.chosen",
        {
          scope: "root",
          from: "implement",
          to: "implement",
          how: "model",
          options: [],
          kickback: true,
        },
        { stage: "implement", worker: "foreman" },
      ),
      ev(t, "visit.counted", { visit: 2, maxVisits: 5 }, at),
    ];
    const signals = extractSignals(log, OPTS);
    expect(signals.map((s) => [s.kind, s.detail, s.excerpt])).toEqual([
      [
        "kickback",
        "back to implement",
        'answer "reject": too big\nimplement\'s accepted output (visit 1): { "summary": "first" }',
      ],
    ]);
  });
});
