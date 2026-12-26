/**
 * The times of a task as the page shows them, made from what the server recorded
 * (`elapsed-reads.ts`): nothing is measured again here, only added up in whole seconds.
 *
 * So that the parts add up to every time shown, seconds are not rounded part by part. The time of
 * each kind in each attempt is what a running total of all of them gains by it in whole seconds, and
 * every other time (of a kind, a group, an attempt, a stage, the task) is a sum of those.
 */
import type { TimeGroup, TimeKind, TimePart } from "../../kit/elapsed.tsx";
import type { ElapsedData, StretchData } from "./elapsed-reads.ts";

/** The order of the kinds in a bar: work, then waiting, then the setup. */
const KINDS: readonly TimeKind[] = [
  "checks",
  "commands",
  "thinking",
  "agent",
  "machine-wait",
  "forge-wait",
  "approval",
  "setup",
];

const NAMES = {
  checks: "Checks",
  commands: "Commands",
  thinking: "Thinking",
  agent: "Agent, not split",
  "machine-wait": "Machine wait",
  "forge-wait": "GitHub wait",
  approval: "Approval",
  setup: "Setup",
} satisfies Record<TimeKind, string>;

const FORGES = new Map([
  ["github", "GitHub"],
  ["gitlab", "GitLab"],
  ["bitbucket", "Bitbucket"],
  ["codeberg", "Codeberg"],
  ["gitea", "Gitea"],
  ["forgejo", "Forgejo"],
]);

/**
 * The forge a task's repositories are on, by its name: `gitlab:group/shop` says which, and without
 * one it is GitHub, the only forge the runtime delivers to by itself.
 */
export function forgeOf(
  repositories: readonly { readonly repository: string }[],
): string {
  for (const { repository } of repositories) {
    const id = /^([\w.-]+):/.exec(repository)?.[1];
    if (id !== undefined) return FORGES.get(id.toLowerCase()) ?? id;
  }
  return "GitHub";
}

/** A stretch on the axis: its times are milliseconds from the task's start. */
export interface Stretch {
  readonly kind: TimeKind;
  readonly from: number;
  readonly to: number;
  readonly waits: boolean;
  /** It goes on now. */
  readonly live: boolean;
}

/** Whole seconds, with the kinds they are made of in the order of a bar. A kind of 0 s is left out. */
export interface Spent {
  readonly seconds: number;
  readonly parts: readonly TimePart[];
}

export interface AttemptSpent extends Spent {
  readonly attempt: number;
  readonly stretches: readonly Stretch[];
}

export interface VisitSpent extends Spent {
  /** Its place among the task's visits, from 1; the time before the first stage has none. */
  readonly n?: number;
  readonly stage?: string;
  readonly visit?: number;
  readonly attempts: readonly AttemptSpent[];
}

export interface TaskSpent extends Spent {
  readonly visits: readonly VisitSpent[];
  /** How long the axis is, in milliseconds. */
  readonly ms: number;
  /** The clock the server answered with, in milliseconds. */
  readonly now: number;
  /** ISO 8601. */
  readonly startedAt: string | undefined;
  readonly endedAt: string | undefined;
}

const sumOf = (all: readonly { readonly seconds: number }[]) =>
  all.reduce((sum, { seconds }) => sum + seconds, 0);

/** Several times as one. */
function together(all: readonly Spent[]): Spent {
  const parts = KINDS.flatMap((kind) => {
    const those = all.flatMap((one) =>
      one.parts.filter((part) => part.kind === kind),
    );
    const [first] = those;
    return first === undefined ? [] : [{ ...first, seconds: sumOf(those) }];
  });
  return { parts, seconds: sumOf(parts) };
}

export const secondsOf = (spent: Spent, kind: TimeKind) =>
  spent.parts.find((part) => part.kind === kind)?.seconds ?? 0;

export const longestFirst = (parts: readonly TimePart[]) =>
  parts.toSorted((a, b) => b.seconds - a.seconds);

interface Grouped {
  readonly groups: readonly TimeGroup[];
  readonly alone: readonly TimePart[];
}

