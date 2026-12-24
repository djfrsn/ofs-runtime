/** Reads a ratchet's pin, and moves it in the file that holds it. */
import {
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { parseYaml } from "./format.mjs";

/** The JSON file that holds the pin, or undefined when the guarantee holds it itself. */
function pinsFile(guarantee, file) {
  return Number.isFinite(guarantee.pin)
    ? undefined
    : resolve(dirname(file), guarantee.pin.file);
}

function readPins(path) {
  const pins = JSON.parse(readFileSync(path, "utf8"));
  if (pins === null || typeof pins !== "object" || Array.isArray(pins))
    throw new Error(`${path} is not a JSON object of numbers by id`);
  return pins;
}

/** The pin of a ratchet; throws with a sentence when there is none to hold a number against. */
export function readPin(guarantee, file) {
  const path = pinsFile(guarantee, file);
  if (path === undefined) return guarantee.pin;
  const pins = readPins(path);
  const pin = Object.hasOwn(pins, guarantee.id)
    ? pins[guarantee.id]
    : undefined;
  if (!Number.isFinite(pin))
    throw new Error(`${path} holds no number for "${guarantee.id}"`);
  return pin;
}

/** Writes beside the file and renames, so that a stop halfway leaves the old file whole. */
function replaceFile(path, text) {
  const target = realpathSync(path);
  const next = `${target}.${process.pid}.tmp`;
  try {
    writeFileSync(next, text, { mode: statSync(target).mode });
    renameSync(next, target);
  } catch (error) {
    rmSync(next, { force: true });
    throw error;
  }
}

/** The YAML text with one pin changed and every other character as it was. */
function withPin(text, id, from, to) {
  const { document, data } = parseYaml(text);
  // The file was valid when the checker started, and may be anything by now.
  const guarantees = Array.isArray(data?.guarantees) ? data.guarantees : [];
  const index = guarantees.findIndex((guarantee) => guarantee?.id === id);
  if (guarantees[index]?.pin !== from)
    throw new Error("the file was changed while the measure ran");
  const range = document.getIn(["guarantees", index, "pin"], true)?.range;
  const changed = range
    ? text.slice(0, range[0]) + String(to) + text.slice(range[1])
    : text;
  guarantees[index].pin = to;
  // An anchor or an alias shares one number between places, and only this pin may move.
  if (!isDeepStrictEqual(parseYaml(changed).data, data))
    throw new Error("the pin is not written as a plain number of its own");
  return changed;
}

/**
 * Moves the pin of a guarantee from `from` to `to`. The file is read again first, so what a
 * person changed while the measure ran is kept, and a pin that is no longer `from` is not moved.
 */
export function movePin(guarantee, file, from, to) {
  const path = pinsFile(guarantee, file);
  if (path === undefined) {
    const text = readFileSync(file, "utf8");
    replaceFile(file, withPin(text, guarantee.id, from, to));
    return;
  }
  const pins = readPins(path);
  if (pins[guarantee.id] !== from)
    throw new Error(`${path} was changed while the measure ran`);
  pins[guarantee.id] = to;
  replaceFile(path, `${JSON.stringify(pins, null, 2)}\n`);
}
