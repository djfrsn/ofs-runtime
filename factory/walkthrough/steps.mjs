// Reads a walkthrough: the steps an implementer gives as data in its result
// (factory/stages/implement.md). A step that cannot be read is kept, with what is wrong with it as
// `missing`: the document then says so, and the others are played.

/** Most steps that are played. */
export const MOST_STEPS = 8;
/** How long a caption may be: two lines under the picture. */
const CAPTION = 180;
/** Seconds of the whole recording at least, and of one step at least. */
const SHORTEST = 20;
const STEP = 4;

/** What a step does, by its key; each has one. */
const ACTS = ["open", "click", "type", "press", "wait"];
/** A name of the made-up home in an address: `{factory.storefront}`, `{task.completed}`. */
const NAME = /\{(factory|task|gate)\.([a-z][a-z0-9]*)\}/gi;

const isText = (value) => typeof value === "string" && value.trim() !== "";
const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

/** A part of a page by its role and its name, and the part it is in when one is given. */
function partOf(value) {
  if (!isRecord(value) || !isText(value.role) || !isText(value.name))
    throw new Error("the part needs a role and a name");
  const part = { role: value.role, name: value.name };
  if (value.in !== undefined) part.in = partOf(value.in);
  return part;
}

function readAct(act, value) {
  if (act === "open") {
    // An address of the served pages. `//host` and `/\host` are other hosts to a browser.
    if (!isText(value) || !/^\/(?![/\\])/.test(value))
      throw new Error("an address starts with one /");
    return { address: value };
  }
  if (act === "press") {
    if (!isText(value)) throw new Error("the key has no name");
    return { key: value };
  }
  const part = partOf(value);
  if (act !== "type") return { part };
  if (!isText(value.text)) throw new Error("there is no text to type");
  return { part, text: value.text };
}

function readStep(value) {
  const step = isRecord(value) ? value : {};
  const caption = isText(step.caption) ? step.caption.trim().slice(0, CAPTION) : "(no caption)";
  const read = { caption };
  const criterion = Number.isInteger(step.criterion) ? String(step.criterion) : step.criterion;
  if (isText(criterion)) read.criterion = criterion.trim().slice(0, 20);
  const acts = ACTS.filter((act) => step[act] !== undefined);
  try {
    if (acts.length !== 1) throw new Error(`a step has one of ${ACTS.join(", ")}`);
    return { ...read, act: acts[0], ...readAct(acts[0], step[acts[0]]) };
  } catch (error) {
    return { ...read, missing: `the step could not be read: ${error.message}` };
  }
}

/** The walkthrough of an implementer's result, or undefined when it holds no steps. */
export function readWalkthrough(value) {
  if (!isRecord(value) || !Array.isArray(value.steps) || value.steps.length === 0) return undefined;
  const notes = [];
  if (value.steps.length > MOST_STEPS)
    notes.push(`Of ${value.steps.length} steps the first ${MOST_STEPS} are played.`);
  return {
    kind: value.kind === "motion" ? "motion" : "standard",
    steps: value.steps.slice(0, MOST_STEPS).map(readStep),
    notes,
  };
}

/** The newest walkthrough an implementer of the task gave: a correction may leave it out. */
export function newestWalkthrough(events) {
  for (const { type, stage, payload } of events.toReversed()) {
    if (type !== "output.accepted" || stage !== "implement") continue;
    const read = readWalkthrough(payload?.outputs?.walkthrough);
    if (read !== undefined) return read;
  }
  return undefined;
}

/** How many seconds each of `count` steps is shown at least, so that all of them are 20. */
export const secondsOfStep = (count) => Math.max(STEP, SHORTEST / count);

/** An address with the names of the made-up home in place of `{factory.…}`, `{task.…}`, `{gate.…}`. */
export function addressIn(address, manifest) {
  return address.replace(NAME, (whole, of, name) => {
    const held = manifest[of === "factory" ? "factories" : `${of}s`]?.[name];
    const id = of === "factory" ? held?.id : held;
    if (id === undefined) throw new Error(`the made-up pages have no ${whole}`);
    return id;
  });
}

/** A part in words: `button “Save” in group “Rest”`. */
export function partWords({ role, name, in: around }) {
  const words = `${role} “${name}”`;
  return around === undefined ? words : `${words} in ${partWords(around)}`;
}
