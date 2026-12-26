// @module-tag protection
/**
 * Where the control room can act, and where it cannot. The reading API and every read of the server
 * of `ofs ui` reach no human-only module and no module that runs tasks. The server acts through one
 * folder, `src/app/server/act/`: the only place of it that may reach the
 * human-only modules, reached by nothing but the one line of `server.ts` that loads it, and taking
 * from those modules the two functions that answer a gate and nothing that runs a task. (That the
 * page writes no log text as markup is checked in `app/`: `app/quality/source-rules.ts` and
 * `app/src/page-source.test.ts`.)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../../src");

/**
 * Every relative module reached from `entries` at run time: static `from`, bare `import '…'` and
 * dynamic `import('…')`. `import type` / `export type` lines are skipped: TypeScript erases them,
 * so they load nothing (e.g. `cli/context.ts` names `RuntimeOptions` as a type only). A file that
 * `not` names is not entered: what lies behind it is not reached through it.
 */
function reach(
  entries: string[],
  options: { types?: boolean; not?: (file: string) => boolean } = {},
): string[] {
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file) || options.not?.(file) === true) return;
    seen.add(file);
    const text = readFileSync(file, "utf8");
    const specs = [
      ...text.matchAll(
        options.types
          ? /^\s*(?:import|export)[^'"]*?from\s+['"](\.[^'"]+)['"]/gm
          : /^\s*(?:import|export)(?!\s+type\s)[^'"]*?from\s+['"](\.[^'"]+)['"]/gm,
      ),
      ...text.matchAll(/^\s*import\s+['"](\.[^'"]+)['"]/gm),
      ...text.matchAll(/\bimport\(\s*['"](\.[^'"]+)['"]\s*\)/g),
    ].map((m) => {
      const spec = m[1];
      // Every pattern above captures the specifier, so a match without one is a broken pattern.
      if (spec === undefined) throw new Error(`no specifier in ${m[0]}`);
      return spec;
    });
    for (const spec of specs)
      visit(join(dirname(file), spec.replace(/\.js$/, ".ts")));
  };
  for (const entry of entries) visit(entry);
  return [...seen]
    .map((f) => f.slice(SRC.length + 1).replaceAll("\\", "/"))
    .toSorted();
}

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory()
      ? files(p, ext)
      : ext.test(name)
        ? [p]
        : [];
  });
}

const HUMAN_ONLY = [
  "runtime/human.ts",
  "runtime/label.ts",
  "runtime/draft.ts",
  "runtime/automation-file.ts",
  "runtime/bench-queue.ts",
  "runtime/bench-decide.ts",
  "measure/label-write.ts",
  "exec/gates.ts",
  "exec/interventions.ts",
  "exec/pause-write.ts",
  "runtime/reopen.ts",
  "exec/reopen.ts",
  "exec/message-send.ts",
  "exec/factory-accept.ts",
  "exec/index.ts",
  // The CLI modules that reach the human-only ones (371).
  "cli/human-terminal.ts",
  "cli/report-error.ts",
];
const RUNS_TASKS = [
  "runtime/runtime.ts",
  "runtime/run.ts",
  "exec/executor.ts",
  "exec/fake-agent.ts",
  "ui/fixture/make-fixture-home.ts",
];
/** Starts a proposing task, or writes a proposal record: the Improve view reads, and nothing else. */
const WRITES_PROPOSALS = ["improve/record-write.ts", "runtime/improve.ts"];

/** The command that starts the control room. */
const UI = join(SRC, "cli/commands/ui.ts");

/** The acting folder of the new server, and whether a file is in it. */
const ACT = join(SRC, "app/server/act");
/** Whether a file is in it; `sep`, since Windows joins a path with a backslash. */
const inAct = (file: string) => file.startsWith(`${ACT}${sep}`);

