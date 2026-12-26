/** The failed tests of a Vitest JSON report, for the issue about a red run of the history's replay. */
import { z } from "zod";
import { namer } from "./time-budget.ts";

/** What this needs of a report. */
const FailureReport = z.object({
  testResults: z.array(
    z.object({
      name: z.string(),
      status: z.string().optional(),
      message: z.string().optional(),
      assertionResults: z.array(
        z.object({
          status: z.string(),
          fullName: z.string().optional(),
          failureMessages: z.array(z.string()).nullish(),
        }),
      ),
    }),
  ),
});

export interface Failure {
  readonly file: string;
  /** The test's name with the names it is grouped under; absent when the file itself failed. */
  readonly test?: string;
  readonly message: string;
}

/** The failed tests of a report, each file by its path from `root`, the checkout CI ran in. */
export function failuresOf(text: string, root: string): Failure[] {
  const report = FailureReport.parse(JSON.parse(text));
  const nameOf = namer(report, root, new Set());
  return report.testResults.flatMap((result): Failure[] => {
    const file = nameOf(result.name);
    const failed = result.assertionResults.filter(
      ({ status }) => status === "failed",
    );
    // A file that cannot be loaded, or whose clean-up fails, has no failed test of its own.
    if (failed.length === 0)
      return result.status === "failed"
        ? [{ file, message: result.message ?? "" }]
        : [];
    return failed.map(({ fullName, failureMessages }) => ({
      file,
      test: fullName ?? "a test without a name",
      message: (failureMessages ?? []).join("\n"),
    }));
  });
}
