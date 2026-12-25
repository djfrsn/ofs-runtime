/**
 * The pull request of a task as every list names it (`src/ui/server/api/named-pulls-types.ts`), and
 * what the one mark of it (`kit/pull-mark.tsx`) shows. It comes in the answer a page reads anyway:
 * what that answer leaves out, the mark leaves out.
 */
import { z } from "zod";
import { agoText, tookText } from "../kit/format.ts";
import type {
  CheckLook,
  PullState,
  ShownCheck,
  ShownPull,
} from "../kit/pull-mark.tsx";

/** How a check stands, for a reader; a state this page does not know is no verdict, and no pass. */
const CHECKS = {
  failed: { look: "fail", word: "Failed" },
  stopped: { look: "none", word: "Stopped" },
  running: { look: "run", word: "Running" },
  queued: { look: "wait", word: "Queued" },
  expected: { look: "wait", word: "Pending" },
  passed: { look: "ok", word: "Passed" },
  skipped: { look: "none", word: "Skipped" },
} satisfies Record<string, { look: CheckLook; word: string }>;

const Check = z.object({
  name: z.string(),
  state: z
    .enum([
      "failed",
      "stopped",
      "running",
      "queued",
      "expected",
      "passed",
      "skipped",
    ])
    .catch("stopped"),
  startedAt: z.string().optional(),
  endedAt: z.string().optional(),
});

const Pull = z.object({
  url: z.string().optional(),
  number: z.number(),
  state: z.enum(["draft", "open", "merged", "closed"]),
  /** When it was known to stand so. */
  at: z.string().optional(),
  head: z.string().optional(),
  base: z.string().optional(),
  title: z.string().optional(),
  changes: z
    .object({ files: z.number(), added: z.number(), removed: z.number() })
    .optional(),
  checks: z.array(Check).optional(),
  unread: z.number().optional(),
});

/** A field of a task; none where it has no pull request, or a server says it in another way. */
export const NamedPull = Pull.optional().catch(undefined);

export type NamedPullData = z.infer<typeof Pull>;

function shownCheck(check: z.infer<typeof Check>, now: string): ShownCheck {
  const { name, state, startedAt = "", endedAt = "" } = check;
  const until = state === "running" ? now : endedAt;
  const took = Date.parse(until) - Date.parse(startedAt);
  return {
    id: name,
    name,
    ...CHECKS[state],
    time: Number.isNaN(took) ? "" : tookText(took),
    skipped: state === "skipped",
  };
}

/** An open one is told by its checks; one without any, or with one that gave no verdict, is open. */
function stateOf({ state, checks = [], unread = 0 }: NamedPullData): PullState {
  if (state !== "open") return state;
  const looks = checks
    .filter((check) => check.state !== "skipped")
    .map((check) => CHECKS[check.state].look);
  if (looks.includes("fail")) return "failed";
  if (looks.some((look) => look === "run" || look === "wait")) return "running";
  const passed = looks.length > 0 && looks.every((look) => look === "ok");
  return passed && unread === 0 ? "ready" : "open";
}

/** How old what is known is; nothing where it is new, or can change no more. */
function ageOf({ state, at }: NamedPullData, now: string): string | undefined {
  if (at === undefined || state === "merged" || state === "closed")
    return undefined;
  const ago = agoText(at, now);
  if (ago === "now") return undefined;
  return ago === "yesterday" ? "As of yesterday" : `As of ${ago} ago`;
}

export function shownPull(pull: NamedPullData, now: string): ShownPull;
export function shownPull(
  pull: NamedPullData | undefined,
  now: string,
): ShownPull | undefined;
export function shownPull(
  pull: NamedPullData | undefined,
  now: string,
): ShownPull | undefined {
  if (pull === undefined) return undefined;
  const { number, url, title, head, base, changes, checks, unread } = pull;
  return {
    number,
    state: stateOf(pull),
    url,
    title,
    head,
    base,
    size: changes,
    checks: checks && {
      list: checks.map((check, at) => ({
        ...shownCheck(check, now),
        id: `${at} ${check.name}`,
      })),
      unread,
    },
    age: ageOf(pull, now),
  };
}
