// What the plugin declares: two events, one job and the measures of the tab "Productivity".
import { handlersOf } from "./deliveries.js";
import { look } from "./look.js";
import { MEASURES } from "./measures.js";

/** `world` is what differs in a test: `now`, a clock in milliseconds, and `fetch`. */
export function outcomes(ctx, world) {
  const { created, delivered } = handlersOf(ctx.records);
  ctx.events.subscribe("task.created", created);
  ctx.events.subscribe("task.delivered", delivered);
  ctx.jobs.register({
    id: "look",
    interval: "15m",
    run: (checkpoint) => look(ctx, world, checkpoint),
  });
  for (const measure of Object.values(MEASURES)) ctx.measures.register(measure);
}
