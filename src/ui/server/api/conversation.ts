/**
 * What came back in the turns of a task (docs/events.md, "What came back in a turn"):
 * `GET /api/task/<id>/visit/<n>/conversation?worker=` lists it by reference
 * (`conversation-types.ts`), of all its workers or of the one at that place among them, and
 * `GET /api/task/<id>/conversation/<event>/<content>?offset=&limit=` gives one content of the turn
 * that ended with `<event>`, a page at a time. It was written by an agent's tools and is data: a
 * text is sent as `text/plain` whatever is in it, and only a picture of a form without scripts is
 * sent as one. A content that is not kept is answered with the words that say so and the reason in
 * `X-Not-Kept`, not with an error.
 */
import type { ServerResponse } from "node:http";
import { z } from "zod";
import { hasResults, readKept } from "../../../exec/results.js";
import type { Store } from "../../../exec/store.js";
import { scrubPaths } from "../../../model/commands.js";
import { NOT_KEPT, type NotKept } from "../../../model/conversation.js";
import { fieldsOf } from "../../../numbers/payload.js";
import type { UiContext } from "../context.js";
import { readEventBody } from "../event-body.js";
import { HttpError, sendPicture, sendText } from "../http.js";
import type { Route } from "../routes.js";
import { sendPage } from "./blobs.js";
import type {
  ContentView,
  ConversationEntryView,
  ConversationResponse,
  ConversationTurnView,
  NotKeptView,
} from "./conversation-types.js";
import { setIf } from "./lenient-fields.js";
import { findTask } from "./task.js";
import { type TurnListed, turnsOfRange } from "./visit-turns.js";

/** The pictures a browser draws without running anything of them. */
const DRAWN = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

// ---------------------------------------------------------------------------
// The record of a turn, which another version may have written
// ---------------------------------------------------------------------------

const count = z.number().int().nonnegative();
const keptSchema = z.object({
  id: count,
  size: count,
  place: z.object({ at: count, bytes: count }).optional(),
  notKept: z
    .enum([
      "secret-file",
      "too-large",
      "not-written",
      "expired",
      "not-completed",
      "not-recorded",
    ])
    .optional()
    .catch("not-written"),
  left: count.optional(),
  mime: z.string().optional(),
});
const base = { at: z.string(), of: count.optional() };
const entrySchema = z.discriminatedUnion("type", [
  z.object({
    ...base,
    type: z.literal("call"),
    n: count,
    input: keptSchema.optional(),
    locations: z
      .array(z.object({ path: z.string(), line: z.number().optional() }))
      .optional(),
    result: z.object({
      kind: z
        .enum([
          "change",
          "file",
          "picture",
          "output",
          "matches",
          "list",
          "record",
          "text",
          "nothing",
        ])
        .catch("text"),
      exitCode: z.number().optional(),
      parts: z.array(keptSchema),
    }),
  }),
  z.object({
    ...base,
    type: z.literal("thinking"),
    text: keptSchema,
    endedAt: z.string().optional(),
    summary: z.literal(true).optional(),
  }),
  z.object({ ...base, type: z.literal("todo"), list: keptSchema }),
]);
type Entry = z.output<typeof entrySchema>;

const conversationSchema = z.object({
  record: z.object({ sha256: z.string(), size: count, blob: z.string() }),
  bytes: count,
  file: z.string(),
});

/** What a turn left: its entries, and the file their contents are in. */
interface Recorded {
  entries: Entry[];
  file: string;
  /** Its contents were removed. */
  expired: boolean;
}

/** Undefined for a turn that recorded nothing, as those from before results were kept. */
function recordedOf(store: Store, event: string): Recorded | undefined {
  const row = store.rawEvent(event);
  const said = conversationSchema.safeParse(
    fieldsOf(row && readEventBody(row.body)?.payload)["conversation"],
  );
  if (!said.success) return undefined;
  const { record, bytes, file } = said.data;
  let list: unknown;
  try {
    list = JSON.parse(store.readText(record));
  } catch {
    // The blob was removed by hand.
    return undefined;
  }
  return {
    entries: z
      .array(z.unknown())
      .catch([])
      .parse(list)
      .flatMap((one) => entrySchema.safeParse(one).data ?? []),
    file,
    expired: bytes > 0 && !hasResults(store.paths.dir, file),
  };
}

const contentsOf = (entry: Entry) => {
  if (entry.type === "thinking") return [entry.text];
  if (entry.type === "todo") return [entry.list];
  const { input, result } = entry;
  return input === undefined ? result.parts : [input, ...result.parts];
};

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

const notKept = (why: NotKept): NotKeptView => ({ why, text: NOT_KEPT[why] });

type KeptRead = z.output<typeof keptSchema>;

/** Why the content cannot be had; undefined when it can. */
function whyNot(kept: KeptRead, expired: boolean): NotKept | undefined {
  if (kept.notKept !== undefined) return kept.notKept;
  if (kept.place === undefined) return "not-written";
  return expired ? "expired" : undefined;
}

function contentView(kept: KeptRead, expired: boolean): ContentView {
  const view: ContentView = { id: kept.id, size: kept.size };
  setIf(view, "left", kept.left);
  setIf(view, "mime", kept.mime);
  const why = whyNot(kept, expired);
  if (why !== undefined) view.notKept = notKept(why);
  return view;
}

