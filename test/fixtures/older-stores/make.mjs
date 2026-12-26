// Writes the state store of a small factory with the code of an earlier release, as JSON on
// stdout: what `test/exec/older-store.test.ts` opens with the code of today. It runs against the
// built files of that release, never against today's:
//
//   git worktree add <folder> <tag>; (cd <folder>; npm ci)
//   node test/fixtures/older-stores/make.mjs <folder>/dist > test/fixtures/older-stores/<tag>.json
//
// WHEN TO ADD THE NEXT ONE: in the change that raises SCHEMA_VERSION (src/exec/store.ts), when the
// newest release has a schema that no file here has. Keep the older files: each is a store that
// somebody still has. Where that release's code has moved, change this script to fit it.
//
// Every name in it is made up. The folder it works in is written as `/srv/ofs`, before the
// release's code sees the text, so the digests are right and no path of a machine is kept.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

const dist = process.argv[2];
if (!dist) throw new Error("usage: node make.mjs <dist folder of the release>");
const from = (file) => import(pathToFileURL(resolve(dist, file)).href);
const { Store } = await from("exec/store.js");
const { Executor } = await from("exec/executor.js");
const { FakeAgent, reply } = await from("exec/fake-agent.js");
const { newEvent } = await from("exec/events.js");
const { answerGate } = await from("exec/gates.js");
const { cancelTask, rootRunId } = await from("exec/interventions.js");
const { resolveTask } = await from("exec/resolve-task.js");

const home = mkdtempSync(join(tmpdir(), "ofs-older-store-"));
process.env.OFS_HOME = home;
process.on("exit", () => rmSync(home, { recursive: true, force: true }));

const worker = (id, role) => ({
  id,
  local: true,
  role,
  prompt: `You are the ${id}.`,
  harness: { type: "fake", model: "fake-model-1" },
  secrets: [],
  mcpServers: {},
  requiredRepos: [],
  hooks: [],
  ext: {},
});
const stage = (name, to, gates = []) => ({
  kind: "leaf",
  name,
  worker: "foreman",
  prompt: `Do the ${name} work.`,
  gates,
  to: [{ to, ext: {} }],
  ext: { "x-ofs": { maxAttempts: 1 } },
});
const root = join(home, "factory");
const factory = {
  root,
  name: "older",
  repositories: [],
  codeForges: [],
  workers: { foreman: worker("foreman", "foreman") },
  foreman: "foreman",
  blueprint: {
    root: {
      name: "root",
      worker: "foreman",
      start: [{ to: "write", ext: {} }],
      stages: {
        write: stage("write", "ship"),
        ship: stage("ship", "end", [
          {
            name: "go_live",
            prompt: "Release it?",
            outputs: "'ship' or 'stop'.",
            ext: { "x-ofs": { answers: ["ship", "stop"] } },
          },
        ]),
      },
    },
    ext: {},
  },
  ext: {},
  loaded: {
    root,
    factory: { file: "factory.yaml", data: { name: "older" } },
    workers: {},
    automations: {},
    runners: {},
    webhooks: {},
    scorers: {},
    benchmarks: {},
    skillFiles: [],
  },
  components: [],
};

let clock = Date.UTC(2026, 0, 2, 3, 4, 5);
const store = Store.open(factory, { now: () => (clock += 1000) });
/**
 * The value with the folder this runs in replaced, also in the texts inside it, and the factory's
 * id with it: the test gives the store another id, and the digest of a text must still be right.
 */
const placeless = (value) =>
  JSON.parse(
    JSON.stringify(value).replaceAll(home, "/srv/ofs").replaceAll(store.factoryId, "older"),
  );
for (const method of ["putText", "append", "insertTurn", "putSession"]) {
  const write = store[method].bind(store);
  store[method] = (...given) => write(...placeless(given));
}
/** The task whose agent never gives a result. */
let breaks;
const agent = new FakeAgent(
  (turn) =>
    turn.taskId === breaks
      ? { raw: "I could not do it." }
      : reply.done(
          { summary: `Did the ${turn.meta.stage} work.` },
          {
            // The first reply is too long to stay in its event, so it is kept in a blob.
            text: agent.calls.length === 1 ? "I looked at one more file. ".repeat(80) : "Done.",
            usage: { inputTokens: 1200, outputTokens: 80, costUsd: 0.02 },
          },
        ),
  { sessions: store.sessions },
);
const executor = new Executor({ factory, store, driver: agent });
const person = { by: "human", channel: "cli", interactive: true };

