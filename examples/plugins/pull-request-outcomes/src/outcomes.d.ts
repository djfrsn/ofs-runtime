/** What the tests start the plugin with. `ctx` is the context the SDK hands to `activate`. */
export declare function outcomes<Context extends object>(
  ctx: Context,
  world: {
    /** The time, in milliseconds. */
    now(): number;
    fetch: typeof fetch;
  },
): void;
