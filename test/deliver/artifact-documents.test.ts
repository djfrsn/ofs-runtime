/**
 * The forms of `x-ofs.deliver.artifacts.documents` (docs/delivery.md): what the runtime reads each
 * as, where `ofs validate` points when a value is none of them, and which calls a delivery makes
 * for each. The calls go through a stub runner: no `gh`, no network, no model.
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { publishArtifacts } from "../../src/deliver/artifacts.js";
import {
  deliverSettings,
  type ArtifactsSpec,
} from "../../src/deliver/settings.js";
import { validateFactory } from "../../src/load/index.js";
import type { Json, JsonObject } from "../../src/model/types.js";
import { Fixture } from "../helpers/fixture.js";
import { F, STAGES } from "../load/rule-cases/support.js";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();
const made: Fixture[] = [];
afterEach(() => made.splice(0).forEach((f) => f.cleanup()));

/** What the runtime reads a value of `x-ofs.deliver.artifacts` as. */
const read = (artifacts: JsonObject): ArtifactsSpec | undefined =>
  deliverSettings({ artifacts }, "stage")?.artifacts;

describe("x-ofs.deliver.artifacts.documents", () => {
  it("is every document, those of a list, or none", () => {
    const off = { evidence: false, review: false, documents: false };
    expect(read({ documents: true })).toEqual({ ...off, documents: true });
    expect(read({ documents: ["a", "b"] })).toEqual({
      ...off,
      documents: ["a", "b"],
    });
    expect(read({ documents: false })).toBeUndefined();
    expect(read({ documents: [] })).toBeUndefined();
    expect(read({ review: true, documents: [] })).toEqual({
      ...off,
      review: true,
    });
  });

  it.each<{ value: Json; code: string; at: string }>([
    { value: 3, code: "schema/type", at: "" },
    { value: { a: true }, code: "schema/type", at: "" },
    { value: ["a", 3], code: "schema/type", at: "/1" },
    { value: ["a", "a"], code: "schema/unique-items", at: "" },
  ])("is refused as $value, at its path", async ({ value, code, at }) => {
    const f = Fixture.copy("full");
    made.push(f);
    // A delivery needs a factory that drives one repository.
    f.set(F, ["repositories", 2, "deferred"], true);
    f.set(F, [...STAGES, "wrapup", "x-ofs"], {
      deliver: { artifacts: { documents: value } },
    });
    const { diagnostics } = await validateFactory(f.root);
    expect(diagnostics).toMatchObject([
      {
        code,
        severity: "error",
        file: F,
        pointer: `/blueprint/stages/wrapup/x-ofs/deliver/artifacts/documents${at}`,
      },
    ]);
    // The runtime's own reading refuses the same values.
    expect(() => read({ documents: value })).toThrow(
      "a list of document names",
    );
  });
});

/**
 * The routes a delivery calls, and its outcome, for a task that holds `a` and `b`, with
 * `x-ofs.deliver.artifacts` as a factory writes it.
 */
async function deliverAB(artifacts: JsonObject) {
  const factoryDir = temp("factory");
  mkdirSync(join(factoryDir, "blobs"));
  const events = ["a", "b"].map((name) => {
    const text = `the text of ${name}`;
    const sha256 = createHash("sha256").update(text).digest("hex");
    writeFileSync(join(factoryDir, "blobs", sha256), text);
    const size = text.length;
    return {
      type: "document.attached",
      payload: { name, kind: "markdown", size, sha256, version: 1 },
    };
  });
  const routes: (string | undefined)[] = [];
  const outcome = await publishArtifacts({
    spec: read(artifacts),
    taskId: "t-k3m9qa",
    events,
    factoryDir,
    dir: factoryDir,
    at: { visit: 1, attempt: 1 },
    commit: "0123456789abcdef0123456789abcdef01234567",
    number: 7,
    gh: "/usr/bin/gh",
    identity: {},
    target: {
      dir: factoryDir,
      repository: "github:example/demo-app",
      branch: "ofs/t-k3m9qa",
      remote: "origin",
      base: "main",
    },
    run: async (_file, args) => {
      routes.push(args[3]);
      return {
        code: 0,
        stdout: "HTTP/2.0 201 Created\r\n\r\n{}\n",
        stderr: "",
      };
    },
  });
  return { routes, outcome };
}

describe("the documents a delivery publishes", () => {
  it.each<{ artifacts: JsonObject; published: string[] }>([
    { artifacts: { documents: ["a"] }, published: ["a"] },
    // A name the task has no document for changes nothing for the others.
    { artifacts: { documents: ["gone", "b"] }, published: ["b"] },
    { artifacts: { documents: ["gone"] }, published: [] },
    // Compared whole: neither a part of a name nor another case of it.
    { artifacts: { documents: ["A", "a.md", ""] }, published: [] },
    { artifacts: { documents: [] }, published: [] },
    { artifacts: { documents: false }, published: [] },
    { artifacts: {}, published: [] },
    { artifacts: { documents: true }, published: ["a", "b"] },
  ])(
    "with $artifacts, calls and records $published and nothing else",
    async ({ artifacts, published }) => {
      const names = published.map((name) => `ofs-document-t-k3m9qa-${name}`);
      const { routes, outcome } = await deliverAB(artifacts);
      expect(routes).toEqual(
        names.map((name) => `repos/example/demo-app/pulls/7/artifacts/${name}`),
      );
      expect(outcome.published.map((p) => p.name)).toEqual(names);
      expect(outcome.skipped).toEqual([]);
    },
  );
});