/** Work and waiting with their kinds; the setup stands on its own. */
export function groupsOf({ parts }: Spent): Grouped {
  const waits = KINDS.indexOf("machine-wait");
  const setup = KINDS.indexOf("setup");
  const between = (name: string, from: number, to: number) => {
    const those = parts.filter(({ kind }) => {
      const at = KINDS.indexOf(kind);
      return at >= from && at < to;
    });
    return { name, seconds: sumOf(those), parts: those };
  };
  return {
    groups: [
      between("Work", 0, waits),
      between("Waiting", waits, setup),
    ].filter((group) => group.parts.length > 0),
    alone: parts.filter(({ kind }) => kind === "setup"),
  };
}

/**
 * The times of the task at `clock`, a time in milliseconds: what goes on is counted to it. The cell
 * that grows is added last, so that no other time changes with it.
 */
export function spentOf(
  data: ElapsedData,
  clock: number,
  forge: string,
): TaskSpent {
  const starts = data.visits.flatMap(({ attempts }) =>
    attempts.flatMap(({ stretches }) =>
      stretches.map(({ start }) => Date.parse(start)),
    ),
  );
  const start = Math.min(
    data.startedAt === undefined ? clock : Date.parse(data.startedAt),
    ...starts,
  );
  const placed = ({ kind, group, start: at, ms }: StretchData): Stretch => {
    const from = Date.parse(at) - start;
    const to = ms === undefined ? Math.max(from, clock - start) : from + ms;
    return {
      kind,
      from,
      to,
      waits: group === "waiting",
      live: ms === undefined,
    };
  };
  const attempts = data.visits.flatMap((visit, at) => {
    // A retry of a failed task counts from 1 again in the same visit: one number is one attempt.
    const byNumber = new Map<number, Stretch[]>();
    for (const { attempt, stretches } of visit.attempts)
      byNumber.set(attempt, [
        ...(byNumber.get(attempt) ?? []),
        ...stretches.map(placed),
      ]);
    return [...byNumber].map(([attempt, stretches]) => ({
      at,
      attempt,
      stretches,
    }));
  });
  const cells = attempts.flatMap(({ stretches }, of) =>
    KINDS.flatMap((kind) => {
      const those = stretches.filter((one) => one.kind === kind);
      const ms = those.reduce((sum, { from, to }) => sum + to - from, 0);
      const live = those.some((one) => one.live);
      return those.length === 0 ? [] : [{ of, kind, ms, live }];
    }),
  );
  let total = 0;
  const parts = new Map<string, number>();
  for (const { of, kind, ms } of [
    ...cells.filter(({ live }) => !live),
    ...cells.filter(({ live }) => live),
  ]) {
    const before = Math.floor(total / 1000);
    total += ms;
    parts.set(`${of}/${kind}`, Math.floor(total / 1000) - before);
  }
  const spent = attempts.map(({ attempt, stretches, at }, of) => {
    const own = KINDS.flatMap((kind) => {
      const seconds = parts.get(`${of}/${kind}`) ?? 0;
      const name = kind === "forge-wait" ? `${forge} wait` : NAMES[kind];
      return seconds === 0 ? [] : [{ kind, name, seconds }];
    });
    return { at, attempt, stretches, parts: own, seconds: sumOf(own) };
  });
  // The first entry has no stage where the task had a time before its first one.
  const before = data.visits[0]?.stage === undefined ? 1 : 0;
  const visits = data.visits.map(({ stage, visit }, at): VisitSpent => {
    const own = spent.filter((one) => one.at === at);
    return {
      ...together(own),
      ...(stage !== undefined && { stage, n: at + 1 - before }),
      ...(visit !== undefined && { visit }),
      attempts: own,
    };
  });
  const ends = attempts.flatMap(({ stretches }) =>
    stretches.map(({ to }) => to),
  );
  const ms = Math.max(0, ...ends);
  return {
    ...together(visits),
    visits,
    ms,
    now: Date.parse(data.now),
    startedAt: data.startedAt,
    endedAt:
      data.running || ends.length === 0
        ? undefined
        : new Date(start + ms).toISOString(),
  };
}

const DAY = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});
const CLOCK = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
});

/** `5:47 PM` where the reader is, and `Dec 22, 8:52 AM` when it was not today. */
export function dayClockText(at: string, now: number): string {
  const time = new Date(at);
  const today = new Date(now);
  // The space before AM and PM is a narrow one in some browsers and not in others.
  const clock = CLOCK.format(time).replaceAll(/\s/g, " ");
  if (time.toDateString() === today.toDateString()) return clock;
  const year =
    time.getFullYear() === today.getFullYear() ? "" : `, ${time.getFullYear()}`;
  return `${DAY.format(time)}${year}, ${clock}`;
}
