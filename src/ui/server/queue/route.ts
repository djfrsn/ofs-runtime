/**
 *   GET /api/factory/<id>/queue   the queue of the factory: its lanes, the Backlog, the drafts and
 *                                 every task with its details and what it waits for
 *
 * What `ofs queue list --json` prints (docs/queue.md). It follows the live message `plans`.
 */
import { factsFrom } from "../../../queue/read-facts.js";
import { queueView } from "../../../queue/view.js";
import { refuseOtherSites } from "../http.js";
import { factoryNamed, landedOf } from "../plans/route.js";
import type { Route } from "../routes.js";

export const routes: Route[] = [
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)\/queue$/,
    handle: async ({ ctx, params, res }) => {
      // It starts git, so no page of another site may have a browser ask for it.
      refuseOtherSites(res.req);
      const entry = factoryNamed(ctx, params["id"] ?? "");
      const { landed } = await landedOf(ctx, entry);
      const store = ctx.home.storeOrNone(entry);
      return {
        now: ctx.nowIso(),
        factory: { id: entry.id, name: entry.name },
        ...queueView(store, factsFrom(landed, store)),
      };
    },
  },
];
