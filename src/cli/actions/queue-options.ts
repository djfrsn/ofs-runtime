/** What the options of `ofs queue` say, read and checked. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Target, Where } from "../../queue/edits.js";
import { QueueError, type SomeContent } from "../../queue/model.js";
import { readCriteria, readCriteriaText } from "../criteria-file.js";

/** Every option of the commands of `ofs queue`; each declares its own. */
export interface QueueFlags {
  factory?: string;
  json?: boolean;
  dryRun?: boolean;
  from?: string;
  title?: string;
  request?: string;
  requestFile?: string;
  criteria?: string;
  after?: string[];
  files?: string[];
  branch?: string;
  on?: string;
  feature?: string;
  note?: string;
  lookedAt?: boolean;
  attach?: string[];
  lane?: string;
  with?: string;
  front?: boolean;
  backlog?: boolean;
  queue?: boolean;
  top?: boolean;
  up?: boolean;
  down?: boolean;
  end?: boolean;
  before?: string;
  about?: string;
  document?: string;
  limit?: string;
  fromBranch?: boolean;
  requests?: string;
}

export function count(text: string | undefined, what: string): number {
  if (text === undefined || !/^\d{1,9}$/.test(text))
    throw new QueueError(
      `${what} is a whole number, not ${JSON.stringify(text)}`,
    );
  return Number(text);
}

/** An empty text takes a field's value away. */
export const orNull = (text: string): string | null =>
  text.trim() === "" ? null : text.trim();
const several = (given: readonly string[]): string[] => [
  ...new Set(given.map((one) => one.trim()).filter((one) => one !== "")),
];

function requestIn(cwd: string, flags: QueueFlags): string | undefined {
  const { request, requestFile } = flags;
  if (requestFile === undefined) return request?.trim();
  if (request !== undefined)
    throw new QueueError("give --request or --request-file, not both");
  try {
    return readFileSync(resolve(cwd, requestFile), "utf8").trim();
  } catch {
    throw new QueueError(
      `--request-file ${requestFile}: no such file, or it cannot be read`,
    );
  }
}

function criteriaIn(cwd: string, path: string): string[] {
  if (readCriteriaText(cwd, path).trim() === "") return [];
  const { criteria, problem } = readCriteria(cwd, path);
  if (criteria === undefined) throw new QueueError(`--criteria ${problem}`);
  return criteria.map(({ text }) => text);
}

/** The fields the options give; one that is not there is not changed. */
export function contentIn(cwd: string, flags: QueueFlags): SomeContent {
  const { title, criteria, after, files, branch, on, feature, note } = flags;
  const given: SomeContent = {};
  const request = requestIn(cwd, flags);
  if (title !== undefined) given.title = title.trim();
  if (request !== undefined) given.request = request;
  if (criteria !== undefined) given.criteria = criteriaIn(cwd, criteria);
  if (after !== undefined) given.after = several(after);
  if (files !== undefined) given.files = several(files);
  if (branch !== undefined) given.branch = orNull(branch);
  if (on !== undefined) given.on = orNull(on);
  if (feature !== undefined) given.feature = orNull(feature);
  if (note !== undefined) given.note = orNull(note);
  return given;
}

export function whereIn({ lane, front, backlog }: QueueFlags): Where {
  if (backlog === true) {
    if (lane !== undefined || front === true)
      throw new QueueError("--backlog goes with neither --lane nor --front");
    return "backlog";
  }
  return { ...(lane !== undefined && { lane }), front: front === true };
}

export function targetIn(flags: QueueFlags): Target {
  const { lane, before, front = false } = flags;
  const given: Target[] = (
    ["top", "up", "down", "end", "backlog"] as const
  ).filter((one) => flags[one] === true);
  if (before !== undefined) given.push({ before });
  if (lane !== undefined || flags.queue === true) given.push({ lane, front });
  const [target, more] = given;
  if (target === undefined || more !== undefined)
    throw new QueueError(
      "say where to, once: --top, --up, --down, --end, --before <key>, --lane <lane>, --queue or --backlog",
    );
  if (front && lane === undefined && flags.queue !== true)
    throw new QueueError("--front goes with --lane or --queue");
  return target;
}
