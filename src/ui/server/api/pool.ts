/**
 *   GET /api/pool             the machine's work pool: its size and why, who holds units and
 *                             who waits, and for how long
 *   GET /api/pool?history=1   with what the pool measured of each command it has seen
 *
 * What `ofs pool --json` prints (docs/cli.md), read from `runtime.db` read-only, without process
 * ids and with every word that names a path written as `<path>` (`pool-types.ts`).
 */
import {
  readWorkPool,
  type PoolCommand,
  type PoolKey,
} from "../../../runtime/work-status.js";
import type { Route } from "../routes.js";
import type {
  PoolCommandView,
  PoolKeyView,
  PoolResponse,
} from "./pool-types.js";

/** The words of a command with each one that names a path written as `<path>`. */
function withoutPaths(text: string): string {
  return text
    .split(" ")
    .map((word) => (/[/\\]/.test(word) ? "<path>" : word))
    .join(" ");
}

function commandView(command: PoolCommand): PoolCommandView {
  const { pid: _pid, label, wentBefore, ...rest } = command;
  const view: PoolCommandView = { ...rest, label: withoutPaths(label) };
  if (wentBefore !== undefined)
    view.wentBefore = { ...wentBefore, label: withoutPaths(wentBefore.label) };
  return view;
}

function keyView(key: PoolKey): PoolKeyView {
  return { ...key, key: withoutPaths(key.key) };
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/pool$/,
    handle({ ctx, url }): PoolResponse {
      const history = url.searchParams.get("history") === "1";
      const status = readWorkPool(ctx.home.env, {
        history,
        now: ctx.home.now(),
      });
      const answer: PoolResponse = {
        present: status.present,
        size: status.size,
        inUse: status.inUse,
        reason: status.reason,
        settings: status.settings,
        cpuMeasured: status.cpuMeasured,
        holders: status.holders.map(commandView),
        waiters: status.waiters.map(commandView),
      };
      if (status.history !== undefined)
        answer.history = status.history.map(keyView);
      return answer;
    },
  },
];
