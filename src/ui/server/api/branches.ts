/**
 *   GET /api/factory/<id>/branches   the branches a task of the factory can start from
 *
 * The remote of each repository is asked (`git ls-remote`), as when a task is started; nothing is
 * fetched and no ref is moved. In a factory with several repositories a task takes one branch in all
 * of them, so only what each has is listed.
 */
import { branchesOf } from "../../../registry/remote-branch.js";
import { checkoutsFor } from "../../../runtime/usual-branch.js";
import type { UiContext } from "../context.js";
import { effectiveFactory } from "../effective-factory.js";
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";
import type { BranchesResponse } from "./branches-types.js";

/** The word that asks for a choice: a branch of that name cannot be named (docs/delivery.md). */
const AUTO = "auto";

async function branches(ctx: UiContext, id: string): Promise<BranchesResponse> {
  const entry = ctx.home.registered().find((one) => one.id === id);
  if (entry === undefined) throw new HttpError(404, "no such factory");
  const effective = await effectiveFactory(ctx, entry);
  if (effective === undefined)
    throw new HttpError(409, "the factory's files do not validate");
  const read = await Promise.all(
    checkoutsFor(effective, ctx.home.config()).map((checkout) => {
      if (checkout === undefined)
        throw new HttpError(
          409,
          "a repository has no checkout on this machine",
        );
      return branchesOf(checkout);
    }),
  );
  const [first, ...others] = read.map(({ names }) => new Set(names));
  return {
    branches: [...(first ?? [])]
      .filter((name) => name !== AUTO && others.every((had) => had.has(name)))
      .toSorted(),
    ...(read.some(({ unasked }) => unasked === true) && { unasked: true }),
  };
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)\/branches$/,
    handle: ({ ctx, params }) => branches(ctx, params["id"] ?? ""),
  },
];
