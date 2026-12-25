/**
 * The runner's side of deliveries and jobs (docs/plugins.md, "Deliveries" and "Jobs"): at each of
 * its looks it says how far a factory's log has come, and a pass is started for each enabled plugin
 * when the log has grown, a plugin is due for another try or a job, or ten seconds have passed. A
 * plugin and factory have one pass at a time, and each goes on by itself, so a plugin that takes
 * long holds up no other. Nothing here is awaited by the runner's loop, and the plugin host is
 * loaded only when a plugin is enabled on this machine.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ofsHome } from "../exec/home.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { LogFollower } from "../runtime/log-follower.js";
import type { PluginLimits } from "./connection.js";
import type { DeliveryRule } from "./extension-store.js";

interface PumpOptions {
  readonly env: NodeJS.ProcessEnv;
  readonly log: (line: string) => void;
  /** Called when a pass has ended, so that a loop that waits for it looks again. */
  readonly wake: () => void;
  /** Other deadlines and sizes than a person's, and another clock (tests). */
  readonly limits?: PluginLimits | undefined;
  readonly rule?: DeliveryRule | undefined;
  readonly now?: (() => number) | undefined;
}

/** A factory whose log stands still is looked at again after this long. */
const RECHECK_MS = 10_000;

export class DeliveryPump implements LogFollower {
  private readonly options: PumpOptions;
  private readonly now: () => number;
  private readonly enabled: string;
  private readonly ending = new AbortController();
  /** The factories whose plugins are being listed. */
  private readonly listing = new Map<string, Promise<void>>();
  /** The passes that run, by factory and plugin. */
  private readonly running = new Map<string, Promise<void>>();
  /** Those of them that a look came upon: there may be more for the plugin once they have ended. */
  private readonly missed = new Set<string>();
  /** For each factory: the end of its log when it was last looked at, and when to look again. */
  private readonly seen = new Map<string, number>();
  private readonly again = new Map<string, number>();

  constructor(options: PumpOptions) {
    this.options = options;
    this.now = options.now ?? Date.now;
    this.enabled = join(ofsHome(options.env), "plugins", "enabled");
  }

  /** How much of its work runs now. */
  get busy(): number {
    return this.listing.size + this.running.size;
  }

  /** Starts the factory's passes when there may be something for a plugin, and returns at once. */
  look(factory: RegisteredFactory, lastSeq: number): void {
    const { id } = factory;
    if (this.listing.has(id) || this.ending.signal.aborted) return;
    const now = this.now();
    if (this.seen.get(id) === lastSeq && (this.again.get(id) ?? 0) > now)
      return;
    this.seen.set(id, lastSeq);
    // Also without news of the log: a plugin may have been enabled, or resumed, meanwhile.
    this.again.set(id, now + RECHECK_MS);
    if (!existsSync(this.enabled)) return;
    this.track(this.listing, id, factory, this.startPasses(factory));
  }

  /** Ends the passes that run: their plugins are ended, and what was not answered stays due. */
  async end(): Promise<void> {
    this.ending.abort();
    await Promise.all(this.listing.values());
    await Promise.all(this.running.values());
  }

  /** Counts `work` as running until it has ended, whichever way. */
  private track(
    among: Map<string, Promise<void>>,
    key: string,
    factory: RegisteredFactory,
    work: Promise<void>,
  ): void {
    const ended = work
      .catch((error: unknown) => {
        const why = error instanceof Error ? error.message : String(error);
        this.options.log(`plugins of ${factory.name}: ${why}`);
      })
      .finally(() => {
        among.delete(key);
        if (this.missed.delete(key)) this.lookBy(factory, 0);
        this.options.wake();
      });
    among.set(key, ended);
  }

  /** Has the factory looked at again at this time, if not before. */
  private lookBy({ id }: RegisteredFactory, at: number): void {
    this.again.set(id, Math.min(at, this.again.get(id) ?? at));
  }

  private async startPasses(factory: RegisteredFactory): Promise<void> {
    const { env, log, limits, rule } = this.options;
    const [{ passFor, targetsOf }, { DELIVERY_RULE }, { PLUGIN_LIMITS }] =
      await Promise.all([
        import("./deliver.js"),
        import("./extension-store.js"),
        import("./connection.js"),
      ]);
    if (this.ending.signal.aborted) return;
    const options = {
      env,
      log,
      limits: limits ?? PLUGIN_LIMITS,
      rule: rule ?? DELIVERY_RULE,
      signal: this.ending.signal,
      now: this.now,
    };
    for (const target of targetsOf(factory, env)) {
      const key = `${factory.id}/${target.record.manifest.id}`;
      if (this.running.has(key)) {
        this.missed.add(key);
        continue;
      }
      const pass = passFor(target, factory, options).then((next) => {
        if (next !== undefined) this.lookBy(factory, next);
      });
      this.track(this.running, key, factory, pass);
    }
  }
}
