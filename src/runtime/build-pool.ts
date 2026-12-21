/**
 * The builds a `Runtime` keeps (decision 260, D-ref-1): the newest build of each factory and
 * source of its files, the replaced builds runs still use, and which runs hold which. A build is
 * closed when nothing can reach it any more: replaced and no run on it, or released.
 */
/** What the pool needs of a build: the driver it closes. */
export interface PooledBuild {
  driver: { close(): Promise<void> };
}

export class BuildPool<B extends PooledBuild> {
  /** The newest build of each factory and source, by build key (`<factory id>\n<source key>`). */
  private readonly prepared = new Map<string, Promise<B>>();
  /** Builds a newer one replaced that runs still use, by build key. */
  private readonly retired = new Map<string, Set<B>>();
  /** How many runs use each build. */
  private readonly users = new Map<B, number>();
  /**
   * How many runs hold each build key: from the moment a run knows its source until it is done,
   * so a release of idle builds never takes one a run is about to use.
   */
  private readonly holds = new Map<string, number>();

  /** The newest build of `key`, or undefined. */
  get(key: string): Promise<B> | undefined {
    return this.prepared.get(key);
  }

  /** Makes `pending` the newest build of its key; a failed build is forgotten. */
  newest(key: string, pending: Promise<B>): Promise<B> {
    this.prepared.set(key, pending);
    pending.catch(() => {
      if (this.prepared.get(key) === pending) this.prepared.delete(key);
    });
    return pending;
  }

  /** A newer build replaces `build`: closed now when no run uses it, else when the last one ends. */
  async replace(key: string, build: B): Promise<void> {
    if ((this.users.get(build) ?? 0) === 0) {
      await build.driver.close().catch(() => undefined);
      return;
    }
    const set = this.retired.get(key) ?? new Set<B>();
    set.add(build);
    this.retired.set(key, set);
  }

  hold(key: string): void {
    this.holds.set(key, (this.holds.get(key) ?? 0) + 1);
  }

  drop(key: string): void {
    const left = (this.holds.get(key) ?? 1) - 1;
    if (left > 0) this.holds.set(key, left);
    else this.holds.delete(key);
  }

  /** A run starts on `build`. */
  use(build: B): void {
    this.users.set(build, (this.users.get(build) ?? 0) + 1);
  }

  /** A run on `build` ended: a replaced build no run uses any more is closed. */
  async unuse(key: string, build: B): Promise<void> {
    const left = (this.users.get(build) ?? 1) - 1;
    if (left > 0) {
      this.users.set(build, left);
      return;
    }
    this.users.delete(build);
    const set = this.retired.get(key);
    if (set?.delete(build) !== true) return;
    // A key whose replaced builds are all closed is forgotten, so a long run keeps no entry per commit.
    if (set.size === 0) this.retired.delete(key);
    await build.driver.close().catch(() => undefined);
  }

  /**
   * Takes the newest builds of factory `factoryId` out of the pool (with `idle`, only those no
   * run holds) and closes their drivers. They leave the pool before the first close is awaited,
   * so a run that starts meanwhile gets a new build and not one being closed. Every driver is
   * closed even when one fails to; the first failure is thrown after the last close.
   */
  async release(factoryId: string, idle: boolean): Promise<void> {
    const taken: Promise<B>[] = [];
    for (const [key, pending] of this.prepared) {
      if (!key.startsWith(`${factoryId}\n`)) continue;
      if (idle && this.holds.has(key)) continue;
      taken.push(pending);
      // Deleting the entry a `Map` iteration is on is allowed; the rest are still visited.
      this.prepared.delete(key);
    }
    const failures: unknown[] = [];
    for (const pending of taken) {
      const ready = await pending.catch(() => undefined);
      await ready?.driver.close().catch((error: unknown) => {
        failures.push(error);
      });
    }
    if (failures.length > 0) throw failures[0];
  }

  /** Closes every build, newest and replaced. */
  async close(): Promise<void> {
    const all = [...this.prepared.values()];
    this.prepared.clear();
    const retired = [...this.retired.values()].flatMap((set) => [...set]);
    this.retired.clear();
    for (const pending of all) {
      const ready = await pending.catch(() => undefined);
      await ready?.driver.close().catch(() => undefined);
    }
    for (const build of retired)
      await build.driver.close().catch(() => undefined);
  }
}
