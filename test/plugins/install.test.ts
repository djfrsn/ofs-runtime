// @module-tag protection
/** Installing, linking, listing, enabling, disabling and uninstalling a plugin (docs/plugins.md). */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { cli, parseJson, useTemp } from "../runtime/helpers.js";
import {
  manifestOf,
  registerFactory,
  tarball,
  writeFiles,
  writePlugin,
  type Fields,
} from "./helpers.js";

const temp = useTemp();

/** Leaves a file when it is run, which none of these commands may do. */
const leavesMark = (mark: string) =>
  `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(mark)}, "");\n`;

const listSchema = z.array(
  z.looseObject({
    id: z.string(),
    version: z.string(),
    kind: z.string(),
    digest: z.string().optional(),
    enabledFor: z.array(z.object({ id: z.string(), name: z.string() })),
  }),
);

async function listOf(home: string) {
  const { code, out } = await cli(["plugin", "list", "--json"], { home });
  expect(code).toBe(0);
  return parseJson(listSchema, out);
}

/** Every file under a folder with its text. */
function contents(dir: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .toSorted()
      .map((path) => [path, readFileSync(path, "utf8")]),
  );
}

describe("ofs plugin install", () => {
  it("copies a folder, lists its version and digest, and runs nothing of it", async () => {
    const home = temp("home");
    const mark = join(temp("mark"), "ran");
    const script = `node -e "require('node:fs').writeFileSync(${JSON.stringify(mark).replaceAll('"', "'")}, '')"`;
    const folder = writePlugin(temp("p"), "example.one", leavesMark(mark));
    writeFiles(folder, {
      "package.json": JSON.stringify({
        name: "one",
        version: "1.2.3",
        scripts: {
          preinstall: script,
          install: script,
          postinstall: script,
          prepare: script,
        },
      }),
      "node_modules/dep/index.js": "",
      ".git/HEAD": "",
    });
    const installed = await cli(["plugin", "install", folder], { home });
    expect(installed.err).toBe("");
    expect(installed.code).toBe(0);
    expect(installed.out).toContain("installed example.one 1.2.3");

    const [plugin, ...others] = await listOf(home);
    expect(others).toEqual([]);
    expect(plugin).toMatchObject({
      id: "example.one",
      version: "1.2.3",
      kind: "installed",
      digest: expect.stringMatching(/^sha256-[0-9a-f]{64}$/),
      enabledFor: [],
    });
    const text = await cli(["plugin", "list"], { home });
    expect(text.out).toContain("example.one 1.2.3  installed\n");
    expect(text.out).toContain(`digest: ${plugin?.digest}`);

    const copy = join(home, "plugins", "installed", "example.one", "package");
    expect(readdirSync(copy).toSorted()).toEqual([
      "index.mjs",
      "ofs-plugin.json",
      "package.json",
    ]);
    expect(existsSync(mark)).toBe(false);
    expect(readdirSync(join(home, "plugins", "staging"))).toEqual([]);
  });

  it("gives a tarball the digest of the same files in a folder", async () => {
    const manifest = manifestOf("example.tar", {
      entrypoint: "dist/index.mjs",
    });
    const long = `${"a".repeat(120)}.txt`;
    const file = join(temp("tar"), "plugin.tgz");
    const record = ` path=package/${long}\n`;
    writeFileSync(
      file,
      tarball([
        { name: "pax_global_header", text: "13 comment=a\n", type: "g" },
        { name: "package/", type: "5" },
        { name: "package/ofs-plugin.json", text: manifest },
        { name: "package/dist/index.mjs", text: "1;\n" },
        // Its own length is counted in it: three digits.
        { name: "x", text: `${record.length + 3}${record}`, type: "x" },
        { name: "package/cut", text: "long" },
      ]),
    );
    const fromTar = temp("home");
    const { code, err } = await cli(["plugin", "install", file], {
      home: fromTar,
    });
    expect(err).toBe("");
    expect(code).toBe(0);

    const fromFolder = temp("home");
    const folder = writeFiles(temp("p"), {
      "ofs-plugin.json": manifest,
      "dist/index.mjs": "1;\n",
      [long]: "long",
    });
    await cli(["plugin", "install", folder], { home: fromFolder });
    expect((await listOf(fromTar))[0]?.digest).toBe(
      (await listOf(fromFolder))[0]?.digest,
    );
  });

  it("refuses a tarball with a link, a path that leaves it, or damage", async () => {
    const home = temp("home");
    const outside = temp("tar");
    const manifest = {
      name: "package/ofs-plugin.json",
      text: manifestOf("example.tar"),
    };
    const good = tarball([manifest, { name: "package/index.mjs" }]);
    const cases: [Buffer, string][] = [
      [tarball([manifest, { name: "package/l", type: "2" }]), "a link"],
      [tarball([manifest, { name: "package/../../out" }]), "one top folder"],
      [tarball([manifest, { name: "package/a\\b" }]), "one top folder"],
      [tarball([{ name: "ofs-plugin.json" }]), "one top folder"],
      [Buffer.from("no tarball"), "cannot read"],
      [good.subarray(0, 60), "cannot read"],
    ];
    for (const [bytes, why] of cases) {
      const file = join(outside, "bad.tgz");
      writeFileSync(file, bytes);
      const { code, err } = await cli(["plugin", "install", file], { home });
      expect(code, why).toBe(2);
      expect(err).toContain(why);
    }
    expect(await listOf(home)).toEqual([]);
    expect(readdirSync(join(home, "plugins", "staging"))).toEqual([]);
  });

  it("refuses a path that is not there, and says nothing is fetched", async () => {
    const { code, err } = await cli(
      ["plugin", "install", "@scope/name@1.0.0"],
      {
        home: temp("home"),
        cwd: temp("cwd"),
      },
    );
    expect(code).toBe(2);
    expect(err).toContain("nothing is fetched from a registry");
  });

  it("removes what a stopped command left in the staging folder", async () => {
    const home = temp("home");
    const staging = join(home, "plugins", "staging");
    mkdirSync(join(staging, "old"), { recursive: true });
    mkdirSync(join(staging, "new"));
    const before = new Date(Date.now() - 2 * 60 * 60 * 1000);
    utimesSync(join(staging, "old"), before, before);
    const folder = writePlugin(temp("p"), "example.one", "");
    await cli(["plugin", "install", folder], { home });
    expect(readdirSync(staging)).toEqual(["new"]);
  });
});

