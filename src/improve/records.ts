/**
 * Proposal records: one JSON file per proposal under the factory's folder in `$OFS_HOME`
 * (`factories/<id>/improve/<proposal-id>/proposal.json`). Records hold log text (the pattern's
 * excerpts, the agent's notes) and stay on this machine; nothing here is written to a
 * repository. This module only reads (records, and git to see whether a proposal was merged);
 * `record-write.ts` writes.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gitSync } from "../registry/git.js";
import type { PatternKey, RollupInfo } from "./patterns.js";
import type { Refusal } from "./loosen.js";
import type { Signal } from "./signals.js";

export const PROPOSAL_FILE = "proposal.json";
export const PROPOSAL_ID = /^p-[0-9a-f]{8}-\d{1,4}$/;

/** State on disk. `merged` is never stored: it is read from git. */
export type StoredState = "open" | "dismissed" | "refused";
/** State as shown: `merged` when the proposal's commit is in the factory repository's current branch. */
export type ProposalState = "open" | "merged" | "dismissed" | "refused";

export interface ProposalChange {
  /** Factory-relative path. */
  file: string;
  /** What the change is (the agent's words). */
  why: string;
  /** What it is expected to prevent (the agent's words). */
  prevents: string;
}

export interface ProposalCost {
  /** True when the adapter reported a cost for every turn. */
  reported: boolean;
  costUsd?: number;
  inputTokens?: number;
  outputTokens?: number;
  /** "not reported", or the sum with how many turns reported it. */
  text: string;
}

export interface ProposalTurn {
  turn: number;
  /** Why the runtime refused the result of this turn (absent for the accepted turn). */
  refused?: Refusal[];
}

export interface ProposalRecord {
  schemaVersion: 1;
  id: string;
  factory: { id: string; name: string };
  createdAt: string;
  /** Who started it and from where (`human`, `cli`, interactive or not). */
  by: string;
  channel: string;
  interactive: boolean;
  state: StoredState;
  pattern: {
    id: string;
    key: PatternKey;
    label: string;
    count: number;
    taskIds: string[];
    eventIds: string[];
    why: "threshold" | "task" | "rollup";
    /** Set when the pattern is a roll-up: its member patterns. */
    rollup?: RollupInfo;
    /** The signals, with their excerpts (log text: kept in $OFS_HOME only). */
    signals: Signal[];
  };
  /** The worker whose harness ran the session, and the bound on its turns. */
  session: { worker: string; adapter: string; model: string; maxTurns: number };
  turns: ProposalTurn[];
  cost: ProposalCost;
  /** `git`: a branch in the repository that holds the factory folder; `patch`: the factory is not in git. */
  mode: "git" | "patch";
  git?: {
    /** The work tree root of the factory's repository (the person's checkout). */
    repository: string;
    /** The factory folder relative to `repository` ('' when it is the root). */
    factoryDir: string;
    branch: string;
    /** The commit the branch was cut from (the repository's HEAD then). */
    base: string;
    /** The proposal's one commit (absent for a refused proposal). */
    commit?: string;
    /** The worktree of the branch, under $OFS_HOME, kept for reading and benchmarking. */
    worktree: string;
    /** The proposed factory folder inside the worktree. */
    proposedFactory: string;
  };
  patch?: { file: string; copy: string };
  /** Changed files, factory-relative. */
  files: string[];
  summary: string;
  changes: ProposalChange[];
  /** The exact commands that compare the current factory with the proposed one. */
  bench: { suites: string[]; commands: string[]; note?: string };
  dismissed?: { at: string; by: string; reason?: string };
}

export interface ProposalView extends ProposalRecord {
  /** The state as shown (merged from git). */
  current: ProposalState;
}

/** `factories/<id>/improve` under the given factory state directory. */
export function improveDir(factoryStateDir: string): string {
  return join(factoryStateDir, "improve");
}

export function proposalDir(factoryStateDir: string, id: string): string {
  if (!PROPOSAL_ID.test(id))
    throw new Error(`not a proposal id: ${JSON.stringify(id)}`);
  return join(improveDir(factoryStateDir), id);
}

export function readProposal(
  factoryStateDir: string,
  id: string,
): ProposalRecord | undefined {
  const file = join(proposalDir(factoryStateDir, id), PROPOSAL_FILE);
  if (!existsSync(file)) return undefined;
  return JSON.parse(readFileSync(file, "utf8")) as ProposalRecord;
}

/**
 * Whether a file holds a proposal record: it has every field a reader of one must be able to
 * read without checking — its id, when it was made, and a pattern with an id and the event ids
 * of its signals (which is what counting used signals walks). A file that does not is not a
 * proposal — half-written, or another tool's — and no reader has to cope with it.
 */
function looksLikeRecord(record: ProposalRecord): boolean {
  if (
    typeof record.id !== "string" ||
    !PROPOSAL_ID.test(record.id) ||
    typeof record.createdAt !== "string"
  )
    return false;
  const pattern = record.pattern as ProposalRecord["pattern"] | undefined;
  return (
    typeof pattern === "object" &&
    pattern !== null &&
    typeof pattern.id === "string" &&
    Array.isArray(pattern.eventIds)
  );
}

/** Every proposal of a factory, oldest first. Unreadable files are skipped. */
export function readProposals(factoryStateDir: string): ProposalRecord[] {
  const dir = improveDir(factoryStateDir);
  if (!existsSync(dir)) return [];
  const out: ProposalRecord[] = [];
  for (const name of readdirSync(dir)) {
    if (!PROPOSAL_ID.test(name)) continue;
    try {
      const record = readProposal(factoryStateDir, name);
      if (record && looksLikeRecord(record)) out.push(record);
    } catch {
      // a half-written or foreign file: not a proposal
    }
  }
  return out.sort(
    (a, b) =>
      a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
}

/**
 * Whether a git proposal was merged: its commit is an ancestor of the current branch (`HEAD`)
 * of the factory's repository. A squash or rebase merge makes a new commit and is not seen.
 */
export function isMerged(record: ProposalRecord): boolean {
  const g = record.git;
  if (record.mode !== "git" || !g?.commit) return false;
  // The merge base of a commit and HEAD is the commit itself exactly when it is an ancestor of HEAD.
  return gitSync(g.repository, ["merge-base", g.commit, "HEAD"]) === g.commit;
}

export function proposalState(record: ProposalRecord): ProposalState {
  if (record.state === "dismissed" || record.state === "refused")
    return record.state;
  return isMerged(record) ? "merged" : "open";
}

export function viewProposal(record: ProposalRecord): ProposalView {
  return { ...record, current: proposalState(record) };
}

/** Event ids of the signals behind proposals a person merged or dismissed: they are not counted again. */
export function usedEventIds(records: readonly ProposalRecord[]): Set<string> {
  const out = new Set<string>();
  for (const r of records) {
    const state = proposalState(r);
    if (state === "merged" || state === "dismissed")
      for (const id of r.pattern.eventIds) out.add(id);
  }
  return out;
}
