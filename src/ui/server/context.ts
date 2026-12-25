/**
 * What every route of the control room gets: the read-only home, the clock, and the per-factory
 * numbers and scores indexes.
 */
import { setImmediate } from "node:timers/promises";
import { factoryPaths, taskWorkspaceSpellings } from "../../exec/home.js";
import { openAddress } from "../../proof/open.js";
import type { RegisteredFactory } from "../../registry/config.js";
import type { ReadHome } from "../../runtime/read.js";
import { FactoryIndex } from "./index-cache.js";
import { ScoresIndex } from "./measure-index.js";
import { NumbersIndex } from "./numbers-index.js";
import { ReviewsIndex } from "./reviews-index.js";
import { SpendIndex } from "./spend-index.js";

export class UiContext {
  private readonly indexes = new Map<string, FactoryIndex>();
  private readonly numberIndexes = new Map<string, NumbersIndex>();
  private readonly scoreIndexes = new Map<string, ScoresIndex>();
  private readonly spendIndexes = new Map<string, SpendIndex>();
  private readonly reviewIndexes = new Map<string, ReviewsIndex>();

  readonly home: ReadHome;
  /** Clock in ms (ages, "today"). */
  readonly now: () => number;
  /** Minutes east of UTC that "today" is computed in (default: this machine's zone at `now`). */
  readonly offsetMinutes: () => number;

  /** Hands an address to the program this machine has for it; false when that did not work. */
  readonly openAddress: (address: string) => Promise<boolean>;

  constructor(
    home: ReadHome,
    now: () => number,
    offsetMinutes: () => number,
    opener = (address: string) => openAddress(address, home.env),
  ) {
    this.home = home;
    this.now = now;
    this.offsetMinutes = offsetMinutes;
    this.openAddress = opener;
  }

  /** The numbers index of a factory whose store is readable, refreshed to the end of its log. */
  index(entry: RegisteredFactory): FactoryIndex {
    let index = this.indexes.get(entry.id);
    if (!index) {
      index = new FactoryIndex(this.home.store(entry));
      this.indexes.set(entry.id, index);
    }
    index.refresh();
    return index;
  }

  /** The Metrics index of a factory whose store is readable, refreshed to the end of its log. */
  numbers(entry: RegisteredFactory): NumbersIndex {
    let index = this.numberIndexes.get(entry.id);
    if (!index) {
      // Where this factory's workspaces are, so a refused tool call is grouped by whether it
      // aimed inside the task's own folder — the very thing the improvement report is told.
      const paths = factoryPaths(
        { name: entry.name, root: entry.path },
        this.home.env,
      );
      index = new NumbersIndex(this.home.store(entry), {
        workspaceOf: (taskId) => taskWorkspaceSpellings(paths, taskId),
      });
      this.numberIndexes.set(entry.id, index);
    }
    index.refresh();
    return index;
  }

  /** The scorer verdicts of a factory whose store is readable, refreshed to the end of its log. */
  scores(entry: RegisteredFactory): ScoresIndex {
    let index = this.scoreIndexes.get(entry.id);
    if (!index) {
      index = new ScoresIndex(this.home.store(entry));
      this.scoreIndexes.set(entry.id, index);
    }
    index.refresh();
    return index;
  }

  /** The turns, pull requests and merges of a factory whose store is readable, refreshed likewise. */
  spend(entry: RegisteredFactory): SpendIndex {
    const index = this.spendIndex(entry);
    index.refresh();
    return index;
  }

  /** The same, where other requests are answered while a long log is read for the first time. */
  async spendInSlices(entry: RegisteredFactory): Promise<SpendIndex> {
    const index = this.spendIndex(entry);
    await index.refreshInSlices(setImmediate);
    return index;
  }

  private spendIndex(entry: RegisteredFactory): SpendIndex {
    const index =
      this.spendIndexes.get(entry.id) ?? new SpendIndex(this.home.store(entry));
    this.spendIndexes.set(entry.id, index);
    return index;
  }

  /** The reviews of a factory whose store is readable, refreshed likewise. */
  reviews(entry: RegisteredFactory): ReviewsIndex {
    let index = this.reviewIndexes.get(entry.id);
    if (!index) {
      index = new ReviewsIndex(this.home.store(entry));
      this.reviewIndexes.set(entry.id, index);
    }
    index.refresh();
    return index;
  }

  nowIso(): string {
    return new Date(this.now()).toISOString();
  }
}

/** The first line of a request, at most 200 characters. */
export function titleOf(request: string): string {
  const line = request.trim().split("\n")[0] ?? "";
  return line.length > 200 ? `${line.slice(0, 199)}…` : line;
}
