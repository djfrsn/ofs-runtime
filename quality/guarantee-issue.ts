/**
 * The issue that asks for a fix of a broken guarantee of this repository (`guarantees.yaml`,
 * docs/stress.md), from what `node guarantees/check.mjs --json` printed.
 */
import { z } from "zod";
import { type FixIssue, plain } from "./fix-issue.ts";

const findingSchema = z.object({
  id: z.string(),
  kind: z.string(),
  status: z.enum(["kept", "broken", "error"]),
  says: z.string(),
  measured: z.number().nullable(),
  limit: z.number().optional(),
  pin: z.number().nullable().optional(),
  unit: z.string(),
  message: z.string(),
  command: z.string(),
});
const reportSchema = z.object({
  version: z.literal(1),
  findings: z.array(findingSchema),
  errors: z.array(z.string()),
});

export type Finding = z.infer<typeof findingSchema>;
export type GuaranteeReport = z.infer<typeof reportSchema>;

export function parseGuaranteeReport(text: string): GuaranteeReport {
  return reportSchema.parse(JSON.parse(text));
}

/** The seed and the sizes a scenario ends its message with (stress/lib/report.mjs). */
const SETTINGS = /\[((?:OFS_STRESS_[A-Z_]+=\d+ ?)+)\]/;

/** The line that runs the guarantee again, with the seed and the sizes it broke with. */
export function runAgain({ id, message }: Finding): string {
  const settings = SETTINGS.exec(message)?.[1];
  const check = `node guarantees/check.mjs --only ${id}`;
  return settings === undefined ? check : `${settings} ${check}`;
}

/** The command that has the forge check the guarantee on a branch, with the seed it broke with. */
function onTheForge({ id, message }: Finding): string {
  const seed = /\bOFS_STRESS_SEED=(\d+)/.exec(message)?.[1];
  const run = `gh workflow run guarantees.yml --ref <branch> -f only=${id}`;
  return seed === undefined ? run : `${run} -f seed=${seed}`;
}

/** What was measured and its limit; a scenario's own numbers are in its message. */
function numbers({ kind, measured, limit, pin, unit }: Finding): string {
  const bound = limit ?? pin;
  const told = measured === null ? "nothing" : `${measured} ${unit}`;
  return kind === "stress" || kind === "replay"
    ? `The scenario ran for ${told}; it may take ${bound} ${unit}.`
    : `Measured: ${told}. The limit: ${bound} ${unit}.`;
}

/** The title is the same for every run that finds the guarantee broken. */
export function guaranteeIssue(finding: Finding, run: string): FixIssue {
  const { id, says, message } = finding;
  return {
    title: `Keep the guarantee ${id}`,
    body: `This project promises (\`guarantees.yaml\`, \`${id}\`): ${says}

It is broken. Seen in ${run}:

\`${plain(message)}\`

${numbers(finding)}

Run it again from the same seed, after \`npm run build\`:

\`\`\`sh
${runAgain(finding)}
\`\`\`

The seed repeats what the scenario plans, not the exact order in which the machine does it, so a rare fault may need several runs (docs/stress.md). Find the cause in the runtime and mend it there, with a test that fails without the change. Loosen no limit in \`guarantees.yaml\` and let no scenario in \`stress/\` check less. Run the command three times with the change, and say in the summary what the cause was and the shortest way to see it.

A pull request does not check the guarantees. Once the branch is on the forge, this has it check the guarantee there and report it in the summary of the run:

\`\`\`sh
${onTheForge(finding)}
\`\`\`

## Acceptance criteria

1. Given the conditions this guarantee broke under, when the forge checks it on the change, then it is reported as kept.
2. Given everything this project promises, when the change lands, then each promise is as strict as before and is checked as thoroughly.
`,
  };
}
