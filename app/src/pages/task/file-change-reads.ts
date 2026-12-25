/**
 * The lines of one file a task changed (`GET /api/task/<id>/file-change`), or a trial of a benchmark
 * (`GET /api/bench-trial/file-change`), a part at a time, as the list of files draws them.
 */
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { z } from "zod";
import type { ChangeHunk } from "../../kit/change.tsx";
import { useServices } from "../../shell/services.ts";
import { readOr, text, under } from "./depth-reads.ts";

const Line = z.object({
  kind: z.enum(["same", "removed", "added"]),
  before: z.number().optional(),
  after: z.number().optional(),
  text: z.string(),
  more: z.number().optional(),
});

const Place = z.object({
  in: text,
  continues: z.boolean().optional(),
  lines: z.array(Line),
});

/** What every answer but `gone` says: the file, and the two commits it is compared between; a trial's change is a patch and names none. */
const compared = {
  from: text,
  change: z.enum(["changed", "added", "removed", "renamed"]),
  base: text,
  head: text,
  removed: z.number(),
};

const Answer = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("lines"),
    ...compared,
    places: z.array(Place),
    rest: z
      .object({ lines: z.number(), places: z.number(), from: z.number() })
      .optional(),
  }),
  z.object({
    state: z.literal("binary"),
    ...compared,
    bytes: z.object({
      before: z.number().nullable(),
      after: z.number().nullable(),
    }),
  }),
  z.object({ state: z.literal("too-large"), ...compared, why: z.string() }),
  z.object({ state: z.literal("gone"), why: z.string() }),
]);

export type FileAnswer = z.infer<typeof Answer>;
type LinesAnswer = Extract<FileAnswer, { state: "lines" }>;

/** The file that is asked for. */
export interface AskedFile {
  /** The read that has its lines, without the names below: `fileChangeOf` a task. */
  readonly read: string;
  readonly repository: string;
  readonly path: string;
  /** What the counts of the list are of: with another, the lines are read again. */
  readonly at: string;
}

/** The read of the lines of a file a task changed. */
export const fileChangeOf = (task: string) => under(task, "file-change");

/** The places of the parts read so far; one that goes on in the next part is one place. */
function hunksOf(parts: readonly LinesAnswer[]): ChangeHunk[] {
  const hunks: ChangeHunk[] = [];
  for (const { places } of parts)
    for (const { in: name = "", continues, lines } of places) {
      const last = hunks.at(-1);
      if (continues === true && last !== undefined) {
        hunks[hunks.length - 1] = {
          ...last,
          lines: [...last.lines, ...lines],
        };
        continue;
      }
      const [first] = lines;
      const id = `${first?.kind} ${first?.before} ${first?.after}`;
      // The array of the answer itself, so that what was read of it stays read.
      hunks.push({ id, header: name, lines });
    }
  return hunks;
}

/** The parts of the one change the first part is of. */
function partsOf(pages: readonly (FileAnswer | null)[]): LinesAnswer[] {
  const parts = pages.flatMap((page) =>
    page?.state === "lines" ? [page] : [],
  );
  const [begin] = parts;
  return parts.filter(
    ({ base, head }) => base === begin?.base && head === begin?.head,
  );
}

/**
 * What was changed in the file, read once it is `open`. `first` is its first part: undefined while it is read, null
 * where the change has no such file. The rest is read when it is asked for.
 */
export function useFileChange(asked: AskedFile, open: boolean) {
  const { ask } = useServices();
  const { read: from, repository, path, at } = asked;
  const read = useInfiniteQuery({
    queryKey: ["file-change", from, repository, path, at],
    queryFn: ({ pageParam }) => {
      const search = new URLSearchParams({ repository, path });
      if (pageParam > 0) search.set("from", String(pageParam));
      const joint = from.includes("?") ? "&" : "?";
      return readOr(ask, `${from}${joint}${search}`, Answer);
    },
    initialPageParam: 0,
    getNextPageParam: (last) =>
      last?.state === "lines" ? last.rest?.from : undefined,
    enabled: open,
    placeholderData: keepPreviousData,
    // Between two commits nothing changes; a change that could not be read may be there later.
    staleTime: ({ state }) =>
      state.data?.pages[0]?.state === "gone" ? 0 : Number.POSITIVE_INFINITY,
  });
  const pages = read.data?.pages;
  const first = pages?.[0];
  const parts = useMemo(() => partsOf(pages ?? []), [pages]);
  // The same lines while the answer is the same, so that their colours are not worked out again.
  const hunks = useMemo(() => hunksOf(parts), [parts]);
  const rest = parts.at(-1)?.rest;
  const asks = read.data?.pageParams[parts.length - 1] ?? 0;
  const load = async () => {
    const { data, isError } = await read.fetchNextPage();
    // The server compares other commits than for the first part: all parts are read again.
    if (!isError && data && partsOf(data.pages).length < data.pages.length)
      await read.refetch();
  };
  return {
    first,
    failed: read.isError && first === undefined,
    again: () => void read.refetch(),
    hunks,
    rest: rest && {
      ...rest,
      /** How many of them one more part has. */
      next: Math.min(rest.lines, rest.from - asks),
      loading: read.isFetching,
      failed: read.isFetchNextPageError,
      load: () => void load(),
    },
  };
}
