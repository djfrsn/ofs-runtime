/**
 * Where the long texts of an event (a prompt, a reply, a check's output) are read from:
 * `/api/task/<id>/text/<event-id>?path=&offset=&limit=`, plain text a page at a time, with its
 * size in `X-Total-Size` and the next page's offset in `X-Next-Offset`. The data layer parses JSON
 * only and does not hand a view its fetcher, so the page's own GET fetcher is given here, and a
 * test gives its own.
 */
import { createContext, type ReactNode, useContext } from "react";
import { z } from "zod";
import { browserFetcher, type Fetcher } from "../../data/api.ts";

const TextFetcherContext = createContext<Fetcher>(browserFetcher);

export function TextFetcherProvider(props: {
  readonly fetcher: Fetcher;
  readonly children: ReactNode;
}) {
  return (
    <TextFetcherContext.Provider value={props.fetcher}>
      {props.children}
    </TextFetcherContext.Provider>
  );
}

export function useTextFetcher(): Fetcher {
  return useContext(TextFetcherContext);
}

/** One page of a text: the page, the whole size in bytes, and where the next page starts. */
export interface TextPage {
  readonly text: string;
  readonly total: number;
  readonly next: number | null;
}

/** The size of a page this page asks for, in bytes. */
const PAGE_BYTES = 64 * 1024;

/** A byte count in a header: digits only (an absent header is `null`, never 0). */
const offsetHeader = z.string().regex(/^\d+$/).transform(Number);

/** The path of one text of one event of a task. */
export function textPath(taskId: string, eventId: string, at: string): string {
  const task = encodeURIComponent(taskId);
  const event = encodeURIComponent(eventId);
  return `/api/task/${task}/text/${event}?path=${encodeURIComponent(at)}`;
}

/** GETs one page of a text from `offset`. A refusal is an error that says the status. */
export async function readTextPage(
  fetcher: Fetcher,
  path: string,
  offset: number,
): Promise<TextPage> {
  const response = await fetcher(
    `${path}&offset=${offset}&limit=${PAGE_BYTES}`,
  );
  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText}`.trim());
  }
  const text = await response.text();
  const total = offsetHeader.safeParse(response.headers.get("X-Total-Size"));
  const next = offsetHeader.safeParse(response.headers.get("X-Next-Offset"));
  return {
    text,
    total: total.success ? total.data : offset + text.length,
    next: next.success ? next.data : null,
  };
}
