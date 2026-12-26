// @module-tag protection
/**
 * Where the key file of an App identity may be (docs/config.md): outside every factory folder,
 * task workspace and checkout of this machine, and readable. Each is its own reason, and no
 * reason names anything of the file's contents or its path. The rule is about the file the path
 * really leads to, so a link into one of those folders is refused as well (decision 329).
 */
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { keyFileProblem } from "../../src/identity/key-file.js";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function scratch(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), `ofs-${prefix}-`));
  made.push(dir);
  return dir;
}

/** A machine with one registered factory and one checkout, and a key file beside them. */
function machine() {
  const home = scratch("home");
  const factory = scratch("factory");
  const checkout = scratch("checkout");
  const keys = scratch("keys");
  const key = join(keys, "app.pem");
  writeFileSync(key, "not a key, only a file\n");
  mkdirSync(join(home, "factories", "demo-1", "workspaces"), {
    recursive: true,
  });
  return {
    places: {
      home,
      factories: [{ id: "demo-1", name: "demo", path: factory }],
      checkouts: { "example/demo-app": checkout },
    },
    key,
  };
}

describe("the key file of an App identity", () => {
  it("is used when it is absolute, readable and outside every folder a task reaches", () => {
    const { places, key } = machine();
    expect(keyFileProblem(key, places)).toBeUndefined();
  });

  it("is refused when it is not an absolute path", () => {
    const { places } = machine();
    expect(keyFileProblem("app.pem", places)).toMatch(/not an absolute path/);
  });

  it("is refused inside a registered factory's folder", () => {
    const { places } = machine();
    const factory = places.factories[0]?.path ?? "";
    const key = join(factory, "secrets", "app.pem");
    mkdirSync(join(factory, "secrets"), { recursive: true });
    writeFileSync(key, "x\n");
    expect(keyFileProblem(key, places)).toMatch(
      /inside the folder of the registered factory demo/,
    );
  });

  it("is refused inside the task workspaces of a factory", () => {
    const { places } = machine();
    const inside = join(
      places.home,
      "factories",
      "demo-1",
      "workspaces",
      "t-1",
      "app.pem",
    );
    mkdirSync(join(places.home, "factories", "demo-1", "workspaces", "t-1"), {
      recursive: true,
    });
    writeFileSync(inside, "x\n");
    expect(keyFileProblem(inside, places)).toMatch(/task workspaces/);
  });

  it("is refused inside a checkout the machine maps", () => {
    const { places } = machine();
    const checkout = places.checkouts["example/demo-app"] ?? "";
    const key = join(checkout, "app.pem");
    writeFileSync(key, "x\n");
    expect(keyFileProblem(key, places)).toMatch(
      /inside the checkout of example\/demo-app/,
    );
    // No reason ever names the key file's own path: it would reach the event log.
    expect(keyFileProblem(key, places)).not.toContain(key);
  });

  it("is refused when it is gone or is a folder", () => {
    const { places } = machine();
    const missing = join(scratch("keys"), "gone.pem");
    expect(keyFileProblem(missing, places)).toMatch(/does not exist/);
    const folder = scratch("keys");
    expect(keyFileProblem(folder, places)).toMatch(/is not a file/);
  });

  /**
   * The rule is about the file, not the spelling: a path outside every folder a task reaches that
   * *leads* into one of them names a key an agent of that task can replace. The link is made on
   * the folder, not on the file, because Windows allows a directory junction without a privilege.
   */
  it("is refused when the path leads into one of those folders through a link", () => {
    const { places } = machine();
    const checkout = places.checkouts["example/demo-app"] ?? "";
    writeFileSync(join(checkout, "app.pem"), "x\n");
    const link = join(scratch("links"), "elsewhere");
    symlinkSync(checkout, link, "junction");
    const key = join(link, "app.pem");
    // Nothing of the path itself is inside the checkout.
    expect(key.startsWith(checkout)).toBe(false);
    expect(keyFileProblem(key, places)).toMatch(
      /inside the checkout of example\/demo-app/,
    );
  });

  it("is used when a link leads somewhere no task reaches", () => {
    const { places } = machine();
    const keys = scratch("keys");
    writeFileSync(join(keys, "app.pem"), "x\n");
    const link = join(scratch("links"), "elsewhere");
    symlinkSync(keys, link, "junction");
    expect(keyFileProblem(join(link, "app.pem"), places)).toBeUndefined();
  });
});
