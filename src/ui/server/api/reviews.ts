/**
 *   GET /api/factory/<id>/reviews   how well, how fast and at what cost the factory's reviews
 *                                   work: the object `ofs reviews --json` prints (docs/cli.md)
 *
 *   ?since=<time>   an ISO date or time, or 90m, 12h, 7d, 2w, as `--since` (default: the whole log)
 *
 * Every number comes from `src/numbers/reviews.ts`. A factory nothing has run in yet has no review;
 * one whose state cannot be read is an error, as it is for the command.
 */
import { parseSince } from "../../../improve/patterns.js";
import { reviewsReport, type ReviewsReport } from "../../../numbers/index.js";
import type { UiContext } from "../context.js";
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";

function reviews(ctx: UiContext, id: string, url: URL): ReviewsReport {
  const factory = ctx.home.registered().find((entry) => entry.id === id);
  if (factory === undefined) throw new HttpError(404, "no such factory");
  const now = ctx.now();
  const asked = url.searchParams.get("since") ?? "";
  const since = asked === "" ? undefined : parseSince(asked, now);
  if (asked !== "" && since === undefined)
    throw new HttpError(400, `not a time: ${JSON.stringify(asked)}`);
  // `storeOrNone` throws for a state that is there and cannot be read.
  const tasks =
    ctx.home.storeOrNone(factory) === undefined
      ? []
      : [...ctx.reviews(factory).tasks.values()];
  return reviewsReport(tasks, { factory, since, now });
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)\/reviews$/,
    handle: ({ ctx, url, params }) => reviews(ctx, params["id"] ?? "", url),
  },
];
