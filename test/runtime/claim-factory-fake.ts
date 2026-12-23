/**
 * GitHub as the claim of `examples/claim-factory` sees it, in memory: one issue's comments with
 * the tracker's clock, and the calls of several claimants let through in an order a test names.
 */
import type {
  ClaimApi,
  Comment,
} from "../../examples/claim-factory/source/github.mjs";

/** A time of the tracker, as GitHub writes one. */
const stamp = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");

/**
 * One issue's comments and assignees, as every claimant reads and writes them, with the tracker's
 * clock: it gives each comment its times, and moves a second with every write.
 */
export class Issue {
  comments: Comment[] = [];
  assigned: string[] = [];
  now = Date.parse("2026-03-04T10:00:00Z");
  private nextId = 1;

  add(login: string, body: string, association = "MEMBER"): void {
    this.now += 1000;
    this.comments.push({
      id: this.nextId,
      body,
      created_at: stamp(this.now),
      updated_at: stamp(this.now),
      author_association: association,
      login,
    });
    this.nextId += 1;
  }

  edit(id: number, body: string): void {
    this.now += 1000;
    this.comments = this.comments.map((c) =>
      c.id === id ? { ...c, body, updated_at: stamp(this.now) } : c,
    );
  }

  /** Moves the tracker's clock on. */
  pass(seconds: number): void {
    this.now += seconds * 1000;
  }
}

/**
 * Lets the calls of several claimants through in a given order: `order` names whose call is next.
 * A claimant that has ended is passed over, and past the end of the order every call goes at once.
 */
export class Turns {
  private at = 0;
  private readonly ended = new Set<string>();
  private waiting: Array<() => void> = [];
  private readonly order: readonly string[];

  constructor(order: readonly string[]) {
    this.order = order;
  }

  async take(who: string): Promise<void> {
    for (;;) {
      while (this.ended.has(this.order[this.at] ?? "")) this.at += 1;
      const next = this.order[this.at];
      if (next === undefined || next === who) break;
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
    this.at += 1;
    this.wake();
  }

  end(who: string): void {
    this.ended.add(who);
    this.wake();
  }

  private wake(): void {
    const waiting = this.waiting;
    this.waiting = [];
    for (const resolve of waiting) resolve();
  }
}

/** The calls of one claimant against the issue; `stale` hides others' comments from its reads. */
export function apiOf(
  issue: Issue,
  login: string,
  turns: Turns,
  stale = false,
  association = "MEMBER",
): ClaimApi {
  return {
    comments: async () => {
      await turns.take(login);
      return issue.comments
        .filter((c) => !stale || c.login === login)
        .map((c) => ({ ...c }));
    },
    comment: async (_number, body) => {
      await turns.take(login);
      issue.add(login, body, association);
    },
    edit: async (id, body) => {
      await turns.take(login);
      issue.edit(id, body);
    },
    remove: async (id) => {
      await turns.take(login);
      issue.comments = issue.comments.filter((c) => c.id !== id);
    },
    assign: async () => {
      await turns.take(login);
      issue.assigned.push(login);
    },
  };
}

/** Every order of three calls of `a` and three of `b`. */
export function orders(a = 3, b = 3): string[][] {
  if (a === 0 && b === 0) return [[]];
  return [
    ...(a > 0 ? orders(a - 1, b).map((rest) => ["alex", ...rest]) : []),
    ...(b > 0 ? orders(a, b - 1).map((rest) => ["sam", ...rest]) : []),
  ];
}
