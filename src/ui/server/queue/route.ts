/**
 *   GET /api/factory/<id>/queue   the queue of the factory: its lanes, the Backlog, the drafts and
 *                                 every task with its details and what it waits for; what each lane
 *                                 runs, which task is next, and who gets the next free slot
 *   GET …/queue/commit?draft=<id>&lane=<name>&front=1
 *                                 where the tasks of a draft would sit (`ofs queue draft commit
 *                                 --dry-run`)
 *   GET …/queue/steps?key=<key>   where these tasks can be moved to, each with what would come along:
 *                                 the steps where they stand, the other lanes, the Backlog; `key`
 *                                 once for each
 *   GET …/queue/move?key=<key>&before=<key>, or &lane=<name>&front=1, or &backlog=1
 *                                 what this one move would bring along (`ofs queue move --dry-run`);
 *                                 without a place it is to the only lane, or the queue without lanes
 *   GET …/queue/delete-lane?lane=<name>
 *                                 what goes to the Backlog when the lane is deleted, and the lane
 *                                 beside it, which shows what has begun in it
 *   GET …/queue/task/<key>/document/<name>
 *                                 one document of a task, served as a task's documents are
 *                                 (`../api/documents.ts`)
 *
 * The first is what `ofs queue list --json` prints (docs/queue.md). It follows the live message
 * `plans`. None of them writes.
 */
import type { Store } from "../../../exec/store.js";
import { documentText } from "../../../queue/documents.js";
import type { Target } from "../../../queue/edits.js";
import type { Facts } from "../../../queue/facts.js";
import { machineOf } from "../../../queue/lane-views.js";
import { QueueError } from "../../../queue/model.js";
import {
  commitPreview,
  deletePreview,
  movePreview,
  stepsOf,
} from "../../../queue/preview.js";
import { MovedReader } from "../../../queue/moved.js";
import { factsFrom } from "../../../queue/read-facts.js";
import { readQueue, queueView } from "../../../queue/view.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import { type RunLimits, runLimits } from "../../../runtime/factory-slots.js";
import { nameOf } from "../api/documents.js";
import type { UiContext } from "../context.js";
import {
  askedByFrame,
  HttpError,
  refuseOtherSites,
  sendDocument,
} from "../http.js";
import { NOTHING_LANDED } from "../plans/landed.js";
import { factoryNamed, landedOf } from "../plans/route.js";
import type { Route } from "../routes.js";

/** Of each server, by the id of the factory: what one read of git stands for the next page. */
const readers = new WeakMap<UiContext, Map<string, MovedReader>>();

function readerOf(ctx: UiContext, factoryId: string): MovedReader {
  const all = readers.get(ctx) ?? new Map<string, MovedReader>();
  readers.set(ctx, all);
  const reader = all.get(factoryId) ?? new MovedReader();
  all.set(factoryId, reader);
  return reader;
}

interface Asked {
  home: Parameters<Route["handle"]>[0]["ctx"]["home"];
  entry: RegisteredFactory;
  url: URL;
  store: Store | undefined;
  facts: Facts;
  limits: RunLimits;
}

/** What is asked of the factory's queue: its store, and what landed and began. */
async function asked(
  { ctx, params, res, url }: Parameters<Route["handle"]>[0],
  answer: (asked: Asked) => object,
): Promise<object> {
  // It starts git, so no page of another site may have a browser ask for it.
  refuseOtherSites(res.req);
  const entry = factoryNamed(ctx, params["id"] ?? "");
  const { folder, tips, landed } = await landedOf(ctx, entry);
  const { home } = ctx;
  const store = home.storeOrNone(entry);
  const limits = runLimits(home.config(), (one) => home.tryStore(one));
  const at = { folder, tip: tips.landed, landed };
  const facts: Facts = {
    ...factsFrom(landed, { entry, store, limits }),
    ...(await readerOf(ctx, entry.id).read(at, store)),
  };
  try {
    return {
      now: ctx.nowIso(),
      factory: { id: entry.id, name: entry.name },
      ...answer({ home, entry, url, store, facts, limits }),
    };
  } catch (error) {
    if (error instanceof QueueError) throw new HttpError(404, error.message);
    throw error;
  }
}

/** Where to, as the address says it. */
function targetIn(params: URLSearchParams): Target {
  const before = params.get("before");
  if (before !== null) return { before };
  if (params.get("backlog") === "1") return "backlog";
  return {
    lane: params.get("lane") ?? undefined,
    front: params.get("front") === "1",
  };
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)\/queue$/,
    handle: (request) =>
      asked(request, ({ home, entry, store, facts, limits }) => {
        const machine = machineOf(home.machine(), entry, store, limits);
        return queueView(store, facts, machine);
      }),
  },
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)\/queue\/commit$/,
    handle: (request) =>
      asked(request, ({ url: { searchParams }, store, facts }) => {
        const lane = searchParams.get("lane");
        const { version, moved, notes, order } = commitPreview(
          store,
          facts,
          searchParams.get("draft") ?? "",
          {
            ...(lane !== null && { lane }),
            front: searchParams.get("front") === "1",
          },
        );
        return { version, moved, notes, order };
      }),
  },
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)\/queue\/steps$/,
    handle: (request) =>
      asked(request, ({ url: { searchParams }, store, facts }) => ({
        steps: stepsOf(store, facts, searchParams.getAll("key")),
      })),
  },
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)\/queue\/move$/,
    handle: (request) =>
      asked(request, ({ url: { searchParams }, store, facts }) => {
        const { version, moved, same } = movePreview(
          store,
          facts,
          searchParams.getAll("key"),
          targetIn(searchParams),
        );
        return { version, moved, same };
      }),
  },
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)\/queue\/delete-lane$/,
    handle: (request) =>
      asked(request, ({ url: { searchParams }, store, facts }) =>
        deletePreview(store, facts, searchParams.get("lane") ?? ""),
      ),
  },
  {
    // `.+`, as for the documents of a task: a name with a slash is refused by its own rule.
    pattern:
      /^\/api\/factory\/(?<id>[^/]+)\/queue\/task\/(?<key>[^/]+)\/document\/(?<name>.+)$/,
    handle: ({ ctx, params, res }) => {
      const name = nameOf(params["name"] ?? "");
      const entry = factoryNamed(ctx, params["id"] ?? "");
      const store = ctx.home.storeOrNone(entry);
      const { limits } = ctx.home.config();
      const facts = factsFrom(NOTHING_LANDED, { entry, store, limits });
      const { tasks } = readQueue(store, facts);
      const document = [...tasks]
        .find(([key]) => encodeURIComponent(key) === params["key"])?.[1]
        .documents.find((one) => one.name === name);
      if (store === undefined || document === undefined)
        throw new HttpError(404, "this task has no document of that name");
      let text: string;
      try {
        text = documentText(store, document);
      } catch {
        throw new HttpError(
          404,
          "the text of this document is not in the factory's store",
        );
      }
      sendDocument(res, document.kind, text, {
        framed: askedByFrame(res.req),
      });
      return undefined;
    },
  },
];
