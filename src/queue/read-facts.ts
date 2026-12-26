/** Reads what landed and what began of a factory's work, for a command (`facts.ts`). */
import type { Store } from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import { unlinkedFolder } from "../registry/git.js";
import {
  type Landed,
  NOTHING_LANDED,
  readLanded,
} from "../ui/server/plans/landed.js";
import { readTips } from "../ui/server/plans/read.js";
import { begunIn, type Facts } from "./facts.js";

export const factsFrom = (
  { tickets, pulls }: Landed,
  store: Store | undefined,
): Facts => ({
  tickets: new Set(tickets.keys()),
  pulls,
  begun: begunIn(store),
});

/** `notice` is told when git could not say what landed: nothing counts as landed then but what is known to have. */
export async function readFacts(
  { path }: RegisteredFactory,
  store: Store | undefined,
  notice: (line: string) => void,
): Promise<Facts> {
  const folder = unlinkedFolder(path);
  if (folder === undefined) return factsFrom(NOTHING_LANDED, store);
  try {
    const { tips } = await readTips(folder);
    const landed =
      tips.landed === undefined
        ? NOTHING_LANDED
        : await readLanded(folder, tips.landed);
    return factsFrom(landed, store);
  } catch (error) {
    notice(
      `warning: what landed is not known: ${error instanceof Error ? error.message : String(error)}`,
    );
    return factsFrom(NOTHING_LANDED, store);
  }
}
