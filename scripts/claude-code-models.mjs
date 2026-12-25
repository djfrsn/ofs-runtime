/**
 * Writes the file `scripts/correct-models.mjs` reads, from Claude Code's own transcripts: the model version
 * that answered in each session of a factory whose turns name an alias (`opus`), which says no
 * version.
 *
 *   node scripts/claude-code-models.mjs --factory <id> --out <file>
 *     [--home <OFS_HOME>] [--transcripts <dir>]
 *
 * `--factory` is the factory's id (`ofs list`), the name of its folder under `factories/` of the
 * home (default: `OFS_HOME`, else `~/.ofs`). `--transcripts` is the folder `projects` of Claude
 * Code's config (default: under `CLAUDE_CONFIG_DIR`, else `~/.claude`), which holds a folder for
 * each place it ran in and there `<session id>.jsonl`, one JSON line a message.
 *
 * It opens the factory's state read-only, reads the transcripts and writes the output file, nothing
 * else. A session whose messages name two models, one whose messages name none and one without a
 * transcript get no line and are listed, and so is a conversation whose session is not known. Run
 * again, it writes the file anew.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const SOURCE = "Claude Code's transcript of the session";
/** What Claude Code writes as the model of a message it made itself, such as an error's text. */
const NO_MODEL = "<synthetic>";

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
}

/** A name without a digit names no version; what stands in brackets (`opus[1m]`) is not the name. */
const isAlias = (model = "") =>
  model !== "" && !/\d/.test(model.replace(/\[.*\]$/, ""));

/**
 * The sessions whose completed turns name an alias. The log's session events say which session a
 * conversation is in; for a conversation they say nothing of (a judge's, in an old log) the stored
 * transcript of its turns does, when it names one session. The conversations for which neither does
 * are `unnamed`.
 */
function aliasSessions(stateDb) {
  const db = new DatabaseSync(stateDb, { readOnly: true });
  try {
    const stored = db.prepare(
      "SELECT DISTINCT session_id AS id FROM turns WHERE task_id = ? AND session_key = ?",
    );
    const events = db
      .prepare(
        "SELECT task_id, type, body FROM events WHERE type IN ('session.configured', 'session.started', 'session.resumed', 'turn.completed') ORDER BY seq",
      )
      .all();
    const current = new Map();
    const sessions = new Set();
    const unnamed = new Set();
    for (const { task_id: task, type, body } of events) {
      const { model, payload } = JSON.parse(body);
      const { sessionKey, sessionId } = payload;
      const conversation = JSON.stringify([task, sessionKey]);
      if (type !== "turn.completed") {
        current.set(conversation, sessionId);
        continue;
      }
      if (!isAlias(model)) continue;
      let session = current.get(conversation) ?? null;
      if (session === null) {
        const ids = stored.all(task, sessionKey);
        if (ids.length === 1) session = ids[0].id;
      }
      if (session === null)
        unnamed.add(`conversation ${sessionKey} of task ${task}`);
      else sessions.add(session);
    }
    return { sessions: [...sessions], unnamed: [...unnamed] };
  } finally {
    db.close();
  }
}

/** The models the messages of a transcript name. A line that is no JSON (cut short) is passed over. */
function modelsIn(file) {
  const models = new Set();
  for (const line of readFileSync(file, "utf8").split("\n")) {
    let model;
    try {
      model = JSON.parse(line)?.message?.model ?? NO_MODEL;
    } catch {
      continue;
    }
    if (model !== NO_MODEL) models.add(model);
  }
  return models;
}

function main() {
  const factory = arg("factory");
  const out = arg("out");
  if (factory === undefined || out === undefined)
    throw new Error("give --factory <id> and --out <file>");
  const home = arg("home", process.env.OFS_HOME ?? join(homedir(), ".ofs"));
  const config = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude");
  const transcripts = arg("transcripts", join(config, "projects"));
  const folders = readdirSync(transcripts, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => join(transcripts, name));

  const { sessions, unnamed } = aliasSessions(
    join(home, "factories", factory, "state.db"),
  );
  const lines = [];
  const left = unnamed.map(
    (conversation) => `${conversation}: no one session is recorded for it`,
  );
  for (const session of sessions) {
    const files = folders
      .map((folder) => join(folder, `${session}.jsonl`))
      .filter((file) => existsSync(file));
    const models = [...new Set(files.flatMap((file) => [...modelsIn(file)]))];
    if (models.length === 1)
      lines.push(`${session}, ${models[0]}, ${SOURCE}\n`);
    else if (files.length === 0) left.push(`${session}: no transcript`);
    else if (models.length === 0)
      left.push(`${session}: its messages name no model`);
    else left.push(`${session}: its messages name ${models.join(" and ")}`);
  }
  writeFileSync(out, lines.join(""));
  console.log(`${lines.length} sessions written to ${out}`);
  if (left.length > 0)
    console.log(`left out: ${left.length}\n  ${left.join("\n  ")}`);
}

try {
  main();
} catch (error) {
  console.error(`claude-code-models: ${error.message}`);
  process.exitCode = 1;
}
