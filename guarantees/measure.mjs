/** Takes a measure: runs its command and reads the number at the end of what it printed. */
import { failureOf, lastLine, runCommand } from "./run-command.mjs";

const DEFAULT_TIMEOUT_SECONDS = 60;
const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;

const shown = (text) =>
  JSON.stringify(text.length > 80 ? `${text.slice(0, 80)}...` : text);

/** `{ value }`, or `{ problem }`: the end of a sentence that begins with "the measure". */
function numberIn(stdout, path) {
  const line = lastLine(stdout);
  if (line === "") return { problem: "printed nothing" };
  if (path === undefined) {
    const value = NUMBER.test(line) ? Number(line) : Number.NaN;
    return Number.isFinite(value)
      ? { value }
      : { problem: `printed ${shown(line)} as its last line, not a number` };
  }
  let value;
  try {
    value = JSON.parse(line);
  } catch {
    return { problem: `printed ${shown(line)} as its last line, not JSON` };
  }
  for (const key of path.split("."))
    value =
      value !== null && typeof value === "object" && Object.hasOwn(value, key)
        ? value[key]
        : undefined;
  return Number.isFinite(value)
    ? { value }
    : { problem: `printed JSON with no number at "${path}"` };
}

function median(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * The median of the measure's runs as `{ value }`, or `{ problem }` when any run gave no number.
 * `during` is aborted when what the number must be taken under is over.
 */
export async function takeMeasure(measure, cwd, during) {
  const { path, runs = 1, timeoutSeconds = DEFAULT_TIMEOUT_SECONDS } = measure;
  const values = [];
  while (values.length < runs) {
    // One after another: runs side by side would disturb each other's number.
    const result = during?.aborted
      ? { ended: "aborted" }
      : await runCommand(measure, cwd, timeoutSeconds, during);
    if (result.ended === "aborted")
      return { problem: "had not finished when the scenario ended" };
    const failure = failureOf(result, timeoutSeconds);
    if (failure !== undefined) return { problem: failure };
    const read = numberIn(result.stdout, path);
    if (read.problem !== undefined) return read;
    values.push(read.value);
  }
  return { value: median(values) };
}
