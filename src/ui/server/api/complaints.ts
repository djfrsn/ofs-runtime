/**
 * `GET /api/complaints?factory=<id>`: the groups of complaints of one factory (docs/complaints.md),
 * the same object `ofs complaints --json` prints. It writes nothing and starts nothing.
 */
import { complaintList } from "../../../complaints/read.js";
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";

export const routes: Route[] = [
  {
    pattern: /^\/api\/complaints$/,
    handle: ({ ctx, url }) => {
      const id = url.searchParams.get("factory");
      const entry = ctx.home.registered().find((e) => e.id === id);
      if (entry === undefined) throw new HttpError(404, "no such factory");
      return complaintList(ctx.home, entry, ctx.home.env);
    },
  },
];
