/** What stands beside a page is asked for after what the page itself waits for. */
import type { QueryClient, QueryKey } from "@tanstack/react-query";

/** How long nothing is waited for before a page has what it asked: its next read follows at once. */
const QUIET_MS = 50;

/**
 * Resolves when no other read of the page is without its first answer. One that is read again has
 * an answer and is not waited for. A query awaits it before it asks, so that it counts as under way
 * meanwhile (`reading.ts`).
 */
export async function afterPage(
  client: QueryClient,
  own: QueryKey,
): Promise<void> {
  const [name] = own;
  const isAwaited = () =>
    client.isFetching({
      predicate: ({ state, queryKey }) =>
        state.status === "pending" && queryKey[0] !== name,
    }) > 0;
  await new Promise<void>((resolve) => {
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      clearTimeout(quiet);
      if (isAwaited()) return;
      quiet = setTimeout(() => {
        stop();
        resolve();
      }, QUIET_MS);
    };
    const stop = client.getQueryCache().subscribe(look);
    look();
  });
}
