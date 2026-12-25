/** Writing proposal records (see `records.ts`). Only the human-only paths call these. */
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  proposalDir,
  PROPOSAL_FILE,
  PROPOSAL_ID,
  readProposal,
  proposalState,
  type ProposalRecord,
} from "./records.js";

export class ImproveError extends Error {}

export function writeProposal(
  factoryStateDir: string,
  record: ProposalRecord,
): string {
  const dir = proposalDir(factoryStateDir, record.id);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, PROPOSAL_FILE);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(record, null, 2) + "\n");
  renameSync(tmp, file);
  return file;
}

/**
 * Marks an open proposal dismissed: its signals are not counted again. Its branch and worktree
 * are left as they are (the record says how to remove them).
 */
export function dismissProposal(
  factoryStateDir: string,
  id: string,
  who: { by: string; at: string; reason?: string },
): ProposalRecord {
  if (!PROPOSAL_ID.test(id))
    throw new ImproveError(
      `${JSON.stringify(id)} is not a proposal id (proposal ids look like p-1a2b3c4d-1)`,
    );
  const record = readProposal(factoryStateDir, id);
  if (!record)
    throw new ImproveError(
      `no proposal ${id} for this factory (see: ofs improve list)`,
    );
  const state = proposalState(record);
  if (state !== "open")
    throw new ImproveError(
      `proposal ${id} is ${state}, not open; only an open proposal can be dismissed`,
    );
  record.state = "dismissed";
  const dismissed: NonNullable<ProposalRecord["dismissed"]> = {
    at: who.at,
    by: who.by,
  };
  if (who.reason !== undefined) dismissed.reason = who.reason;
  record.dismissed = dismissed;
  writeProposal(factoryStateDir, record);
  return record;
}
