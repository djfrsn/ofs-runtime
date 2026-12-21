// Summarises a Vitest JSON report by file for the Windows job's log and step summary.
// Usage: node .github/windows-summary.mjs <report.json> <title>
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';

const [file, title = 'Unit tests'] = process.argv.slice(2);
if (!file || !existsSync(file)) {
  console.log('No Vitest JSON report found.');
  process.exit(0);
}

const report = JSON.parse(readFileSync(file, 'utf8'));
const nameOf = (result) => relative(process.cwd(), result.name).replaceAll('\\', '/');
const failures = report.testResults
  .map((result) => ({
    result,
    assertions: result.assertionResults.filter((a) => a.status === 'failed'),
  }))
  .filter(({ result, assertions }) => result.status === 'failed' || assertions.length > 0);

const slowest = report.testResults
  .filter(({ startTime, endTime, assertionResults }) =>
    Number.isFinite(startTime) &&
    Number.isFinite(endTime) &&
    assertionResults.some((a) => a.status === 'passed' || a.status === 'failed'),
  )
  .map((result) => ({ name: nameOf(result), duration: result.endTime - result.startTime }))
  .filter(({ duration }) => Number.isFinite(duration) && duration > 0)
  .sort((a, b) => b.duration - a.duration || a.name.localeCompare(b.name))
  .slice(0, 10);

const firstLine = (text) =>
  String(text ?? '')
    .replace(/\u001b\[[0-9;]*m/g, '')
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l !== '')
    ?.slice(0, 240) ?? '';

const oneLine = (value) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ');
// Escape Markdown punctuation in values supplied by the test report.
const markdownText = (value) => oneLine(value).replace(/[!-/:-@\[-`{-~]/g, '\\$&');

function render(text) {
  const lines = [
    `## ${text(title)}`,
    '',
    `Files: ${failures.length} failed of ${report.testResults.length}. ` +
      `Tests: ${text(report.numFailedTests)} failed, ${text(report.numPassedTests)} passed, ` +
      `${text(report.numPendingTests)} skipped (${text(report.numTotalTests)}).`,
    '',
  ];
  for (const { result, assertions } of failures) {
    lines.push(`### ${text(nameOf(result))}: ${assertions.length} failed of ${result.assertionResults.length}`);
    if (assertions.length === 0) lines.push(`- (file) ${text(firstLine(result.message))}`);
    for (const a of assertions) {
      lines.push(`- ${text(a.fullName)}: ${text(firstLine(a.failureMessages?.[0]))}`);
    }
    lines.push('');
  }
  if (slowest.length > 0) {
    lines.push(
      '### Slowest files by test span',
      '',
      'Elapsed time from the first test start to the last test finish. Files can overlap, and setup before the first test is outside the span.',
      '',
    );
    for (const { name, duration } of slowest) {
      lines.push(`- ${(duration / 1000).toFixed(3)} s — ${text(name)}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

// Test names and failure messages can contain GitHub Actions workflow commands.
const marker = process.env.GITHUB_ACTIONS === 'true' ? randomUUID() : undefined;
if (marker) console.log(`::stop-commands::${marker}`);
console.log(render(oneLine));
if (marker) console.log(`::${marker}::`);
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${render(markdownText)}\n`);
}
