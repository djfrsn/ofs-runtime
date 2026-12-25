/**
 * A proposal by its id alone, from any folder: the registered factories are asked in turn, since
 * a proposal's id is made from its pattern's and says nothing of its factory. Reads only.
 */
import { TASK_ID_PATTERN } from "../exec/ids.js";
import { readConfig, type RegisteredFactory } from "../registry/config.js";
import { findFactory } from "../registry/registry.js";
import { proposalFolder, proposalOf } from "./read.js";
import { ImproveError } from "./record-write.js";
import { PROPOSAL_ID, type ProposalView } from "./records.js";

/** A proposal, the registered factory it was made for and the folder of its record. */
export interface FoundProposal {
  entry: RegisteredFactory;
  proposal: ProposalView;
  folder: string;
}

const named = (entry: RegisteredFactory) => `${entry.name} (${entry.id})`;

/**
 * The proposal `id` names. With `factory` (a name, an id or a path) only that factory is asked.
 * Throws an `ImproveError` when no registered factory has it, and when two have: the message
 * names both, and `--factory` chooses.
 */
export function findProposal(
  id: string,
  env: NodeJS.ProcessEnv,
  factory?: string,
): FoundProposal {
  if (TASK_ID_PATTERN.test(id))
    throw new ImproveError(
      `proposal ${id} is a task, which holds no change of its own: the task its approval started makes it (ofs improve show ${id}), and its branch is what a comparison would need`,
    );
  if (!PROPOSAL_ID.test(id))
    throw new ImproveError(
      `not a proposal id: ${JSON.stringify(id)} (ofs improve list shows them)`,
    );
  const registered = readConfig(env).factories;
  const asked =
    factory === undefined ? registered : [findFactory(registered, factory)];
  const found: FoundProposal[] = [];
  for (const entry of asked) {
    const proposal = proposalOf(entry, env, id);
    if (proposal !== undefined)
      found.push({ entry, proposal, folder: proposalFolder(entry, env, id) });
  }
  const [first, second] = found;
  if (first === undefined)
    throw new ImproveError(
      factory === undefined
        ? `no registered factory has a proposal ${id} (ofs improve list --factory <name> shows a factory's proposals)`
        : `factory ${asked.map(named).join(", ")} has no proposal ${id}`,
    );
  if (second !== undefined)
    throw new ImproveError(
      `proposal ${id} is in more than one registered factory: ${found.map((f) => named(f.entry)).join(" and ")}; pass --factory <id>`,
    );
  return first;
}