function entryView(
  entry: Entry,
  { calls }: TurnListed,
  expired: boolean,
): ConversationEntryView {
  const when = {
    at: entry.at,
    ...(entry.of !== undefined && { of: entry.of }),
  };
  const content = (kept: KeptRead) => contentView(kept, expired);
  if (entry.type === "thinking")
    return {
      ...when,
      type: "thinking",
      text: content(entry.text),
      ...(entry.endedAt !== undefined && { endedAt: entry.endedAt }),
      ...(entry.summary === true && { summary: true }),
    };
  if (entry.type === "todo")
    return { ...when, type: "todo", list: content(entry.list) };
  const { n, input, locations, result } = entry;
  const view: ConversationEntryView = {
    ...when,
    type: "call",
    n,
    result: { kind: result.kind, parts: result.parts.map(content) },
  };
  if (result.exitCode !== undefined && view.result)
    view.result.exitCode = result.exitCode;
  setIf(view, "call", calls[n - 1]);
  setIf(view, "input", input && content(input));
  setIf(
    view,
    "locations",
    locations?.map(({ path, line }) => ({
      path: scrubPaths(path),
      ...(line !== undefined && { line }),
    })),
  );
  return view;
}

/** The entries of a turn whose results are not there: its calls, and while it runs its thoughts between them. */
function entriesNow({ calls, thoughts }: TurnListed): ConversationEntryView[] {
  const after = (number: number) =>
    thoughts
      .filter((thought) => thought.after === number)
      .map(
        ({ after: _, text, ...said }): ConversationEntryView => ({
          type: "thinking",
          ...said,
          newest: text,
        }),
      );
  return [
    ...after(0),
    ...calls.flatMap((call, at) => {
      const entry: ConversationEntryView = { type: "call", n: call.n, call };
      setIf(entry, "at", call.at);
      return [entry, ...after(at + 1)];
    }),
  ];
}

function turnView(store: Store, listed: TurnListed): ConversationTurnView {
  const { turn } = listed;
  // A turn refused at a usage limit has an end in the log too, and nothing to ask for by it.
  const end = turn.events[1];
  const event =
    end !== undefined && store.rawEvent(end)?.type === "turn.completed"
      ? end
      : undefined;
  const recorded = event === undefined ? undefined : recordedOf(store, event);
  const view: ConversationTurnView = { turn, entries: [] };
  setIf(view, "worker", listed.worker);
  setIf(view, "event", event);
  if (recorded !== undefined) {
    const { entries, expired } = recorded;
    if (expired) view.notKept = notKept("expired");
    view.entries = entries.map((entry) => entryView(entry, listed, expired));
    return view;
  }
  if (!turn.running)
    view.notKept = notKept(
      event === undefined ? "not-completed" : "not-recorded",
    );
  view.entries = entriesNow(listed);
  return view;
}

function conversation(
  ctx: UiContext,
  taskId: string,
  n: string,
  worker: string | null,
): ConversationResponse {
  const { store, turns } = turnsOfRange(ctx, taskId, n, worker);
  return { turns: turns.map((listed) => turnView(store, listed)) };
}

// ---------------------------------------------------------------------------
// One content
// ---------------------------------------------------------------------------

function sendNotKept(res: ServerResponse, why: NotKept): void {
  sendText(res, 200, NOT_KEPT[why], { "X-Not-Kept": why });
}

function sendContent(
  ctx: UiContext,
  res: ServerResponse,
  asked: { task: string; event: string; content: number },
  url: URL,
): void {
  const { store, task } = findTask(ctx, asked.task);
  const row = store.rawEvent(asked.event);
  if (row?.type !== "turn.completed" || row.taskId !== task.id)
    throw new HttpError(404, "no such turn in this task");
  const recorded = recordedOf(store, asked.event);
  if (recorded === undefined) return sendNotKept(res, "not-recorded");
  const kept = recorded.entries
    .flatMap(contentsOf)
    .find(({ id }) => id === asked.content);
  if (kept === undefined)
    throw new HttpError(404, "no such content in this turn");
  const why = whyNot(kept, recorded.expired);
  if (why !== undefined || kept.place === undefined)
    return sendNotKept(res, why ?? "not-written");
  const { place, mime } = kept;
  const body = readKept(store.paths.dir, recorded.file, place);
  // Removed between the two reads.
  if (body === undefined) return sendNotKept(res, "expired");
  if (mime !== undefined && DRAWN.has(mime))
    return sendPicture(res, mime, body);
  return sendPage(
    res,
    (start, length) => body.subarray(start, start + length),
    body.length,
    url,
  );
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/visit\/(?<n>[^/]+)\/conversation$/,
    handle: ({ ctx, params, url }) =>
      findTask(ctx, params["task"] ?? "").store.snapshot(() =>
        conversation(
          ctx,
          params["task"] ?? "",
          params["n"] ?? "",
          url.searchParams.get("worker"),
        ),
      ),
  },
  {
    pattern:
      /^\/api\/task\/(?<task>[^/]+)\/conversation\/(?<event>e-[a-z0-9]{4,32})\/(?<content>\d{1,9})$/,
    handle: ({ ctx, res, params, url }) => {
      sendContent(
        ctx,
        res,
        {
          task: params["task"] ?? "",
          event: params["event"] ?? "",
          content: Number(params["content"]),
        },
        url,
      );
      return undefined;
    },
  },
];