describe("import graph of the control room", () => {
  it("reaches no human-only module and nothing that runs a task, but through the acting folder", () => {
    const entries = [
      ...files(join(SRC, "ui/server"), /\.ts$/),
      ...files(join(SRC, "app/server"), /\.ts$/).filter((f) => !inAct(f)),
      UI,
      // The process `ofs start --serve` runs the server in: the server, and nothing of the runner.
      join(SRC, "cli/actions/control-room.ts"),
      join(SRC, "cli/actions/serve.ts"),
    ];
    expect(entries.length).toBeGreaterThanOrEqual(8);
    const reached = reach(entries, { not: inAct });
    // The command loads the server of the control room only when that is what is asked for.
    expect(reach([UI])).toContain("app/server/server.ts");
    // The walk follows imports for real: it reaches the read layer and the store.
    expect(reached).toContain("runtime/read.ts");
    expect(reached).toContain("exec/store.ts");
    // The Improve view's read functions are reached; nothing that proposes or records is.
    expect(reached).toContain("improve/read.ts");
    for (const file of [...HUMAN_ONLY, ...RUNS_TASKS, ...WRITES_PROPOSALS])
      expect(reached, file).not.toContain(file);
    expect(reached).not.toContain("runtime/api.ts");
    // Not even a type-only import leads to a human-only module or to a module that writes a record.
    const withTypes = reach(entries, { types: true, not: inAct });
    for (const file of [
      ...HUMAN_ONLY,
      "improve/record-write.ts",
      "runtime/improve.ts",
    ])
      expect(withTypes, file).not.toContain(file);
  });

  it("reaches the acting folder from one line of server.ts, which a read-only server does not run", () => {
    const naming = files(SRC, /\.ts$/)
      .filter((file) => !inAct(file))
      .flatMap((file) =>
        readFileSync(file, "utf8")
          .split("\n")
          .filter((line) =>
            /(?:from\s+|import\s*\(\s*|import\s+)["']\.[^"']*\/act\/[^"']*["']/.test(
              line,
            ),
          )
          .map(
            (line) =>
              `${file.slice(SRC.length + 1).replaceAll("\\", "/")}: ${line.trim()}`,
          ),
      );
    expect(naming).toEqual([
      'app/server/server.ts: const { mountAct } = await import("./act/mount.js");',
    ]);
    // The line stands where a server that was started read-only does not come.
    expect(readFileSync(join(SRC, "app/server/server.ts"), "utf8")).toMatch(
      /if \(token === undefined\)[\s\S]{0,200}?else \{\s*const \{ mountAct \} = await import\("\.\/act\/mount\.js"\);/,
    );
  });
});

describe("imports of the acting folder", () => {
  it("takes from the runtime what its acts call, and nothing else", () => {
    const acting = files(ACT, /\.ts$/);
    expect(reach(acting)).toContain("runtime/human.ts");
    expect(reach(acting)).toContain("runtime/delegate.ts");
    // What the folder itself names of the runtime, the executor, the registry and the command line.
    const taken = acting
      .flatMap((file) => [
        ...readFileSync(file, "utf8").matchAll(
          /^import (?!type )\{([^}]*)\} from "(?:\.\.\/)+((?:runtime|exec|cli|harness|improve|registry)\/[^"]+)\.js";/gm,
        ),
      ])
      .flatMap(([, names = "", from = ""]) =>
        names
          .split(",")
          .map((name) => name.trim())
          .filter((name) => name !== "" && !name.startsWith("type "))
          .map((name) => `${from}: ${name}`),
      )
      .toSorted();
    expect([...new Set(taken)]).toEqual([
      "exec/criteria: criteriaOf",
      "exec/errors: UnknownTaskError",
      "exec/gates: GateAnswerError",
      "exec/home: ofsHome",
      "exec/home: withEnvFile",
      "exec/ids: shortId",
      "exec/interventions: InterventionError",
      // Recording a check of a merged change (`act/qa.ts`): its error, and the one function.
      "exec/qa-ask: QaError",
      "exec/task-name: renameProblem",
      "exec/task-name: tooLongTitle",
      // Dismissing a proposal (`act/improve.ts`): the loop's error, and the one function.
      "improve/record-write: ImproveError",
      "registry/config: MachineConfigError",
      "registry/config: readConfig",
      // How many tasks run at once (`act/settings.ts`), which has no command.
      "registry/config: updateConfig",
      "registry/registry: RegistryError",
      "registry/registry: mapCheckout",
      "registry/registry: registerFactory",
      // The factory whose queue is changed (`act/queue.ts`), found as `ofs queue` finds it.
      "registry/registry: selectFactory",
      "runtime/actor: personActor",
      // The session a change of the queue is of, when an agent started the server.
      "runtime/agent-marker: agentSession",
      "runtime/api: startTask",
      "runtime/ask-automation: askToRun",
      "runtime/automation-file: AutomationFileError",
      "runtime/automation-file: NoAutomationError",
      "runtime/automation-file: ReadFromBranchError",
      "runtime/automation-file: nameTaken",
      "runtime/automation-file: planComplaints",
      "runtime/automation-file: planCreate",
      "runtime/automation-file: planSwitch",
      // A benchmark run (`act/bench.ts`): written down here, and run by the runner.
      "runtime/bench-queue: cancelBenchRun",
      "runtime/bench-queue: hurryBenchRun",
      "runtime/bench-queue: queueBenchRun",
      "runtime/delegate-accept: acceptFactoryChangeAsDelegate",
      // A delegate's commands for a task, each held to `delegates.<name>.commands`.
      "runtime/delegate-commands: answerNearMatchAsDelegate",
      "runtime/delegate-commands: answerVersionAsDelegate",
      "runtime/delegate-commands: cancelTaskAsDelegate",
      "runtime/delegate-commands: pauseTaskAsDelegate",
      "runtime/delegate-commands: reopenTaskAsDelegate",
      "runtime/delegate-commands: resolveTaskAsDelegate",
      "runtime/delegate-commands: resumeTaskAsDelegate",
      "runtime/delegate-commands: retryTaskAsDelegate",
      "runtime/delegate-commands: sendMessageAsDelegate",
      "runtime/delegate: DelegateError",
      "runtime/delegate: answerGateAsDelegate",
      "runtime/draft: DraftError",
      "runtime/draft: DraftInvalidError",
      "runtime/draft: checkDraft",
      "runtime/draft: publishDraft",
      "runtime/factory-slots: runLimits",
      "runtime/factory-slots: slotsBeside",
      "runtime/human: HumanOnlyError",
      "runtime/human: acceptFactoryChange",
      // What a person says of a released version (`act/version.ts`).
      "runtime/human: answerVersion",
      "runtime/human: cancelTask",
      "runtime/human: dismissImprovement",
      "runtime/human: giveAnswer",
      "runtime/human: pauseTask",
      "runtime/human: reopenTask",
      "runtime/human: resumeTask",
      "runtime/human: retryTask",
      "runtime/human: sendMessage",
      "runtime/label: labelSample",
      // A field of a new task that is wrong, which the page says in its own words.
      "runtime/new-task: NewTaskError",
      "runtime/qa: recordQa",
      "runtime/records: LookupError",
      // A new name, which whoever may start a task may give (1016).
      "runtime/rename: renameTask",
      "runtime/resolve: answerNearMatch",
      "runtime/resolve: resolveTask",
      "runtime/runtime: FactoryNotRunnableError",
      "runtime/runtime: openRuntime",
      "runtime/stop-asked: readStopAsked",
    ]);
    // No other form of import hides a name from the list above.
    for (const file of acting)
      expect(readFileSync(file, "utf8"), file).not.toMatch(
        /import\s*\(|import \* as|^import [A-Za-z_$]+ from "\./m,
      );
  });
});

describe("the context of a command", () => {
  it("names runtime.ts by a type-only import alone", () => {
    expect(readFileSync(join(SRC, "cli/context.ts"), "utf8")).toMatch(
      /^import type \{ RuntimeOptions \} from ["']\.\.\/runtime\/runtime\.js["'];$/m,
    );
    expect(readFileSync(join(SRC, "cli/context.ts"), "utf8")).not.toMatch(
      /^import (?!type )/m,
    );
  });
});

describe("the walk these tests are made with", () => {
  it("does find human.ts from the fixture script (control)", () => {
    expect(reach([join(SRC, "ui/fixture/make-fixture-home.ts")])).toContain(
      "runtime/human.ts",
    );
  });
});
