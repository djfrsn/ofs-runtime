/**
 * One proposal: an agent session changes the factory's files in a worktree of the repository
 * that holds the factory folder (or in a copy, when the folder is not in git), the runtime checks
 * the change mechanically, and the result is a branch with one commit (or a patch file) and a
 * proposal record. Nothing is merged, pushed or opened as a pull request.
 *
 * The commit message holds ids only (proposal, pattern, tasks, events): a factory folder can be
 * in a public repository and the log's text stays on this machine.
 */
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { ValidateResult } from "../load/index.js";
import type {
  AgentDriver,
  EffectiveFactory,
  EffectiveWorker,
} from "../model/types.js";
import {
  checkLoosening,
  checkPaths,
  promptFiles,
  type ChangedPath,
  type Refusal,
} from "./loosen.js";
import type { Pattern } from "./patterns.js";
import {
  firstPrompt,
  readProposalReply,
  retryPrompt,
  type ProposalResult,
} from "./prompt.js";
import { ImproveError, nextProposalId, writeProposal } from "./record-write.js";
import {
  proposalDir,
  type ProposalCost,
  type ProposalRecord,
  type ProposalTurn,
} from "./records.js";
import { listFiles, openWorkspace, type Workspace } from "./workspace.js";

export { commitMessage } from "./workspace.js";

