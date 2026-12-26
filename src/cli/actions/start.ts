/** The work of `ofs start`; `src/cli/commands/start.ts` declares the command. */
import { AGENT_SESSION_MARKER } from "../../harness/env.js";
import { commandActor } from "../../runtime/actor.js";
import { slotLimit } from "../../runtime/factory-slots.js";
import { sampleMemory } from "../../runtime/sampling.js";
import { runStartLoop } from "../../runtime/start.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { withRuntime } from "../shared.js";
import type { ServeFlags, ServePlan } from "./serve.js";
import type { Supervised } from "./supervise.js";

export interface StartFlags extends ServeFlags {
  drain?: boolean;
  takeOver?: boolean;
}

/**
 * An agent the runtime started may not stop the runner that runs it, nor put another in its place:
 * a stop would wait for that agent's own turn, and the turn for the stop. True when it was refused.
 */
export function refusedInAgent(
  { io, options, setExitCode }: CliContext,
  what: string,
): boolean {
  if (!(options.env ?? process.env)[AGENT_SESSION_MARKER]) return false;
  io.stderr(
    `error: an agent of a running task cannot ${what} the runner that runs it (${AGENT_SESSION_MARKER} is set); say in your result that a restart is needed\n`,
  );
  setExitCode(EXIT.usage);
  return true;
}

/** Prints why `--serve` cannot do what was asked. */
function refused(context: CliContext, error: unknown): null {
  context.io.stderr(
    `error: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  context.setExitCode(EXIT.usage);
  return null;
}

/**
 * What `--serve` asks for, checked before anything is opened; `undefined` without it, and `null`
 * when it was refused (and said so).
 */
export async function servePlan(
  context: CliContext,
  opts: StartFlags,
): Promise<ServePlan | undefined | null> {
  const { serve, port, host, readOnly } = opts;
  if (serve !== true && [port, host, readOnly].every((o) => o === undefined))
    return undefined;
  try {
    const { planServe } = await import("./serve.js");
    return planServe(opts, context.options.env ?? process.env);
  } catch (error) {
    return refused(context, error);
  }
}

/**
 * The control room of `--serve`: a process of its own that the runner supervises, started before
 * the runtime is opened, so a port that is taken ends the command with nothing running. `null`
 * when it could not start.
 */
async function controlRoom(
  context: CliContext,
  plan: ServePlan,
): Promise<Supervised | null> {
  try {
    const { superviseControlRoom } = await import("./supervise.js");
    const room = await superviseControlRoom(plan, {
      env: context.options.env ?? process.env,
      log: (line) => context.io.stdout(`${line}\n`),
      supervision: context.options.serve,
    });
    context.io.stdout(
      `control room: ${room.url}${plan.access === undefined ? "" : " (answers only with the access token)"}${plan.readOnly === true ? " (read-only)" : ""}\n`,
    );
    return room;
  } catch (error) {
    return refused(context, error);
  }
}

export async function startAction(
  context: CliContext,
  opts: StartFlags,
): Promise<void> {
  if (opts.takeOver === true) {
    if (refusedInAgent(context, "take over from")) return;
    if (opts.serve === true) {
      refused(
        context,
        "--take-over goes without --serve: the control room holds no step and is not handed over; serve it with ofs ui (docs/cli.md, ofs start --take-over)",
      );
      return;
    }
  }
  const plan = await servePlan(context, opts);
  if (plan === null) return;
  const room = plan && (await controlRoom(context, plan));
  if (room === null) return;
  try {
    await runnerAction(context, opts);
  } finally {
    // The page is served until the last running step has ended, and no longer.
    if (room !== undefined) {
      await room.close();
      const again = room.restarts();
      context.io.stdout(
        `control room stopped${again === 0 ? "" : ` (the runner started it again ${again} time${again === 1 ? "" : "s"})`}\n`,
      );
    }
  }
}

function runnerAction(context: CliContext, opts: StartFlags): Promise<void> {
  const { io } = context;
  return withRuntime(
    context,
    async (runtime) => {
      const controller = new AbortController();
      const stop = () => {
        io.stdout(
          "stopping: waiting for running steps to finish (press Ctrl-C again to quit at once)\n",
        );
        controller.abort();
      };
      process.once("SIGTERM", stop);
      process.once("SIGINT", stop);
      // Nobody reads what the runner says: it stops as at the first Ctrl-C.
      if (io.closed?.aborted) stop();
      io.closed?.addEventListener("abort", stop, { once: true });
      try {
        const config = runtime.config();
        const { pluginLimits: limits, deliveryRule: rule } = context.options;
        const { DeliveryPump } = await import("../../plugins/pump.js");
        const env = context.options.env ?? process.env;
        const say = (line: string) => io.stdout(`${line}\n`);
        let stopSampling: (() => void) | undefined;
        const result = await runStartLoop(runtime, {
          build: context.options.build,
          takeOver:
            opts.takeOver === true
              ? { actor: commandActor(runtime) }
              : undefined,
          onHeld: () => {
            stopSampling = sampleMemory(env, "runner", say);
            io.stdout(
              `runner started: ${config.factories.length} factor${config.factories.length === 1 ? "y" : "ies"}, up to ${slotLimit(config, (entry) => runtime.store(entry))} tasks at a time${opts.drain ? " (drain)" : ""}\n`,
            );
          },
          deliveries: (log, wake) =>
            new DeliveryPump({ env, log, wake, limits, rule }),
          drain: opts.drain === true,
          log: say,
          signal: controller.signal,
        }).finally(() => stopSampling?.());
        io.stdout(
          `runner stopped: ${result.runs} run${result.runs === 1 ? "" : "s"}, ${result.errors} with errors\n`,
        );
        // As a second Ctrl-C: what is left behind must not keep the process alive.
        if (result.quit) process.exit(130);
        return result.errors > 0 ? EXIT.failed : EXIT.ok;
      } finally {
        process.off("SIGTERM", stop);
        process.off("SIGINT", stop);
        io.closed?.removeEventListener("abort", stop);
      }
    },
    { handleSignals: false },
  );
}
