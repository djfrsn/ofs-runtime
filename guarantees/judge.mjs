/** Runs one guarantee and says what became of it, as a finding (docs/guarantees.md). */
import { dirname } from "node:path";
import { takeMeasure } from "./measure.mjs";
import { movePin, readPin } from "./pins.mjs";
import { failureOf, runCommand } from "./run-command.mjs";

/** A number as a person reads it, without the noise of binary fractions. */
const plain = (value) => String(Number(value.toPrecision(12)));

const notMeasured = (problem) => ({
  status: "error",
  message: `The measure ${problem}.`,
});

/** Holds a number against `max` or `min`, whichever the guarantee has. */
function againstLimit({ max, min }, value, unit) {
  const number = `${plain(value)} ${unit}`;
  const bound = `${plain(max ?? min)} ${unit}`;
  const [kept, atMost, past, back] =
    max === undefined
      ? [value >= min, "at least", "under", "more"]
      : [value <= max, "at most", "over", "less"];
  return kept
    ? {
        status: "kept",
        message: `${number} is within the limit of ${atMost} ${bound}.`,
      }
    : {
        status: "broken",
        message: `${number} is ${past} the limit of ${bound}; bring it back to ${bound} or ${back}.`,
      };
}

/** The part of a finding that a measure with a limit gives. */
function limited(guarantee, { value, problem }) {
  const { measure, max, min } = guarantee;
  return {
    measured: value ?? null,
    limit: max ?? min,
    unit: measure.unit,
    ...(problem === undefined
      ? againstLimit(guarantee, value, measure.unit)
      : notMeasured(problem)),
  };
}

async function budget(guarantee, { cwd }) {
  return limited(guarantee, await takeMeasure(guarantee.measure, cwd));
}

/** Holds a number against the pin; `better` when the pin can move to it. */
function againstPin({ direction, tolerance = 0, measure }, pin, value) {
  const { unit } = measure;
  const absolute = Number.isFinite(tolerance);
  const allowed = absolute
    ? tolerance
    : (Math.abs(pin) * Number.parseFloat(tolerance)) / 100;
  const [worse, bound, back] =
    direction === "lower"
      ? [value - pin, pin + allowed, "less"]
      : [pin - value, pin - allowed, "more"];
  // 0.7 + 0.1 is a little under 0.8 in binary: that is not past the tolerance.
  const rounding =
    4 * Number.EPSILON * Math.max(Math.abs(value), Math.abs(pin));
  const number = `${plain(value)} ${unit}`;
  const against = `the pin of ${plain(pin)} ${unit}`;
  const within =
    tolerance === 0
      ? ""
      : ` with its tolerance of ${tolerance}${absolute ? ` ${unit}` : ""}`;
  if (worse > allowed + rounding)
    return {
      status: "broken",
      message: `${number} is worse than ${against}${within}; bring it back to ${plain(bound)} ${unit} or ${back}.`,
    };
  if (worse < 0)
    return {
      status: "kept",
      better: true,
      message: `${number} is better than ${against}; the pin can move to it (--update-pins).`,
    };
  return {
    status: "kept",
    message: `${number} is no worse than ${against}${within}.`,
  };
}

async function ratchet(guarantee, { cwd, file, updatePins }) {
  const { unit } = guarantee.measure;
  const base = { measured: null, pin: null, unit };
  try {
    base.pin = readPin(guarantee, file);
  } catch (error) {
    const message = `There is no pin to hold the number against: ${error.message}.`;
    return { ...base, status: "error", message };
  }
  const { pin } = base;
  const { value, problem } = await takeMeasure(guarantee.measure, cwd);
  if (problem !== undefined) return { ...base, ...notMeasured(problem) };
  const { better, ...judged } = againstPin(guarantee, pin, value);
  const finding = { ...base, measured: value, ...judged };
  if (!better || !updatePins) return finding;
  const number = `${plain(value)} ${unit} is better than the pin of ${plain(pin)} ${unit}`;
  try {
    movePin(guarantee, file, pin, value);
    return { ...finding, message: `${number}, and the pin was moved to it.` };
  } catch (error) {
    const message = `${number}, but the pin could not be moved: ${error.message}.`;
    return { ...finding, status: "error", message };
  }
}

/** A command that must exit 0 in time: its seconds are the number, `withinSeconds` the limit. */
function scenarioEnd({ kind, withinSeconds }, result) {
  const name = kind === "stress" ? "stress scenario" : kind;
  const failure = failureOf(result, withinSeconds);
  const started = result.ended !== "not-started";
  const measured = started ? Number(result.seconds.toFixed(3)) : null;
  const base = { measured, limit: withinSeconds, unit: "seconds" };
  if (failure === undefined)
    return {
      ...base,
      status: "kept",
      message: `The ${name} exited 0 after ${measured} seconds, within its limit of ${withinSeconds} seconds.`,
    };
  return {
    ...base,
    status: started ? "broken" : "error",
    message: `The ${name} ${failure}; it must exit 0 within ${withinSeconds} seconds.`,
  };
}

async function replay(guarantee, { cwd }) {
  const result = await runCommand(guarantee, cwd, guarantee.withinSeconds);
  return scenarioEnd(guarantee, result);
}

async function stress(guarantee, context) {
  if (guarantee.measure === undefined) return replay(guarantee, context);
  const over = new AbortController();
  const [scenario, taken] = await Promise.all([
    replay(guarantee, context).finally(() => over.abort()),
    takeMeasure(guarantee.measure, context.cwd, over.signal),
  ]);
  // A scenario that failed is the finding, whatever the number under it was.
  return scenario.status === "kept" ? limited(guarantee, taken) : scenario;
}

const JUDGES = { budget, ratchet, replay, stress };

/** The command as a person would read it: a list with its words quoted where they need it. */
function commandOf({ run, measure }) {
  const command = run ?? measure.run;
  if (!Array.isArray(command)) return command;
  return command
    .map((word) => (/^[\w./:=@-]+$/.test(word) ? word : JSON.stringify(word)))
    .join(" ");
}

/** The finding of one guarantee of `file`. */
export async function judge(guarantee, { file, updatePins }) {
  const { id, kind, says } = guarantee;
  const began = performance.now();
  const context = { cwd: dirname(file), file, updatePins };
  const { status, message, ...numbers } = await JUDGES[kind](
    guarantee,
    context,
  );
  return {
    id,
    kind,
    status,
    says,
    ...numbers,
    message,
    command: commandOf(guarantee),
    seconds: Number(((performance.now() - began) / 1000).toFixed(3)),
  };
}
