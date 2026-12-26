/**
 * Tells when the plans of a factory, or what landed of them, changed in its checkout: the commits
 * the two branches name are read at every look and compared with the last.
 */
import type { RegisteredFactory } from "../../../registry/config.js";
import { unlinkedFolder } from "../../../registry/git.js";
import type { UiContext } from "../context.js";
import { readTips } from "./read.js";

/** Between two looks at a repository whose refs only git can read: each of those starts git. */
const ASK_GIT_MS = 2000;

export class PlansWatch {
  private readonly seen = new Map<string, string>();
  /** Until when a factory is not looked at; without end while a look at it is under way. */
  private readonly resting = new Map<string, number>();
  private readonly ctx: UiContext;
  private readonly changed: (factoryId: string) => void;

  constructor(ctx: UiContext, changed: (factoryId: string) => void) {
    this.ctx = ctx;
    this.changed = changed;
  }

  look(): void {
    for (const entry of this.ctx.home.registered())
      if ((this.resting.get(entry.id) ?? 0) <= performance.now())
        void this.lookAt(entry);
  }

  private async lookAt({ id, path }: RegisteredFactory): Promise<void> {
    this.resting.set(id, Infinity);
    let rest = 0;
    try {
      const folder = unlinkedFolder(path);
      if (folder === undefined) return;
      const { tips, asked } = await readTips(folder);
      if (asked) rest = ASK_GIT_MS;
      const now = `${tips?.plans} ${tips?.landed}`;
      const last = this.seen.get(id);
      this.seen.set(id, now);
      if (last !== undefined && last !== now) this.changed(id);
    } catch {
      // git could not be asked: a later look tries again.
    } finally {
      this.resting.set(id, performance.now() + rest);
    }
  }
}
