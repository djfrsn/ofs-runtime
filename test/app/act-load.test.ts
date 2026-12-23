/**
 * A control room started read-only does not load its acting folder at all: the module that mounts
 * the acting routes is replaced by one that says when it was loaded, and only a server that may
 * act loads it.
 */
import { afterAll, describe, expect, it, vi } from "vitest";
import { ReadHome } from "../../src/runtime/read.js";
import { personEnv, useTemp } from "../runtime/helpers.js";
import { PAGE_ROOT } from "../ui/helpers.js";

const temp = useTemp();
const loads = vi.hoisted(() => ({ count: 0 }));

vi.mock("../../src/app/server/act/mount.js", () => {
  loads.count += 1;
  return { mountAct: () => {} };
});

afterAll(() => vi.restoreAllMocks());

describe("the acting folder", () => {
  it("is loaded by a server that may act, and not by one started read-only", async () => {
    const { startAppServer } = await import("../../src/app/server/server.js");
    const home = new ReadHome({
      env: personEnv({ OFS_HOME: temp("act-load") }),
    });
    const options = { home, port: 0, webRoot: PAGE_ROOT };
    const readOnly = await startAppServer({ ...options, readOnly: true });
    await readOnly.close();
    expect(loads.count).toBe(0);
    const acting = await startAppServer(options);
    await acting.close();
    expect(loads.count).toBe(1);
    home.close();
  });
});
