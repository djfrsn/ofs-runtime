/**
 * Says on the root element whether the page is asking its server for something: `data-reading` is
 * there while any read is under way, and gone when none is. Nothing is styled by it. It is for
 * what drives the page from outside (a test, a script, a person's tooling), which can wait for
 * the page to have what it asked for before it reads or measures it.
 */
import type { QueryClient } from "@tanstack/react-query";

const MARK = "data-reading";

/** Keeps the mark as the client's reads begin and end. What it gives stops it, and takes the mark off. */
export function markReading(client: QueryClient, root: Element): () => void {
  const show = () => {
    if (client.isFetching() > 0) root.setAttribute(MARK, "");
    else root.removeAttribute(MARK);
  };
  show();
  const stop = client.getQueryCache().subscribe(show);
  return () => {
    stop();
    root.removeAttribute(MARK);
  };
}
