import type { Command } from "commander";
import {
  invocationRuntimeOptions,
  type CliCommand,
  type CliIO,
} from "../context.js";
import {
  computeAgreement,
  findScorer,
  notWiredMeasureDeps,
  readHumanLabels,
  scoreTask,
  targetLabel,
  writeAgreement,
  type AgreementRecord,
  type MeasureDeps,
  type MeasureFactory,
  type ScoreResult,
  type ScoreTaskOptions,
} from "../../measure/index.js";
import { runtimeMeasureDeps } from "../../runtime/measure.js";
import { taskNamed } from "../../runtime/records.js";

const pct = (v: number | null): string =>
  v === null ? "n/a" : `${Math.round(v * 100)}%`;

function scoreLine(r: ScoreResult): string {
  const head = `${r.scorer} on ${targetLabel(r.target)}`;
  const marker = r.validated ? "validated" : "unvalidated";
  switch (r.status) {
    case "scored":
    case "already-scored": {
      const again =
        r.status === "already-scored"
          ? " (already scored under this rubric; --force to score again)"
          : "";
      return `${head}: ${r.label} (score ${r.score}, ${r.passed ? "pass" : "fail"}, passing score ${r.passingScore}) [${marker}]${again}${r.reason ? `\n  reason: ${r.reason}` : ""}`;
    }
    case "not-sampled":
      return `${head}: not sampled (${r.reason ?? ""})`;
    case "failed":
    case "no-model":
      return `${head}: no score: ${r.reason ?? ""}`;
  }
}

function agreementText(r: AgreementRecord, file: string): string {
  const kappa = r.kappa === null ? "n/a" : r.kappa.toFixed(2);
  const lines = [
    `${r.scorer}: n=${r.n}, agreement ${pct(r.agreement)}, Cohen's kappa ${kappa}: ${r.validated ? "validated" : "unvalidated"}`,
    `  thresholds: n >= ${r.thresholds.minSamples}, agreement >= ${pct(r.thresholds.minAgreement)} (x-ofs.validation on the scorer)`,
  ];
  if (r.unmatched.length > 0)
    lines.push(
      `  no judge label under the current rubric for: ${r.unmatched.join(", ")}`,
    );
  lines.push(`  record: ${file}`);
  return lines.join("\n");
}

async function withFactory(
  io: CliIO,
  setExitCode: (code: number) => void,
  deps: MeasureDeps,
  selector: string | undefined,
  fn: (f: MeasureFactory) => Promise<void>,
): Promise<void> {
  let opened: MeasureFactory | undefined;
  try {
    opened = await deps.openFactory(selector);
    await fn(opened);
  } catch (error) {
    io.stderr(`${error instanceof Error ? error.message : String(error)}\n`);
    setExitCode(1);
  } finally {
    await opened?.close();
  }
}

/**
 * `ofs score <task> [--scorer <name>]`: scores a finished task with the factory's scorers.
 * `ofs score agreement <scorer> --labels <file>`: compares human labels with the judge's.
 */
export function createScoreCommand(
  deps: MeasureDeps = notWiredMeasureDeps,
): CliCommand {
  return {
    register(program, { io, setExitCode }) {
      const score = program
        .command("score")
        .description(
          "Score a finished task with the factory's scorers (LLM judges; unvalidated until `ofs score agreement` validates them)",
        )
        .argument(
          "<task>",
          "task id, e.g. t-k3m9qa, or a ticket key only one task of the factory carries",
        )
        .option(
          "--scorer <name>",
          "only this scorer (slug or name); a named scorer ignores samplingRate",
        )
        .option(
          "--factory <name-or-dir>",
          "the factory (default: the factory of the current directory)",
        )
        .option(
          "--ignore-sampling",
          "score even tasks that samplingRate leaves out",
        )
        .option(
          "--force",
          "score again targets already scored under the current rubric",
        )
        .option("--json", "print the results as JSON")
        .action(
          async (
            task: string,
            opts: {
              scorer?: string;
              factory?: string;
              ignoreSampling?: boolean;
              force?: boolean;
              json?: boolean;
            },
          ) => {
            await withFactory(
              io,
              setExitCode,
              deps,
              opts.factory,
              async (f) => {
                // A task id or a ticket key only one task of this factory carries (D-key-2).
                const taskId = taskNamed(f.store, task, f.factory.name).id;
                const driver = f.createDriver({ kind: "judge" });
                try {
                  const scoring: ScoreTaskOptions = {
                    factory: f.factory,
                    store: f.store,
                    taskId,
                    driver,
                  };
                  if (opts.scorer !== undefined) scoring.scorer = opts.scorer;
                  if (opts.ignoreSampling) scoring.ignoreSampling = true;
                  if (opts.force) scoring.force = true;
                  if (f.defaultHarnessType !== undefined)
                    scoring.defaultHarnessType = f.defaultHarnessType;
                  const results = await scoreTask(scoring);
                  if (opts.json)
                    io.stdout(`${JSON.stringify(results, null, 2)}\n`);
                  else if (results.length === 0)
                    io.stdout(`no scorer applies to task ${taskId}\n`);
                  else for (const r of results) io.stdout(`${scoreLine(r)}\n`);
                  setExitCode(
                    results.some(
                      (r) => r.status === "failed" || r.status === "no-model",
                    )
                      ? 1
                      : 0,
                  );
                } finally {
                  await driver.close();
                }
              },
            );
          },
        );

      score
        .command("agreement")
        .description(
          "Compare human labels with the judge's labels and record whether the scorer is validated",
        )
        .argument("<scorer>", "scorer slug or name")
        .requiredOption(
          "--labels <file>",
          "YAML or JSON mapping of task ids (or <task>/<target>) to labels, written by a human",
        )
        .option(
          "--factory <name-or-dir>",
          "the factory (default: the factory of the current directory)",
        )
        .option("--json", "print the agreement record as JSON")
        .action(async (selector: string, _own: unknown, command: Command) => {
          // `score` sees the whole command line first and keeps the flags it also declares.
          const opts = command.optsWithGlobals<{
            labels: string;
            factory?: string;
            json?: boolean;
          }>();
          await withFactory(io, setExitCode, deps, opts.factory, async (f) => {
            const scorer = findScorer(f.factory, selector);
            const record = computeAgreement({
              store: f.store,
              scorer,
              human: readHumanLabels(opts.labels),
            });
            const file = writeAgreement(f.store.paths, record);
            io.stdout(
              opts.json
                ? `${JSON.stringify(record, null, 2)}\n`
                : `${agreementText(record, file)}\n`,
            );
            setExitCode(0);
          });
        });
    },
  };
}

/** The command as the CLI registers it: connected to the runtime assembly of this invocation. */
export const scoreCommand: CliCommand = {
  register(program, context) {
    createScoreCommand(
      runtimeMeasureDeps(invocationRuntimeOptions(context.options)),
    ).register(program, context);
  },
};
