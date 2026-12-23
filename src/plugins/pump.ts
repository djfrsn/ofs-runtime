/**
 * The runner's side of deliveries (docs/plugins.md, "Deliveries"): at each of its looks it says
 * how far a factory's log has come, and a pass is started when the log has grown, a plugin is due
 * for another try, or ten seconds have passed. Nothing here is awaited by the runner's loop, and the plugin host is
 * loaded only when a plugin is enabled on this machine.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ofsHome } from "../exec/home.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { LogFollower } from "../runtime/start.js";
import type { PluginLimits } from "./connection.js";
import type { DeliveryRule } from "./extension-store.js";

interface PumpOptions {
  readonly env: NodeJS.ProcessEnv;
  readonly log: (line: string) => void;
  /** Called when a pass has ended, so that a loop that waits for it looks again. */
  readonly wake: () => void;
  /** Other deadlines and sizes than a person's (tests). */
  readonly limits?: PluginLimits | undefined;
  readonly rule?: DeliveryRule | undefined;
}

/** A factory whose log stands still is looked at again after this long. */
const RECHECK_MS = 10_000;

export class DeliveryPump implements LogFollower {
  private readonly options: PumpOptions;
  private readonly enabled: string;
  private readonly ending = new AbortController();
  private readonly running = new Map<string, Promise<void>>();
  /** For each factory: the end of its log when its last pass started, and when to look again. */
  private readonly seen = new Map<string, number>();
  private readonly again = new Map<string, number>();

  constructor(options: PumpOptions) {
    this.options = options;
    this.enabled = join(ofsHome(options.env), "plugins", "enabled");
  }

  /** How many passes run now. */
  get busy(): number {
    return this.running.size;
  }

  /** Starts a pass for the factory when there may be something to deliver, and returns at once. */
  look(factory: RegisteredFactory, lastSeq: number): void {
    const { id } = factory;
    if (this.running.has(id) || this.ending.signal.aborted) return;
    const now = Date.now();
    if (this.seen.get(id) === lastSeq && (this.again.get(id) ?? 0) > now)
      return;
    this.seen.set(id, lastSeq);
    // Also without news of the log: a plugin may have been enabled, or resumed, meanwhile.
    this.again.set(id, now + RECHECK_MS);
    if (!existsSync(this.enabled)) return;
    const pass = this.pass(factory)
      .catch((error: unknown) => {
        const why = error instanceof Error ? error.message : String(error);
        this.options.log(`deliveries to plugins of ${factory.name}: ${why}`);
      })
      .finally(() => {
        this.running.delete(id);
        this.options.wake();
      });
    this.running.set(id, pass);
  }

  /** Ends the passes that run: their plugins are ended, and what was not answered stays due. */
  async end(): Promise<void> {
    this.ending.abort();
    await Promise.all(this.running.values());
  }

  private async pass(factory: RegisteredFactory): Promise<void> {
    const { env, log, limits, rule } = this.options;
    const [{ deliverPending }, { DELIVERY_RULE }, { PLUGIN_LIMITS }] =
      await Promise.all([
        import("./deliver.js"),
        import("./extension-store.js"),
        import("./connection.js"),
      ]);
    const retryAt = await deliverPending(factory, {
      env,
      log,
      limits: limits ?? PLUGIN_LIMITS,
      rule: rule ?? DELIVERY_RULE,
      signal: this.ending.signal,
    });
    const again = this.again.get(factory.id) ?? retryAt;
    if (retryAt !== undefined && again !== undefined)
      this.again.set(factory.id, Math.min(retryAt, again));
  }
}
