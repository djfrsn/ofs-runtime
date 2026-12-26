/**
 * The conversation of a visit as the server lists it (`ConversationResponse` in
 * `src/ui/server/api/conversation-types.ts`), and one content of it. The list says what each call
 * was and what came back by reference; a content is asked for when it is to be shown.
 */
import { queryOptions, useQueries } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import { useServices } from "../../shell/services.ts";
import { Call, Turn } from "./activity-reads.ts";
import { followsWork, readOr, text, under } from "./depth-reads.ts";

const count = z.number().optional().catch(undefined);
const NotKept = z.object({ why: z.string(), text: z.string() });

const Content = z.object({
  id: z.number(),
  size: z.number(),
  left: count,
  mime: text,
  notKept: NotKept.optional(),
});

/** The window the rows scroll in (`kit/follow-window.tsx`). */
export const WINDOW = ".ofs-window";

export type ContentData = z.infer<typeof Content>;

const Kind = z.enum([
  "change",
  "file",
  "picture",
  "output",
  "matches",
  "list",
  "record",
  "text",
  "nothing",
]);

const when = { at: text, of: count };

const CallEntry = z.object({
  ...when,
  type: z.literal("call"),
  n: z.number(),
  call: Call.optional(),
  input: Content.optional(),
  locations: z
    .array(z.object({ path: z.string(), line: count }))
    .optional()
    .catch(undefined),
  result: z
    .object({
      kind: Kind.catch("text"),
      exitCode: count,
      parts: z.array(Content),
    })
    .optional(),
});
export type CallEntryData = z.infer<typeof CallEntry>;

const ThoughtEntry = z.object({
  ...when,
  type: z.literal("thinking"),
  text: Content.optional(),
  /** Its newest words, in place of `text` while its turn runs: empty before the first. */
  newest: text,
  endedAt: text,
  summary: z.boolean().optional().catch(undefined),
});
export type ThoughtData = z.infer<typeof ThoughtEntry>;
const TodoEntry = z.object({
  ...when,
  type: z.literal("todo"),
  list: Content,
});
export type EntryData = z.infer<
  typeof CallEntry | typeof ThoughtEntry | typeof TodoEntry
>;

const TalkTurn = z.object({
  turn: Turn,
  /** The place of its worker, of a visit in which several worked. */
  worker: count,
  event: text,
  notKept: NotKept.optional(),
  entries: z.array(
    z.discriminatedUnion("type", [CallEntry, ThoughtEntry, TodoEntry]),
  ),
});
export type TalkTurnData = z.infer<typeof TalkTurn>;

const Conversation = z.object({ turns: z.array(TalkTurn) });

/**
 * The turns of a visit, or only those of the worker at this place in it. Null where the server has
 * no such list.
 */
export const conversationQuery = (
  ask: Ask,
  { factory, task }: { readonly factory: string; readonly task: string },
  n: number,
  worker?: number,
) =>
  queryOptions({
    queryKey: ["task", task, "conversation", n, worker],
    queryFn: () =>
      readOr(
        ask,
        under(
          task,
          `visit/${n}/conversation${worker === undefined ? "" : `?worker=${worker}`}`,
        ),
        Conversation,
      ),
    meta: followsWork(factory, task),
    retry: false,
  });

/** Whose contents they are: the turn that ended with `event`. */
export interface TalkOf {
  readonly task: string;
  /** Absent while the turn runs, and then no content can be asked for. */
  readonly event: string | undefined;
}

export const contentPath = (task: string, event: string, content: number) =>
  under(task, `conversation/${encodeURIComponent(event)}/${content}`);

/** More than the server keeps of one content. */
const WHOLE = 1_000_000;
/** How much of the end of a long output says why it failed. */
export const TAIL = 16_384;

/** One content as it was read: its text, or why there is none. */
export type ContentRead =
  | { readonly text: string }
  | { readonly note: string }
  | undefined;

async function readContent(ask: Ask, path: string): Promise<ContentRead> {
  const reply = await ask(path);
  if (!reply.ok) return { note: "It could not be read." };
  const said = await reply.text();
  return reply.headers.get("X-Not-Kept") === null
    ? { text: said }
    : { note: said };
}

/**
 * The texts of these contents, in their order, asked for when `on`; undefined for one that is being
 * read. A content never changes, so it is read once. With `end` only the end of a long one is.
 */
export function useContents(
  { task, event }: TalkOf,
  contents: readonly ContentData[],
  on: boolean,
  end = false,
): readonly ContentRead[] {
  const { ask } = useServices();
  const reads = useQueries({
    queries: contents.map(({ id, size, left = 0, notKept }) => {
      const from = end ? Math.max(0, size - left - TAIL) : 0;
      const search = from > 0 ? `?offset=${from}` : "";
      return {
        queryKey: ["task-content", task, event, id, from],
        queryFn: () =>
          readContent(
            ask,
            `${contentPath(task, event ?? "", id)}${search}${search === "" ? "?" : "&"}limit=${WHOLE}`,
          ),
        enabled: on && event !== undefined && notKept === undefined,
        staleTime: Number.POSITIVE_INFINITY,
        retry: false,
      };
    }),
  });
  return contents.map(({ notKept }, at) => {
    if (notKept !== undefined) return { note: notKept.text };
    const read = reads[at];
    return read?.isError === true
      ? { note: "It could not be read." }
      : read?.data;
  });
}
