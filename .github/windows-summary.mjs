// Discovery only: summarises a vitest JSON report by file, for the Windows job's log and its
// step summary. Usage: node .github/windows-summary.mjs <report.json> <title>
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';

const [file, title = 'Unit tests'] = process.argv.slice(2);
if (!file || !existsSync(file)) {
  console.log(`no report at ${file}`);
  process.exit(0);
}
const report = JSON.parse(readFileSync(file, 'utf8'));
const lines = [];
lines.push(`## ${title}`);
lines.push('');
const files = report.testResults;
const failedFiles = files.filter(
  (r) => r.status === 'failed' || r.assertionResults.some((a) => a.status === 'failed'),
).length;
lines.push(
  `Files: ${failedFiles} failed of ${files.length}. ` +
    `Tests: ${report.numFailedTests} failed, ${report.numPassedTests} passed, ` +
    `${report.numPendingTests} skipped (${report.numTotalTests}).`,
);
lines.push('');
const firstLine = (text) =>
  String(text ?? '')
    .replace(/\u001b\[[0-9;]*m/g, '')
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l !== '')
    ?.slice(0, 240) ?? '';
for (const result of report.testResults) {
  const failed = result.assertionResults.filter((a) => a.status === 'failed');
  if (result.status !== 'failed' && failed.length === 0) continue;
  const name = relative(process.cwd(), result.name).replaceAll('\\', '/');
  lines.push(`### ${name}: ${failed.length} failed of ${result.assertionResults.length}`);
  if (failed.length === 0) lines.push(`- (file) ${firstLine(result.message)}`);
  for (const a of failed) lines.push(`- ${a.fullName}: ${firstLine(a.failureMessages?.[0])}`);
  lines.push('');
}
const text = lines.join('\n');
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
