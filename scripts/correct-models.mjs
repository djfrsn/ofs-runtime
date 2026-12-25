/**
 * Says which model version past turns ran on, from a file with one line for each agent session:
 * session id, model, where that is known from (docs/cli.md, "Correcting the model of past turns").
 * It shows what would change until `--add`, which adds one correction a turn to the log.
 *
 *   npm run build && node scripts/correct-models.mjs <file> [--add] [--factory <factory>] [--json]
 *
 * It reads and writes the home of `ofs` (`OFS_HOME`, else `~/.ofs`). `--factory` is a name, an id
 * or a path (default: the factory of the current directory). `scripts/claude-code-models.mjs`
 * writes such a file from Claude Code's transcripts. All of a file is added or nothing, and a turn
 * that already stands under the file's model is passed over, so running it again adds nothing.
 *
 * `--dist <dir>` names the build to run (default: `dist/` of this checkout).
 */
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const USAGE =
  "usage: node scripts/correct-models.mjs <file> [--add] [--factory <factory>] [--json]";

/** Ends with the exit code of a usage error. */
function stop(message) {
  process.stderr.write(`error: ${message}\n`);
  process.exit(2);
}

function read() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        add: { type: "boolean" },
        factory: { type: "string" },
        json: { type: "boolean" },
        dist: { type: "string" },
      },
    });
  } catch (error) {
    return stop(`${error.message}\n${USAGE}`);
  }
}

const {
  values: { dist: given, ...flags },
  positionals: [file, ...others],
} = read();
if (file === undefined || others.length > 0)
  stop(`one file is needed\n${USAGE}`);
const dist =
  given === undefined
    ? join(dirname(fileURLToPath(import.meta.url)), "..", "dist")
    : resolve(given);
if (!existsSync(join(dist, "cli", "actions", "correct-models.js")))
  stop(`there is no build in ${dist}: run npm run build first`);

/** A module of the build, by its path under `dist/`. */
const built = (path) => import(pathToFileURL(join(dist, path)).href);
const [{ correctModelsAction }, { processIO }, { withEnvFile }] =
  await Promise.all([
    built("cli/actions/correct-models.js"),
    built("cli/output.js"),
    built("exec/home.js"),
  ]);
// As `ofs` does before a command: the home's env file is under the environment.
Object.assign(process.env, withEnvFile(process.env));
await correctModelsAction(
  {
    io: processIO(),
    setExitCode: (code) => {
      process.exitCode = code;
    },
    options: {},
  },
  file,
  flags,
);
