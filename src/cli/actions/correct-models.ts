/**
 * The work of `scripts/correct-models.mjs`, which runs it from the build, and of its old spelling
 * `ofs correct-models`; `src/cli/commands/correct-models.ts` declares that.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { costTotalsText, type TurnCostTotals } from "../../exec/turn-cost.js";
import type { CostSum } from "../../numbers/index.js";
import { chooseFactory } from "../../runtime/choose-factory.js";
import {
  correctModels,
  type CorrectionResult,
} from "../../runtime/correct-models.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { json, withRuntime } from "../shared.js";

/** How the script is run, in a checkout of this repository. */
export const SCRIPT = "node scripts/correct-models.mjs";

export interface CorrectModelsFlags {
  /** `--add`: write the corrections; without it nothing changes. */
  add?: boolean;
  factory?: string;
  json?: boolean;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** A sum in the words `ofs show` has for one. */
function costText(turns: number, cost: CostSum): string {
  const { reported, estimated, notReported } = cost;
  const totals: TurnCostTotals = { turns, reported, estimated, notReported };
  if (cost.usd !== null) totals.reportedUsd = cost.usd;
  if (cost.estimatedUsd !== null) totals.estimatedUsd = cost.estimatedUsd;
  return costTotalsText(totals);
}

/** What moves, by model, and whether it was added. */
function resultText(
  result: CorrectionResult,
  where: string,
  file: string,
  added: boolean,
): string {
  const { turns, tasks, cost, models } = result;
  if (turns === 0)
    return `nothing to correct in ${where}: every turn of these sessions stands under the model the file names\n`;
  const lines = [
    `${added ? "corrected" : "would correct"} ${plural(turns, "turn")} of ${plural(tasks, "task")} in ${where}; cost that moves: ${costText(turns, cost)}`,
    ...models.map(
      (move) =>
        `  ${move.from ?? "(no model recorded)"} -> ${move.to}: ${plural(move.turns, "turn")}, ${costText(move.turns, move.cost)}`,
    ),
  ];
  if (!added)
    lines.push(`nothing was added; add it with: ${SCRIPT} ${file} --add`);
  return `${lines.join("\n")}\n`;
}

export function correctModelsAction(
  context: CliContext,
  file: string,
  flags: CorrectModelsFlags,
): Promise<void> {
  return withRuntime(context, async (runtime) => {
    const { io } = context;
    let text: string;
    try {
      text = readFileSync(resolve(runtime.cwd, file), "utf8");
    } catch {
      io.stderr(`error: ${file}: no such file, or it cannot be read\n`);
      return EXIT.usage;
    }
    const factory = await chooseFactory(runtime, flags.factory);
    const add = flags.add === true;
    const result = correctModels(runtime, factory, text, add);
    if (result.problems.length > 0) {
      for (const problem of result.problems)
        io.stderr(`error: ${file}: ${problem}\n`);
      io.stderr("nothing was added\n");
      return EXIT.usage;
    }
    const { turns, tasks, cost, models } = result;
    if (flags.json === true)
      json(io, { factory: factory.id, added: add, turns, tasks, cost, models });
    else io.stdout(resultText(result, factory.name, file, add));
    return EXIT.ok;
  });
}
