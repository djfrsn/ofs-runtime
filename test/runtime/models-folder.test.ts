/**
 * The temporary folder `ofs models` opens its session in (`src/harness/models.ts`), when it cannot
 * be removed as the agent ends: for a moment, or at all.
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
} from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { z } from "zod";
import { defaultConfig, writeConfig } from "../../src/registry/config.js";
import { MOCK_AGENT } from "../harness/helpers.js";
import { cli, parseJson, present, useTemp } from "./helpers.js";

const temp = useTemp();

/** `ofs models mock --json` with a mock agent of this environment: how it ended, and its folder. */
async function models(env: Record<string, string>) {
  const stateDir = temp("state");
  const home = temp("home");
  const config = defaultConfig();
  config.adapters = {
    mock: {
      command: process.execPath,
      args: [MOCK_AGENT],
      env: { ...env, MOCK_STATE_DIR: stateDir },
    },
  };
  writeConfig(config, { OFS_HOME: home });
  const run = await cli(["models", "mock", "--json"], {
    home,
    cwd: temp("elsewhere"),
  });
  const [file] = readdirSync(stateDir);
  const session = parseJson(
    z.looseObject({ cwd: z.string() }),
    readFileSync(join(stateDir, present(file, "the session file")), "utf8"),
  );
  const answer = z
    .looseObject({ models: z.array(z.looseObject({ id: z.string() })) })
    .safeParse(run.code === 0 ? JSON.parse(run.out) : undefined);
  return { run, folder: session.cwd, models: answer.data?.models ?? [] };
}

// On Windows a folder that is a live process's working directory cannot be removed, which is how
// `ofs doctor` once failed there with EPERM; elsewhere it can, and this holds that nothing is left.
it("answers with the models and leaves no folder when a process the agent started outlives it in that folder", async () => {
  // It ends by itself, well inside the time the removal asks again for.
  const {
    run,
    folder,
    models: found,
  } = await models({
    MOCK_CHILD: "apart:700",
  });
  expect(run.err).toBe("");
  expect(run.code).toBe(0);
  expect(found.length).toBeGreaterThan(0);
  expect(folder).toContain("ofs-models-");
  expect(existsSync(folder)).toBe(false);
});

// Windows has no such mode, and root may remove what the mode forbids.
const canForbid = process.platform !== "win32" && process.getuid?.() !== 0;

it.runIf(canForbid)(
  "answers with the models all the same when the folder cannot be removed at all",
  async () => {
    const above = join(temp("tmp"), "above");
    mkdirSync(above);
    vi.stubEnv("TMPDIR", above);
    try {
      const {
        run,
        folder,
        models: found,
      } = await models({
        MOCK_FOLDER: "kept",
      });
      expect(run.err).toBe("");
      expect(run.code).toBe(0);
      expect(found.length).toBeGreaterThan(0);
      // Left where it is, for the system's own clearing of its temporary directory.
      expect(existsSync(folder)).toBe(true);
    } finally {
      chmodSync(above, 0o755);
      vi.unstubAllEnvs();
    }
  },
);
