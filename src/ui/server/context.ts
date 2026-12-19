/**
 * What every route of the control room gets: the read-only home, the clock, and the per-factory
 * numbers and scores indexes.
 */
import { factoryPaths, taskWorkspaceSpellings } from "../../exec/home.js";
import type { RegisteredFactory } from "../../registry/config.js";
import type { ReadHome } from "../../runtime/read.js";
import { FactoryIndex } from "./index-cache.js";
import { ScoresIndex } from "./measure-index.js";
import { NumbersIndex } from "./numbers-index.js";

export class UiContext {
  private readonly indexes = new Map<string, FactoryIndex>();
  private readonly numberIndexes = new Map<string, NumbersIndex>();
  private readonly scoreIndexes = new Map<string, ScoresIndex>();

  readonly home: ReadHome;
  /** Clock in ms (ages, "today"). */
  readonly now: () => number;
  /** Minutes east of UTC that "today" is computed in (default: this machine's zone at `now`). */
  readonly offsetMinutes: () => number;

  constructor(home: ReadHome, now: () => number, offsetMinutes: () => number) {
    this.home = home;
    this.now = now;
    this.offsetMinutes = offsetMinutes;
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

  /** The Numbers index of a factory whose store is readable, refreshed to the end of its log. */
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

  nowIso(): string {
    return new Date(this.now()).toISOString();
  }
}

/** The first line of a request, at most 200 characters. */
export function titleOf(request: string): string {
  const line = request.trim().split("\n")[0] ?? "";
  return line.length > 200 ? `${line.slice(0, 199)}…` : line;
}
