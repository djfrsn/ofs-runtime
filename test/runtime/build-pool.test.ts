/**
 * The builds a runtime keeps (`src/runtime/build-pool.ts`, D-ref-1): which a release closes, and
 * that a build being released is never handed to a run that starts meanwhile. And the writer of
 * a commit's files (`src/registry/blob-writer.ts`), fed git's output in pieces of any size.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BlobWriter, writeAll } from "../../src/registry/blob-writer.js";
import { BuildPool, type PooledBuild } from "../../src/runtime/build-pool.js";
import { useTemp } from "./helpers.js";

const temp = useTemp();

/** A stand-in build whose driver records that it was closed; `gate` holds its close open. */
function build(gate?: Promise<void>) {
  const state = { closed: false };
  const runtime: PooledBuild = {
    driver: {
      close: async () => {
        await gate;
        state.closed = true;
      },
    },
  };
  return { runtime, state };
}

describe("the build pool", () => {
  it("closes every driver of a release when one of them fails to close", async () => {
    const pool = new BuildPool<PooledBuild>();
    const failing: PooledBuild = {
      driver: {
        close: () => Promise.reject(new Error("the agent did not stop")),
      },
    };
    const after = build();
    void pool.newest("f\nworktree", Promise.resolve(failing));
    void pool.newest("f\ncommit-a", Promise.resolve(after.runtime));
    await expect(pool.release("f", false)).rejects.toThrow(
      "the agent did not stop",
    );
    expect(after.state.closed).toBe(true);
  });

  it("releases the idle builds of a factory and keeps one a run holds", async () => {
    const pool = new BuildPool<PooledBuild>();
    const held = build();
    const idle = build();
    const other = build();
    void pool.newest("f\nworktree", Promise.resolve(held.runtime));
    void pool.newest("f\ncommit-a", Promise.resolve(idle.runtime));
    void pool.newest("g\nworktree", Promise.resolve(other.runtime));
    pool.hold("f\nworktree");
    pool.use(held.runtime);

    await pool.release("f", true);
    expect(idle.state.closed).toBe(true);
    expect(pool.get("f\ncommit-a")).toBeUndefined();
    expect(held.state.closed).toBe(false);
    expect(pool.get("f\nworktree")).toBeDefined();
    expect(other.state.closed).toBe(false);

    // The run ends: its build is idle now, and the next release closes it.
    pool.drop("f\nworktree");
    await pool.unuse("f\nworktree", held.runtime);
    await pool.release("f", true);
    expect(held.state.closed).toBe(true);
  });

  it("takes every build out before the first close is awaited", async () => {
    const pool = new BuildPool<PooledBuild>();
    let open!: () => void;
    const first = build(
      new Promise<void>((resolve) => {
        open = resolve;
      }),
    );
    const second = build();
    void pool.newest("f\nworktree", Promise.resolve(first.runtime));
    void pool.newest("f\ncommit-a", Promise.resolve(second.runtime));

    const released = pool.release("f", false);
    // While the first driver is still closing, a run that starts finds no build to reuse.
    expect(pool.get("f\nworktree")).toBeUndefined();
    expect(pool.get("f\ncommit-a")).toBeUndefined();
    open();
    await released;
    expect(first.state.closed).toBe(true);
    expect(second.state.closed).toBe(true);
  });
});

/** `cat-file --batch` output for `blobs`, in order. */
function batch(blobs: readonly { id: string; data: Buffer }[]): Buffer {
  return Buffer.concat(
    blobs.flatMap((b) => [
      Buffer.from(`${b.id} blob ${b.data.length}\n`),
      b.data,
      Buffer.from("\n"),
    ]),
  );
}

describe("the writer of a commit's files", () => {
  it("writes the rest after a short write, and stops at a write that takes nothing", () => {
    const bytes = Buffer.from("several bytes");
    const written: number[] = [];
    writeAll(9, bytes, (_fd, data, offset) => {
      written.push(data[offset] ?? -1);
      return 1;
    });
    expect(Buffer.from(written).toString()).toBe("several bytes");
    expect(() => writeAll(9, bytes, () => 0)).toThrow(
      "could not be written whole",
    );
  });

  it("writes each file whole whatever the size of the pieces it is given", () => {
    const blobs = [
      { id: "a".repeat(40), data: Buffer.from("one\ntwo\n") },
      { id: "b".repeat(40), data: Buffer.alloc(0) },
      { id: "c".repeat(40), data: Buffer.from([0, 10, 255, 10, 13]) },
    ];
    const files = [
      { id: blobs[0]?.id ?? "", mode: "100644", path: "a.txt" },
      { id: blobs[1]?.id ?? "", mode: "100644", path: "sub/empty" },
      { id: blobs[2]?.id ?? "", mode: "100644", path: "sub/bin" },
    ];
    const output = batch(blobs);
    for (const size of [1, 2, 7, output.length]) {
      const dir = temp(`pieces-${size}`);
      const writer = new BlobWriter(dir, files);
      for (let at = 0; at < output.length; at += size)
        expect(writer.push(output.subarray(at, at + size))).toBe(true);
      writer.finish();
      expect(readFileSync(join(dir, "a.txt"), "utf8")).toBe("one\ntwo\n");
      expect(readFileSync(join(dir, "sub", "empty"))).toHaveLength(0);
      expect(readFileSync(join(dir, "sub", "bin"))).toEqual(
        Buffer.from([0, 10, 255, 10, 13]),
      );
    }
  });

  it("stops at a blob git did not return, and at output that ends early", () => {
    const files = [{ id: "a".repeat(40), mode: "100644", path: "a.txt" }];
    const missing = new BlobWriter(temp("missing"), files);
    expect(missing.push(Buffer.from(`${"a".repeat(40)} missing\n`))).toBe(
      false,
    );
    expect(() => missing.finish()).toThrow("did not return the blob of a.txt");

    const short = new BlobWriter(temp("short"), files);
    expect(short.push(Buffer.from(`${"a".repeat(40)} blob 10\nabc`))).toBe(
      true,
    );
    expect(() => short.finish()).toThrow("ended before every file was read");
  });
});
