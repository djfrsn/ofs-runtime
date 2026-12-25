/**
 * Shared by the tests that dismiss a proposal from the control room: a scratch home with an open
 * proposal of an earlier version (three tasks that each failed a check; no model), and a dismissal
 * as the page sends it.
 */
import { ACT_TOKEN_HEADER } from "../../src/app/act.js";
import { DISMISS_PATH } from "../../src/app/act-improve.js";
import { listProposals } from "../../src/improve/read.js";
import type { ProposalView } from "../../src/improve/records.js";
import { readConfig } from "../../src/registry/config.js";
import {
  setupIn,
  writeOldProposal,
  type Setup,
} from "../improve/propose-helpers.js";
import { personEnv, useTemp } from "../runtime/helpers.js";
import { type Room, send, type Sent } from "./act-helpers.js";

const temp = useTemp();

export interface Proposed extends Setup {
  /** The registered factory's id. */
  factoryId: string;
  /** The id of the open proposal. */
  proposal: string;
}

/** A home with one open proposal of an earlier version, on a branch or (`git: false`) as a patch. */
export async function proposed(
  options: { git?: boolean } = {},
): Promise<Proposed> {
  const s = await setupIn(temp, options);
  const record = await writeOldProposal(s);
  return { ...s, factoryId: record.factory.id, proposal: record.id };
}

/** The proposals of the home's one factory, as the runtime reads them now. */
export function proposalsOf({ home }: Setup): ProposalView[] {
  const env = personEnv({ OFS_HOME: home });
  const [entry] = readConfig(env).factories;
  if (entry === undefined) throw new Error("no factory is registered");
  return listProposals(entry, env);
}

/** A dismissal as the page sends it: its origin, the session's token, JSON. */
export async function dismiss(
  r: Room,
  body: unknown,
  token?: string,
): Promise<Sent> {
  return send(
    r.port,
    "POST",
    DISMISS_PATH,
    {
      Origin: r.origin,
      "Content-Type": "application/json",
      [ACT_TOKEN_HEADER]: token ?? (await r.session()).token ?? "",
    },
    JSON.stringify(body),
  );
}
