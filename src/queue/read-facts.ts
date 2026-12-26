/** Reads what landed and what began of a factory's work, for a command and for the runner (`facts.ts`). */
import { hostname } from "node:os";
import type { Store } from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import { unlinkedFolder } from "../registry/git.js";
import { type RunLimits, slotsLeft } from "../runtime/factory-slots.js";
import {
  type Landed,
  NOTHING_LANDED,
  readLanded,
} from "../ui/server/plans/landed.js";
import { readTips } from "../ui/server/plans/read.js";
import { type Facts, tasksIn } from "./facts.js";
import { type AtTip, MovedReader } from "./moved.js";

/** Whose facts: the factory, and the limits of the machine (`runLimits`). */
export interface FactsOf {
  entry: RegisteredFactory;
  store: Store | undefined;
  limits: RunLimits;
}

export const factsFrom = (
  { tickets, pulls }: Landed,
  { entry, store, limits }: FactsOf,
): Facts => ({
  tickets: new Set(tickets.keys()),
  pulls,
  ...tasksIn(store),
  slots: slotsLeft(entry, limits),
  here: hostname(),
});

/** What landed, read again only when the default branch has another commit. */
export class LandedReader {
  private last: { tip: string; landed: Landed } | undefined;

  /** Throws when git cannot say it. */
  async read({ path }: RegisteredFactory): Promise<AtTip> {
    const folder = unlinkedFolder(path);
    if (folder === undefined) return { landed: NOTHING_LANDED };
    const { landed: tip } = (await readTips(folder)).tips;
    if (tip === undefined) return { folder, landed: NOTHING_LANDED };
    if (this.last?.tip !== tip)
      this.last = { tip, landed: await readLanded(folder, tip) };
    return { folder, ...this.last };
  }
}

/** What else a command asks of git. */
interface Besides {
  /** What changed of what the requests name: for who reads the tasks. */
  moved?: boolean;
  /** A branch that a write names and no task of the queue may have yet. */
  branch?: string | undefined;
}

/** `notice` is told when git could not say what landed: nothing counts as landed then but what is known to have. */
export async function readFacts(
  of: FactsOf,
  notice: (line: string) => void,
  { moved = false, branch }: Besides = {},
): Promise<Facts> {
  const { entry, store } = of;
  try {
    const at = await new LandedReader().read(entry);
    const reader = new MovedReader();
    return {
      ...factsFrom(at.landed, of),
      ...(moved
        ? await reader.read(at, store)
        : { targets: await reader.targets(at, store, branch) }),
    };
  } catch (error) {
    notice(
      `warning: what landed is not known: ${error instanceof Error ? error.message : String(error)}`,
    );
    return factsFrom(NOTHING_LANDED, of);
  }
}