const DELIVERY = ["tasks:delivery"];

describe("what install and link refuse", () => {
  const cases: [string, Fields, string][] = [
    ["a missing field", { version: undefined }, "version: "],
    ["an invalid version", { version: "new" }, "version: is not a version"],
    ["an id that is no id", { id: "../x" }, "id: is not a reverse-domain id"],
    ["an id of one part", { id: "hello" }, "id: is not a reverse-domain id"],
    ["a field there is not", { hooks: [] }, '"hooks"'],
    // Quoted with nothing a terminal acts on.
    ["a field with an escape", { "\u001b[2J": 1 }, '"�[2J"'],
    ["a name with an escape", { name: "a\u001b[2J" }, "name: must have words"],
    [
      "an unknown permission",
      { permissions: ["tasks:write"] },
      'permissions.0: "tasks:write" is not a permission; there are: tasks:delivery',
    ],
    [
      "an event type that is not published",
      {
        permissions: DELIVERY,
        events: [{ type: "stage.started", version: 1 }],
      },
      'events.0.type: "stage.started" is not a published event type; there are: task.created',
    ],
    [
      "a version of a type that is not published",
      { permissions: DELIVERY, events: [{ type: "task.ended", version: 2 }] },
      "events.0.version: task.ended is published in version 1, not 2",
    ],
    [
      "an experimental type it does not ask for as such",
      { permissions: DELIVERY, events: [{ type: "gate.opened", version: 0 }] },
      'events.0: gate.opened is experimental: it may change or go in any release of ofs, with no new version; to subscribe to it all the same, add "experimental": true',
    ],
    [
      "a stable type marked experimental",
      {
        permissions: DELIVERY,
        events: [{ type: "task.ended", version: 1, experimental: true }],
      },
      "events.0.experimental: task.ended is stable",
    ],
    [
      "a type named twice",
      {
        permissions: DELIVERY,
        events: [
          { type: "task.ended", version: 1 },
          { type: "task.ended", version: 1 },
        ],
      },
      "events.1.type: names task.ended twice",
    ],
    [
      "events without the permission for them",
      { events: [{ type: "task.ended", version: 1 }] },
      "events: need the permission tasks:delivery",
    ],
    [
      "an entry point outside the package",
      { entrypoint: "../index.mjs" },
      'entrypoint: "../index.mjs" is outside the package',
    ],
    [
      "an entry point that was not built",
      { entrypoint: "./dist/index.mjs" },
      "is not a file of the package; build the plugin first",
    ],
    [
      "an apiVersion this runtime does not speak",
      { apiVersion: 1, later: true },
      "apiVersion: the plugin is written for version 1 of the plugin interface and this runtime speaks version 0; use a build",
    ],
  ];

  it.each(cases)("%s", async (_, fields, message) => {
    const home = temp("home");
    const folder = writePlugin(temp("p"), "example.bad", "", fields);
    for (const command of ["install", "link"]) {
      const { code, err } = await cli(["plugin", command, folder], { home });
      expect(code).toBe(2);
      expect(err).toContain(message);
    }
    expect(await listOf(home)).toEqual([]);
  });

  it("a folder without a manifest, and an entry point that is a link out of the package", async () => {
    const home = temp("home");
    const empty = temp("p");
    const linked = writePlugin(temp("p"), "example.bad", "", {
      entrypoint: "./out/index.mjs",
    });
    const elsewhere = writeFiles(temp("p"), { "index.mjs": "" });
    // A junction needs no privilege on Windows.
    symlinkSync(elsewhere, join(linked, "out"), "junction");
    for (const command of ["install", "link"]) {
      const none = await cli(["plugin", command, empty], { home });
      expect(none.code).toBe(2);
      expect(none.err).toContain("cannot read the manifest");
      const out = await cli(["plugin", command, linked], { home });
      expect(out.code).toBe(2);
      expect(out.err).toContain("is outside the package");
    }
  });

  it("an id that is installed already, copied or linked", async () => {
    const home = temp("home");
    const folder = writePlugin(temp("p"), "example.one", "");
    const other = writePlugin(temp("p"), "example.two", "");
    expect((await cli(["plugin", "install", folder], { home })).code).toBe(0);
    expect((await cli(["plugin", "link", other], { home })).code).toBe(0);
    for (const command of ["install", "link"])
      for (const [path, id] of [
        [folder, "example.one"],
        [other, "example.two"],
      ] as const) {
        const { code, err } = await cli(["plugin", command, path], { home });
        expect(code).toBe(2);
        expect(err).toContain(
          `id: a plugin with the id ${id} is installed already; remove it first with: ofs plugin uninstall ${id}`,
        );
      }
  });
});