/** Quotes a word for a POSIX shell when needed. */
function shellQuote(s: string): string {
  return /^[A-Za-z0-9_./:@=+-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}

export interface ProposeInput {
  entry: { id: string; name: string; path: string };
  /** `$OFS_HOME/factories/<id>`. */
  stateDir: string;
  pattern: Pattern;
  driver: AgentDriver;
  /** The worker whose harness runs the session (its prompt is replaced by the improve prompt). */
  worker: EffectiveWorker;
  /** The factory's worker id it was made from (`x-ofs.improve.worker`, else the foreman). */
  workerId: string;
  maxTurns: number;
  /** Validates a factory folder (with this machine's component sources). */
  validate: (root: string) => Promise<ValidateResult>;
  who: { by: string; channel: string; interactive: boolean };
  now?: () => Date;
  onProgress?: (line: string) => void;
}

/** The exact commands that compare the current factory with the proposed one on each suite. */
export function benchCommands(
  current: string,
  proposed: string,
  suites: readonly string[],
  outDir: string,
): ProposalRecord["bench"] {
  if (suites.length === 0) {
    return {
      suites: [],
      commands: [],
      note: "the factory has no benchmark suite (benchmarks/<suite>/suite.yaml), so there is nothing to compare the two on; read the diff, or add a suite to the factory first",
    };
  }
  const q = shellQuote;
  const commands: string[] = [];
  for (const s of suites)
    commands.push(
      `ofs bench ${q(s)} --factory ${q(current)} --out ${q(join(outDir, `bench-current-${s}.md`))}`,
    );
  commands.push(`ofs register ${q(proposed)}`);
  for (const s of suites)
    commands.push(
      `ofs bench ${q(s)} --factory ${q(proposed)} --out ${q(join(outDir, `bench-proposed-${s}.md`))}`,
    );
  commands.push(`ofs unregister ${q(proposed)}`);
  return { suites: [...suites], commands };
}

function addCost(turns: TurnUsage[]): ProposalCost {
  let reported = 0;
  const out: ProposalCost = { reported: false, text: "not reported" };
  for (const u of turns) {
    if (u?.costUsd !== undefined) {
      out.costUsd = (out.costUsd ?? 0) + u.costUsd;
      reported += 1;
    }
    if (u?.inputTokens !== undefined)
      out.inputTokens = (out.inputTokens ?? 0) + u.inputTokens;
    if (u?.outputTokens !== undefined)
      out.outputTokens = (out.outputTokens ?? 0) + u.outputTokens;
  }
  if (reported > 0 && out.costUsd !== undefined) {
    out.costUsd = Math.round(out.costUsd * 1e6) / 1e6;
    out.reported = reported === turns.length;
    out.text = `$${out.costUsd.toFixed(4)}${reported < turns.length ? ` (${reported} of ${turns.length} turns reported a cost)` : ""}`;
  }
  return out;
}

function diagnosticsText(result: ValidateResult): string[] {
  return result.diagnostics
    .filter((d) => d.severity === "error")
    .slice(0, 10)
    .map(
      (d) =>
        `the changed factory is not valid: ${d.file ?? "."}${d.pointer ? `:${d.pointer}` : ""} ${d.code} ${d.message}`,
    );
}

/** The pattern as the record keeps it; the signals come last, after a roll-up's members. */
function recordedPattern(p: Pattern): ProposalRecord["pattern"] {
  const pattern: Omit<ProposalRecord["pattern"], "signals"> = {
    id: p.id,
    key: p.key,
    label: p.label,
    count: p.count,
    taskIds: p.taskIds,
    eventIds: p.eventIds,
    why: p.why ?? "threshold",
  };
  if (p.rollup) pattern.rollup = p.rollup;
  return Object.assign(pattern, { signals: p.signals });
}

/** What a turn's usage reports, when the driver reports it. */
type TurnUsage =
  | { costUsd?: number; inputTokens?: number; outputTokens?: number }
  | undefined;

/** The reply and the files of the turn whose change passed every check. */
interface Accepted {
  result: ProposalResult;
  files: string[];
}

/** The turns of a session, what each reported of its use, and the change it ended with. */
interface Session {
  suites: string[];
  turns: ProposalTurn[];
  usage: TurnUsage[];
  accepted?: Accepted;
  /** What the workspace recorded of the accepted change: the commit, or the patch. */
  finished?: Pick<ProposalRecord, "git" | "patch">;
}

/** Whether the factory as the turn left it is still valid, and no looser than before. */
function validityRefusals(
  beforeFactory: EffectiveFactory,
  after: ValidateResult,
): Refusal[] {
  if (!after.effective)
    return diagnosticsText(after).map((message) => ({
      rule: "invalid",
      message,
    }));
  return checkLoosening(beforeFactory, after.effective);
}

/** What the files a turn changed are refused for; none when the change passes every check. */
async function changeRefusals(
  input: ProposeInput,
  ws: Workspace,
  beforeFactory: EffectiveFactory,
  existing: ReadonlySet<string>,
  changed: ChangedPath[],
): Promise<Refusal[]> {
  const reasons: Refusal[] = [];
  if (changed.length === 0)
    reasons.push({ rule: "empty", message: "no file changed" });
  const prompts = new Set(promptFiles(beforeFactory.loaded.factory.data));
  const after =
    changed.length > 0 ? await input.validate(ws.factoryDir) : undefined;
  if (after?.loaded)
    for (const p of promptFiles(after.loaded.factory.data))
      if (!existing.has(p)) prompts.add(p);
  const pathRefusals = checkPaths(changed, prompts);
  reasons.push(...pathRefusals);
  if (after && pathRefusals.length === 0)
    reasons.push(...validityRefusals(beforeFactory, after));
  return reasons;
}

/** The session: turns until one change passes every check, or `maxTurns` turns. */
async function runSession(
  input: ProposeInput,
  ws: Workspace,
  id: string,
  say: (line: string) => void,
): Promise<Session> {
  const before = await input.validate(ws.factoryDir);
  if (!before.effective)
    throw new ImproveError(
      `the factory is not valid now; fix it first (ofs validate ${input.entry.path})`,
    );
  const beforeFactory: EffectiveFactory = before.effective;
  const session: Session = {
    suites: Object.keys(beforeFactory.loaded.benchmarks).toSorted(),
    turns: [],
    usage: [],
  };
  // A prompt file the changed blueprint names may change only when it is new: pointing a stage at an
  // existing file (a script a check runs, say) and then editing it must not pass as a prompt change.
  const existing = new Set(listFiles(ws.factoryDir, Number.MAX_SAFE_INTEGER));
  let prompt = firstPrompt({
    factoryName: input.entry.name,
    pattern: input.pattern,
    files: listFiles(ws.factoryDir),
    factoryYaml: readFileSync(join(ws.factoryDir, "factory.yaml"), "utf8"),
    maxTurns: input.maxTurns,
  });
  const sessionKey = `improve:${id}`;
  for (
    let turn = 1;
    turn <= input.maxTurns && session.accepted === undefined;
    turn += 1
  ) {
    say(`  turn ${turn} of ${input.maxTurns}`);
    const result = await input.driver.runTurn({
      taskId: `improve-${id}`,
      kind: "stage",
      worker: input.worker,
      sessionKey,
      cwd: ws.factoryDir,
      prompt,
      meta: { stage: "improve", attempt: turn },
    });
    session.usage.push(result.usage);
    const reasons: Refusal[] = [];
    const reply = readProposalReply(result.text);
    if (!reply.ok) reasons.push({ rule: "result", message: reply.error });
    const changed = await ws.changed();
    reasons.push(
      ...(await changeRefusals(input, ws, beforeFactory, existing, changed)),
    );
    if (reasons.length === 0 && reply.ok) {
      session.turns.push({ turn });
      session.accepted = {
        result: reply.value,
        files: changed.map((c) => c.path),
      };
    } else {
      session.turns.push({ turn, refused: reasons });
      say(`  refused: ${reasons.map((r) => r.message).join("; ")}`);
      prompt = retryPrompt(
        reasons.map((r) => r.message),
        turn + 1,
        input.maxTurns,
      );
    }
  }
  return session;
}

/** How to compare the current factory with the proposed one; nothing after a refusal. */
function benchOf(
  input: ProposeInput,
  dir: string,
  ws: Workspace,
  session: Session,
): ProposalRecord["bench"] {
  if (!session.accepted)
    return {
      suites: session.suites,
      commands: [],
      note: "refused: no proposal to compare",
    };
  const { finished } = session;
  const proposedFactory =
    finished?.git?.proposedFactory ?? finished?.patch?.copy ?? ws.factoryDir;
  return benchCommands(input.entry.path, proposedFactory, session.suites, dir);
}

/** The record of a proposal after its session. */
function proposalRecord(
  input: ProposeInput,
  id: string,
  dir: string,
  ws: Workspace,
  session: Session,
): ProposalRecord {
  const now = input.now ?? (() => new Date());
  const { accepted, finished } = session;
  const p = input.pattern;
  const record: ProposalRecord = {
    schemaVersion: 1,
    id,
    factory: { id: input.entry.id, name: input.entry.name },
    createdAt: now().toISOString(),
    by: input.who.by,
    channel: input.who.channel,
    interactive: input.who.interactive,
    state: accepted ? "open" : "refused",
    pattern: recordedPattern(p),
    session: {
      worker: input.workerId,
      adapter: input.worker.harness.type,
      model: input.worker.harness.model,
      maxTurns: input.maxTurns,
    },
    turns: session.turns,
    cost: addCost(session.usage),
    mode: ws.mode,
    ...(finished ?? ws.record()),
    files: accepted?.files ?? [],
    summary: accepted?.result.summary ?? "",
    changes: accepted?.result.changes ?? [],
    bench: benchOf(input, dir, ws, session),
  };
  if (!accepted && record.git) delete record.git.commit;
  return record;
}

/** Runs the session and records the proposal (state `open`, or `refused` after the bound). */
export async function propose(input: ProposeInput): Promise<ProposalRecord> {
  const say = input.onProgress ?? (() => undefined);
  const id = nextProposalId(input.stateDir, input.pattern.id);
  const dir = proposalDir(input.stateDir, id);
  const ws = await openWorkspace(input.entry.path, dir, id);
  say(`candidate ${input.pattern.id}: ${input.pattern.label}`);
  say(
    ws.mode === "git"
      ? `proposal ${id}: working on branch ${ws.record().git?.branch} in ${ws.factoryDir}`
      : `proposal ${id}: the factory is not in git; working on a copy in ${ws.factoryDir}`,
  );

  let session: Session;
  try {
    session = await runSession(input, ws, id, say);
    if (session.accepted) session.finished = await ws.finish(id, input.pattern);
    else await ws.discard();
  } catch (error) {
    await ws.discard().catch(() => undefined);
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }

  const record = proposalRecord(input, id, dir, ws, session);
  writeProposal(input.stateDir, record);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return record;
}