// Ended, with a gate a delegate answered.
const shipped = executor.createTask("Add a --quiet flag. It's for scripts.", {
  ticket: "X-quiet",
  name: "Quiet flag",
  nameFrom: "person",
});
const { openGates } = await executor.run(shipped.id);
answerGate(
  store,
  openGates[0].id,
  {
    choice: "ship",
    text: "Looks right.",
    channel: "cli",
    delegate: "steward",
    rule: { factory: "any", gate: "go_live" },
  },
  "delegate",
);
await executor.run(shipped.id);

// Failed, and finished by hand.
const failed = executor.createTask("Break the build, then mend it.", {
  ticket: "X-mend",
});
breaks = failed.id;
await executor.run(failed.id);
resolveTask(
  store,
  failed.id,
  { note: "Mended by hand.", commit: "0123456789abcdef0123456789abcdef01234567" },
  person,
);

// Waits at its gate, with a name that was changed.
const waiting = executor.createTask("Explain the retry rules.", {
  name: "Retry",
  nameFrom: "derived",
});
await executor.run(waiting.id);
store.append(
  waiting.id,
  [newEvent("task.renamed", { by: "human", channel: "cli", name: "Retry rules" })],
  { runId: rootRunId(waiting.id) },
);

// Cancelled before it ran, and one an automation started that is still in the queue.
const cancelled = executor.createTask("Drop the old flag.");
cancelTask(store, cancelled.id, { ...person, reason: "not needed" });
const queued = executor.createTask("Sort the list by age.", {
  ticket: "I-7",
  name: "Sort the list",
  nameFrom: "derived",
  trigger: { automation: "issues", key: "7" },
});
store.recordPoll(
  {
    automation: "issues",
    at: new Date(clock).toISOString(),
    durationMs: 40,
    listed: 2,
    started: [{ key: "7", taskId: queued.id }],
    refused: [{ key: "8", reason: "it has no text" }],
  },
  { keep: { days: 30, polls: 50 }, refusals: new Map([["8", "it has no text"]]) },
);
// A runner that has just begun with the task.
store.armTrigger("issues", clock);
store.claimantId();
store.noteClaimEnd(shipped.id, store.maxSeq());
store.acquireLease(queued.id, "older-runner", 60_000);
store.putLiveTurn({
  taskId: queued.id,
  sessionKey: `${queued.id}/foreman`,
  startedEvent: "e-0000000000",
  runner: "older-runner",
  startedAt: clock,
  updatedAt: clock,
  toolCalls: [],
});
const { stateDb, id } = store.paths;
const blobDir = store.blobDir;
store.close();

/** A value as SQL writes it. */
const literal = (value) =>
  value === null
    ? "NULL"
    : Number.isFinite(value)
      ? String(value)
      : `'${value.replaceAll("'", "''")}'`;
const db = new DatabaseSync(stateDb, { readOnly: true });
const made = db
  .prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY rowid")
  .all()
  .filter(({ name }) => !name.startsWith("sqlite_"));
const tables = made.filter(({ type }) => type === "table");
const rowsOf = (name) =>
  db
    .prepare(`SELECT * FROM ${name}`)
    .all()
    .map((row) => `INSERT INTO ${name} VALUES (${Object.values(row).map(literal).join(", ")})`);
const rows = [
  ...tables.flatMap(({ name }) => rowsOf(name)),
  // SQLite filled this one while the rows above went in: the numbers the next rows get.
  "DELETE FROM sqlite_sequence",
  ...rowsOf("sqlite_sequence"),
];
db.close();
const blobs = Object.fromEntries(
  readdirSync(blobDir)
    .toSorted()
    .map((name) => [name, readFileSync(join(blobDir, name), "utf8")]),
);
const sql = [
  ...tables.map((table) => table.sql),
  ...rows,
  ...made.filter(({ type }) => type !== "table").map((other) => other.sql),
];
const text = JSON.stringify({ factoryId: id, sql, blobs }, null, 1);
if (text.includes(home)) throw new Error("the store names the folder it was made in");
process.stdout.write(`${text}\n`);