describe("ofs plugin link", () => {
  it("shows the folder as a development build and its version as it is now", async () => {
    const home = temp("home");
    const folder = writePlugin(temp("p"), "example.dev", "");
    const linked = await cli(["plugin", "link", folder], { home });
    expect(linked.code).toBe(0);
    writePlugin(folder, "example.dev", "", { version: "1.3.0" });
    const { out } = await cli(["plugin", "list"], { home });
    expect(out).toContain("example.dev 1.3.0  link, a development build");
    expect(out).toContain(`folder: ${folder}`);
    expect(out).not.toContain("digest");

    writePlugin(folder, "example.other", "");
    const changed = await cli(["plugin", "list"], { home });
    expect(changed.out).toContain("now holds the plugin example.other");
  });
});

describe("ofs plugin enable, disable and uninstall", () => {
  it("bind and unbind one factory on this machine, and write nothing in its folder", async () => {
    const home = temp("home");
    const factory = await registerFactory(home, temp("f"), "one-factory");
    await registerFactory(home, temp("f"), "two-factory");
    const before = contents(factory);
    const folder = writePlugin(temp("p"), "example.one", "", {
      permissions: ["jobs:sync"],
    });
    await cli(["plugin", "install", folder], { home });

    const enable = ["plugin", "enable", "example.one", "--factory"];
    const enabled = await cli([...enable, "one-factory"], { home });
    expect(enabled.err).toBe("");
    expect(enabled.out).toContain("granted: jobs:sync");
    // Again: the same state.
    expect((await cli([...enable, factory], { home })).code).toBe(0);
    const [plugin] = await listOf(home);
    expect(plugin?.enabledFor.map((f) => f.name)).toEqual(["one-factory"]);
    // Another home on the same machine, and the factory's own files, know nothing of it.
    expect(await listOf(temp("home"))).toEqual([]);
    expect(contents(factory)).toEqual(before);

    const disable = ["plugin", "disable", "example.one", "--factory"];
    const other = await cli([...disable, "two-factory"], { home });
    expect(other.code).toBe(2);
    expect(other.err).toContain("is not enabled for two-factory");
    // Also after the factory is gone from this machine.
    await cli(["unregister", "one-factory"], { home });
    expect((await cli([...disable, "one-factory"], { home })).code).toBe(0);
    expect((await listOf(home))[0]?.enabledFor).toEqual([]);
    expect(contents(factory)).toEqual(before);
  });

  it("refuse an unknown plugin, an unknown factory and changed files", async () => {
    const home = temp("home");
    await registerFactory(home, temp("f"), "one-factory");
    const folder = writePlugin(temp("p"), "example.one", "");
    await cli(["plugin", "install", folder], { home });
    const enable = (id: string, factory: string) =>
      cli(["plugin", "enable", id, "--factory", factory], { home });
    const unknown = await enable("example.none", "one-factory");
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain("installed: example.one");
    const escaping = await enable("../../x", "one-factory");
    expect(escaping.err).toContain('"../../x" is not a plugin id');
    const nowhere = await enable("example.one", "none");
    expect(nowhere.code).toBe(2);
    expect(nowhere.err).toContain("no registered factory matches");

    const copy = join(home, "plugins", "installed", "example.one", "package");
    writeFileSync(join(copy, "added.js"), "");
    const changed = await enable("example.one", "one-factory");
    expect(changed.code).toBe(2);
    expect(changed.err).toContain("have changed since they were installed");
  });

  it("uninstall disables everywhere, removes the copy and keeps everything else", async () => {
    const home = temp("home");
    await registerFactory(home, temp("f"), "one-factory");
    const folder = writePlugin(temp("p"), "example.one", "");
    const before = contents(home);
    const enable = ["enable", "example.one", "--factory", "one-factory"];
    await cli(["plugin", "install", folder], { home });
    await cli(["plugin", ...enable], { home });
    const uninstall = ["plugin", "uninstall", "example.one"];
    const { code, out } = await cli(uninstall, { home });
    expect(code).toBe(0);
    expect(out).toContain("the records it stored are kept");
    expect(contents(home)).toEqual(before);
    const again = await cli(uninstall, { home });
    expect(again.code).toBe(2);
    expect(again.err).toContain("no plugin with the id example.one");
    // Installed again, it is enabled nowhere.
    await cli(["plugin", "install", folder], { home });
    expect((await listOf(home))[0]?.enabledFor).toEqual([]);
  });
});

