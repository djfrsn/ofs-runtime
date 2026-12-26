/** Reads what landed and what began of a factory's work, for a command and for the runner (`facts.ts`). */
import { hostname } from "node:os";
import type { Store } from "../exec/store.js";
import type { MachineConfig, RegisteredFactory } from "../registry/config.js";
import { unlinkedFolder } from "../registry/git.js";
import { configuredSlots } from "../registry/limits-config.js";
import {
  type Landed,
  NOTHING_LANDED,
  readLanded,
} from "../ui/server/plans/landed.js";
import { readTips } from "../ui/server/plans/read.js";
import { type Facts, tasksIn } from "./facts.js";

/** Whose facts: the factory, and the limits of the machine's config. */
export interface FactsOf {
  entry: RegisteredFactory;
  store: Store | undefined;
  limits: MachineConfig["limits"];
}

export const factsFrom = (
  { tickets, pulls }: Landed,
  { entry, store, limits }: FactsOf,
): Facts => ({
  tickets: new Set(tickets.keys()),
  pulls,
  ...tasksIn(store),
  slots: configuredSlots(entry, limits),
  here: hostname(),
});

/** What landed, read again only when the default branch has another commit. */
export class LandedReader {
  private last: { tip: string; landed: Landed } | undefined;

  /** Throws when git cannot say it. */
  async read({ path }: RegisteredFactory): Promise<Landed> {
    const folder = unlinkedFolder(path);
    if (folder === undefined) return NOTHING_LANDED;
    const { landed: tip } = (await readTips(folder)).tips;
    if (tip === undefined) return NOTHING_LANDED;
    if (this.last?.tip !== tip)
      this.last = { tip, landed: await readLanded(folder, tip) };
    return this.last.landed;
  }
}

/** `notice` is told when git could not say what landed: nothing counts as landed then but what is known to have. */
export async function readFacts(
  of: FactsOf,
  notice: (line: string) => void,
): Promise<Facts> {
  try {
    return factsFrom(await new LandedReader().read(of.entry), of);
  } catch (error) {
    notice(
      `warning: what landed is not known: ${error instanceof Error ? error.message : String(error)}`,
    );
    return factsFrom(NOTHING_LANDED, of);
  }
}
