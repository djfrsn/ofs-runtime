// @module-tag protection
/**
 * A control room started read-only does not load its acting folder at all. The built command runs
 * in a process of its own that writes down every module it loads: with `--read-only` none of them
 * is of `app/server/act/`, and without it they are there (so the list would show them).
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ANSWER_PATH } from "../../src/app/act.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import { personEnv, useTemp } from "../runtime/helpers.js";
import { http } from "../ui/helpers.js";

const temp = useTemp();
const built = useBuiltCli("modules");
/** As an address: `--import` takes no bare path of a Windows drive. */
const PRELOAD = new URL("../helpers/loaded-modules.mjs", import.meta.url).href;

/** Runs `ofs ui` until it has answered one act, and returns the modules it loaded. */
async function loadedBy(flags: string[]): Promise<{
  loaded: string[];
  status: number;
}> {
  const dir = temp("act-load");
  const list = join(dir, "loaded.txt");
  const child = spawn(
    process.execPath,
    [
      "--import",
      PRELOAD,
      built.entry(),
      "ui",
      "--no-open",
      "--port",
      "0",
      ...flags,
    ],
    {
      env: personEnv({
        OFS_HOME: join(dir, "home"),
        OFS_NO_OPEN: "1",
        OFS_ACTOR: "sam",
        OFS_TEST_LOADED: list,
      }),
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  try {
    const port = await new Promise<number>((found, failed) => {
      let out = "";
      child.stdout.on("data", (text: Buffer) => {
        out += text.toString("utf8");
        const at = /http:\/\/127\.0\.0\.1:(\d+)\//.exec(out);
        if (at) found(Number(at[1]));
      });
      child.once("exit", () => failed(new Error(`ended early: ${out}`)));
    });
    const { status } = await http(port, ANSWER_PATH, { method: "POST" });
    return { loaded: readFileSync(list, "utf8").split("\n"), status };
  } finally {
    child.kill("SIGTERM");
    await new Promise((ended) => child.once("exit", ended));
  }
}

const ofActing = (loaded: string[]) =>
  loaded.filter((url) => url.includes("/app/server/act/")).length;

describe("the acting folder", () => {
  it("is loaded by a server that may act, and not by one started read-only", async () => {
    const acting = await loadedBy([]);
    expect(acting.loaded.some((url) => url.endsWith("/server.js"))).toBe(true);
    expect(ofActing(acting.loaded)).toBeGreaterThan(0);
    expect(acting.loaded.some((url) => url.endsWith("/human.js"))).toBe(true);

    const readOnly = await loadedBy(["--read-only"]);
    expect(readOnly.status).toBe(403);
    expect(readOnly.loaded.some((url) => url.endsWith("/server.js"))).toBe(
      true,
    );
    expect(ofActing(readOnly.loaded)).toBe(0);
    expect(readOnly.loaded.some((url) => url.endsWith("/human.js"))).toBe(
      false,
    );
  });
});
