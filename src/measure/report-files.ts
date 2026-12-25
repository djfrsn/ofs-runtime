import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { FactoryPaths } from "../exec/home.js";
import { benchRunDir } from "./paths.js";
import { renderMarkdown, type BenchReport } from "./report.js";
import { withoutGrades } from "./report-grades.js";

/** A benchmark run's report on disk: `report.json` and `report.md` in the run's folder. */

/** Writes the file whole or not at all: a reader never finds half of it. */
export function writeAtomic(file: string, text: string): void {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, file);
}

/** The files of a written report. */
export interface ReportFiles {
  json: string;
  markdown: string;
}

/** Writes `report.json` and `report.md` to `factories/<id>/bench/runs/<run-id>/`. */
export function writeReport(
  bench: FactoryPaths,
  report: BenchReport,
): ReportFiles {
  const dir = benchRunDir(bench, report.runId);
  mkdirSync(dir, { recursive: true });
  const json = join(dir, "report.json");
  const markdown = join(dir, "report.md");
  writeAtomic(json, `${JSON.stringify(report, null, 2)}\n`);
  writeAtomic(markdown, renderMarkdown(report));
  return { json, markdown };
}

export function readReport(
  bench: FactoryPaths,
  runId: string,
): BenchReport | undefined {
  const file = join(benchRunDir(bench, runId), "report.json");
  if (!existsSync(file)) return undefined;
  // Only `writeReport` writes this file, whole or not at all.
  const report: BenchReport = JSON.parse(readFileSync(file, "utf8"));
  return withoutGrades(report);
}