describe("a coding agent's session", () => {
  it("may list and check plugins, and nothing else", async () => {
    const home = temp("home");
    await registerFactory(home, temp("f"), "one-factory");
    const folder = writePlugin(temp("p"), "example.one", "");
    const other = writePlugin(temp("p"), "example.two", "");
    const id = "example.one";
    await cli(["plugin", "install", folder], { home });
    const before = contents(home);
    const refused = [
      ["install", other],
      ["link", other],
      ["enable", id, "--factory", "one-factory"],
      ["disable", id, "--factory", "one-factory"],
      ["uninstall", id],
    ];
    for (const marker of ["OFS_AGENT_SESSION", "CLAUDECODE"])
      for (const args of refused) {
        const env = { [marker]: "1" };
        const { code, err } = await cli(["plugin", ...args], { home, env });
        expect(code, args[0]).toBe(2);
        expect(err).toContain(`refusing to ${args[0]} a plugin: `);
        expect(err).toContain(`(${marker} is set)`);
      }
    const noTerminal = await cli(["plugin", "install", other], {
      home,
      interactive: false,
    });
    expect(noTerminal.code).toBe(2);
    expect(noTerminal.err).toContain("not an interactive terminal");
    expect(contents(home)).toEqual(before);

    const session = { home, env: { CLAUDECODE: "1" }, interactive: false };
    const list = await cli(["plugin", "list"], session);
    expect(list.code).toBe(0);
    expect(list.out).toContain("example.one 1.2.3");
    const doctor = await cli(["plugin", "doctor"], session);
    expect(doctor.code).toBe(0);
    expect(doctor.out).toContain("not enabled, so not started");
  });
});
