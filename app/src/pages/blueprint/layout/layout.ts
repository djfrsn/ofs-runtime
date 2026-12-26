/**
 * The drawing of a blueprint: a function from the blueprint the server sends to boxes and lines.
 * Nothing else goes in but how wide the window is and which scopes are closed (no measuring, no
 * clock, no chance), so the same blueprint is drawn the same way each time.
 *
 * What it reads as comes first (`routes.ts`): the path, its detours, the stages that start on their
 * own. Then each scope is laid out from the top down (`scope.ts`). The routes that are drawn only
 * when they are asked for have their place too, so showing them moves nothing.
 */
import type { Body, Context } from "./cards.ts";
import { type Drawing, METRICS, round } from "./geometry.ts";
import { moved } from "./part.ts";
import { type Plan, readBlueprint, type ScopeRead } from "./routes.ts";
import { layScope } from "./scope.ts";

export interface Options {
  /** The room there is, when it holds one column alone; absent in a wide window. */
  readonly narrow?: number | undefined;
  /** The scopes that are drawn as a card. */
  readonly closed?: ReadonlySet<string> | undefined;
  /** What the blueprint reads as, when the caller has it. */
  readonly reads?: ReadonlyMap<string, ScopeRead> | undefined;
}

const wideOf = ({ reach }: Body, sides: number) =>
  reach.right - reach.left + 2 * sides;

/** Cards as wide as the window leaves them beside the lines. */
function inOneColumn(ctx: Context, room: number): Body {
  const { leastW, mostW, sideRoom } = METRICS;
  let width = Math.min(mostW, room - 2 * sideRoom);
  for (let tries = 0; ; tries += 1) {
    const body = layScope(ctx, "root", width);
    const over = wideOf(body, METRICS.closeAround) - room;
    if (over <= 0 || width === leastW || tries === 4) return body;
    width = Math.max(leastW, Math.floor(width - over));
  }
}

/** The drawing of a blueprint. */
export function layoutBlueprint(plan: Plan, options: Options = {}): Drawing {
  const { narrow, closed = new Set(), reads = readBlueprint(plan) } = options;
  const ctx: Context = {
    stages: new Map(plan.stages.map((stage) => [stage.name, stage])),
    reads,
    closed,
    narrow: narrow !== undefined,
  };
  const body =
    narrow === undefined
      ? layScope(ctx, "root", METRICS.cardW)
      : inOneColumn(ctx, narrow);
  const { around } = METRICS;
  const sides = ctx.narrow ? METRICS.closeAround : around;
  return {
    width: round(wideOf(body, sides)),
    height: round(body.bottom + 2 * around),
    ...moved(body, sides - body.reach.left, around),
  };
}
