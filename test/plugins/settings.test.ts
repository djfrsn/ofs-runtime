/** The settings of a plugin (docs/plugins.md, "Settings"): declared, set, refused, read back and handed over. */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { readRecords } from "../../src/plugins/extension-store.js";
import { cli, parseJson, useTemp } from "../runtime/helpers.js";
import type { Home } from "./deliver-helpers.js";
import { registerFactory, writePlugin, type Fields } from "./helpers.js";
import { Clock, homeWithJob, ID, runner } from "./jobs-helpers.js";

const temp = useTemp();

const SETTINGS: Fields = {
  settings: [
    { name: "site", label: "Address", type: "text", required: true },
    { name: "pages", label: "Pages", type: "integer", default: 5 },
    { name: "closed", label: "Closed ones too", type: "boolean" },
    {
      name: "order",
      label: "Order",
      type: "choice",
      options: ["newest", "oldest"],
      default: "newest",
    },
  ],
};

/** Says in its one record which settings it was handed. */
const SAYS = `return { records: [view(JSON.stringify(told.settings))], checkpoint: null };`;

/** What the plugin was handed, as its record says it. */
function handed(at: Home) {
  const [stored] = readRecords(at.factory.id, {}, at.env);
  if (stored?.record.record !== "view") return undefined;
  const [part] = z
    .array(z.looseObject({ text: z.string() }))
    .parse(stored.record.view.body);
  return parseJson(z.record(z.string(), z.json()), part?.text ?? "");
}

const set = (...args: string[]) => [
  "plugin",
  "set",
  ID,
  ...args,
  "--factory",
  "deliveries",
];

const settingsSchema = z.looseObject({
  settings: z.array(
    z.looseObject({
      name: z.string(),
      from: z.string(),
      value: z.json().optional(),
      problem: z.string().optional(),
    }),
  ),
  missing: z.array(z.looseObject({ name: z.string() })),
});

/** The value of each setting that has one, and where it is from, as `ofs plugin settings` says it. */
async function shown(at: Home) {
  const { settings, missing } = parseJson(
    settingsSchema,
    await at.ofs([
      "plugin",
      "settings",
      ID,
      "--factory",
      "deliveries",
      "--json",
    ]),
  );
  return {
    stands: Object.fromEntries(
      settings.map(({ name, from, value }) => [name, [from, value]]),
    ),
    problems: settings.flatMap(({ problem }) => problem ?? []),
    missing: missing.map(({ name }) => name),
  };
}

describe("a required setting without a value", () => {
  it("keeps the plugin from being started, and is named with its command; once set, the running runner starts it", async () => {
    const { at, words } = await homeWithJob(temp, {
      run: SAYS,
      fields: SETTINGS,
    });
    const clock = new Clock();
    const runs = runner(at, clock);
    await runs.pass();
    // Long enough for a failure to have been tried again and paused, if it were one.
    for (let n = 0; n < 6; n += 1) {
      clock.now += 60_000;
      await runs.pass();
    }
    expect(words()).toEqual([]);
    expect(runs.log).toEqual([]);

    const command = `ofs plugin set ${ID} site <value> --factory ${at.factory.id}`;
    const why = `not started: the setting site (Address) has no value; set it with: ${command}`;
    const doctor = await cli(["plugin", "doctor"], at);
    expect(doctor.code).toBe(1);
    expect(doctor.out).toContain(`FAILED: ${why}\n`);
    expect(await at.ofs(["plugin", "list"])).toContain(
      `  for deliveries, ${why}\n`,
    );
    expect(words()).toEqual([]);
    for (const args of [["list"], ["doctor"]]) {
      const { out } = await cli(["plugin", ...args, "--json"], at);
      expect(out).toContain(`"command": "${command}"`);
    }
    // A runner that ends when nothing is left does not wait for a person.
    await at.ofs(["start", "--drain"]);
    expect(words()).toEqual([]);

    const said = await at.ofs(set("site", "https://tracker.example"));
    expect(said).toContain('to "https://tracker.example"');
    expect(said).not.toContain("still missing");
    // The same runner, at its next look.
    clock.now += 10_000;
    await runs.pass();
    expect(handed(at)).toEqual({
      site: "https://tracker.example",
      pages: 5,
      order: "newest",
    });
    expect((await cli(["plugin", "doctor"], at)).code).toBe(0);

    // Changed: the next start has the new values, also without a restart.
    await at.ofs(set("site", "https://other.example"));
    await at.ofs(set("pages", "-3"));
    await at.ofs(set("closed", "yes"));
    await at.ofs(set("order", "oldest"));
    clock.now += 60 * 60 * 1000;
    await runs.pass();
    expect(handed(at)).toEqual({
      site: "https://other.example",
      pages: -3,
      closed: true,
      order: "oldest",
    });

    // Taken back: the default again, and for a required one without a default no start.
    await at.ofs(["plugin", "unset", ID, "pages", "--factory", at.factory.id]);
    expect((await shown(at)).stands["pages"]).toEqual(["default", 5]);
    const unset = ["plugin", "unset", ID, "site", "--factory", at.factory.id];
    expect(await at.ofs(unset)).toContain("unset site of");
    expect(await at.ofs(unset)).toContain("nothing to unset");
    expect((await shown(at)).missing).toEqual(["site"]);
  });

  it("is said when the plugin is enabled, and the value is for that one factory", async () => {
    const home = temp("home");
    const one = await registerFactory(home, temp("f"), "one-factory");
    await registerFactory(home, temp("f"), "two-factory");
    const folder = writePlugin(temp("p"), "example.set", "", SETTINGS);
    const ofs = (...args: string[]) => cli(["plugin", ...args], { home });
    await ofs("install", folder);
    // Also before it is enabled.
    const before = readdirSync(one);
    await ofs("set", "example.set", "site", "a site", "--factory", one);
    expect(readdirSync(one)).toEqual(before);
    const first = await ofs("enable", "example.set", "--factory", one);
    expect(first.out).not.toContain("not started");
    const second = await ofs(
      "enable",
      "example.set",
      "--factory",
      "two-factory",
    );
    expect(second.out).toContain(
      "not started: the setting site (Address) has no value; set it with: ofs plugin set example.set site <value> --factory two-factory-",
    );
    // Uninstalling keeps it for the next version; --purge does not.
    const settings = join(home, "plugins", "settings", "example.set");
    await ofs("uninstall", "example.set");
    expect(existsSync(settings)).toBe(true);
    const purged = await ofs("uninstall", "example.set", "--purge");
    expect(purged.code).toBe(0);
    expect(existsSync(settings)).toBe(false);
    expect((await ofs("uninstall", "example.set", "--purge")).code).toBe(2);
  });
});

describe("setting a value while the plugin is paused", () => {
  it("says that it is paused for that factory, and which command starts it again", async () => {
    const { at, enable, words } = await homeWithJob(temp, {
      run: "return { records: 1 };",
      fields: {
        ...SETTINGS,
        credentials: [{ name: "token", label: "Token", for: "signing in" }],
      },
    });
    at.env["TRACKER_TOKEN"] = "a long value";
    const token = set("token", "--from-env", "TRACKER_TOKEN");
    const paused = `  ${ID} is paused for deliveries, so the runner does not start it; start it again with: ofs plugin enable ${ID} --factory ${at.factory.id}\n`;
    expect(await at.ofs(token)).not.toContain("paused");
    expect(await at.ofs(set("site", "a site"))).not.toContain("paused");

    const clock = new Clock();
    const runs = runner(at, clock, { failures: 1 });
    await runs.pass();
    expect(await at.ofs(set("site", "b site"))).toContain(paused);
    expect(await at.ofs(token)).toContain(paused);

    // Paused it is not started; the command of the line starts it again, and the line is gone.
    const starts = () => words().filter((word) => word === "starts").length;
    const before = starts();
    clock.now += 60 * 60 * 1000;
    await runs.pass();
    expect(starts()).toBe(before);
    await enable();
    expect(await at.ofs(set("site", "c site"))).not.toContain("paused");
    clock.now += 10_000;
    await runs.pass();
    expect(starts()).toBe(before + 1);
  });
});

describe("a value that does not fit", () => {
  it("is refused with the reason, and the one before stays", async () => {
    const { at } = await homeWithJob(temp, { run: SAYS, fields: SETTINGS });
    await at.ofs(set("site", "a site"));
    await at.ofs(set("pages", "7"));
    await at.ofs(set("closed", "no"));
    await at.ofs(set("order", "oldest"));
    const before = await shown(at);
    expect(before.stands).toEqual({
      site: ["set", "a site"],
      pages: ["set", 7],
      closed: ["set", false],
      order: ["set", "oldest"],
    });
    for (const [args, why] of [
      [["pages", "7.5"], 'pages: "7.5" is not a whole number'],
      [["pages", "many"], 'pages: "many" is not a whole number'],
      [["pages", "99999999999999999999"], "is not a whole number"],
      [["closed", "maybe"], 'closed: "maybe" is not yes or no'],
      [["order", "best"], 'order: "best" is not one of: newest, oldest'],
      [["site", " "], "has no words"],
      [["site", "x".repeat(4001)], "is longer than 4000 characters"],
      [["site"], "site needs a value"],
      [["site", "--from-env", "SITE"], "site is a setting and no credential"],
      [
        ["sites", "a"],
        `declares no setting and no credential with the name "sites"; it declares: site, pages, closed, order`,
      ],
      [["../site", "a"], "declares no setting"],
    ] as const) {
      const { code, err, out } = await cli(set(...args), at);
      expect([code, out], args.join(" ")).toEqual([2, ""]);
      expect(err, args.join(" ")).toContain(why);
    }
    expect(await shown(at)).toEqual(before);
  });

  it("any more, after the plugin changed, or that cannot be read, keeps the plugin from being started", async () => {
    const { at, words } = await homeWithJob(temp, {
      run: SAYS,
      fields: SETTINGS,
    });
    await at.ofs(set("site", "a site"));
    await at.ofs(set("order", "oldest"));
    const { path } = parseJson(
      z.array(z.looseObject({ path: z.string() })).min(1),
      await at.ofs(["plugin", "list", "--json"]),
    )[0]!;
    const manifest = join(path, "ofs-plugin.json");
    const text = readFileSync(manifest, "utf8");
    writeFileSync(manifest, text.replace('"oldest"', '"longest"'));
    const folder = join(at.home, "plugins", "settings", ID, at.factory.id);
    writeFileSync(join(folder, "set-site.json"), "{");
    await runner(at, new Clock()).pass();
    expect(words()).toEqual([]);
    expect((await shown(at)).problems).toEqual([
      "was set, and what is kept of that cannot be read",
      "has a value that no longer fits: it is not one of: newest, longest",
    ]);
    // Setting them again is the repair.
    await at.ofs(set("site", "a site"));
    await at.ofs(set("order", "longest"));
    await runner(at, new Clock()).pass();
    expect(handed(at)).toMatchObject({ site: "a site", order: "longest" });
  });
});

describe("a manifest", () => {
  it.each([
    [
      [{ name: "Site", label: "a", type: "text" }],
      "settings.0.name: is not a name",
    ],
    [[{ name: "a", label: "a", type: "date" }], "settings.0.type: "],
    [
      [{ name: "a", label: "a", type: "integer", default: 1.5 }],
      "settings.0.default: ",
    ],
    [
      [
        {
          name: "a",
          label: "a",
          type: "choice",
          options: ["b"],
          default: "c",
        },
      ],
      "settings.0.default: is not one of: b",
    ],
    [
      [
        { name: "a", label: "a", type: "text" },
        { name: "a", label: "b", type: "text" },
      ],
      'the name "a" is used twice',
    ],
  ])("with settings that are not valid is refused: %j", async (all, why) => {
    const folder = writePlugin(temp("p"), "example.bad", "", { settings: all });
    const { code, err } = await cli(["plugin", "install", folder], {
      home: temp("home"),
    });
    expect(code).toBe(2);
    expect(err).toContain(why);
  });
});

describe("a coding agent's session", () => {
  it("may read what is set, and set nothing", async () => {
    const { at } = await homeWithJob(temp, { run: SAYS, fields: SETTINGS });
    await at.ofs(set("site", "a site"));
    const before = await shown(at);
    const session = {
      home: at.home,
      env: { CLAUDECODE: "1" },
      interactive: false,
    };
    for (const [args, action] of [
      [set("site", "b"), "refusing to set what a plugin needs: "],
      [
        ["plugin", "unset", ID, "site", "--factory", "deliveries"],
        "refusing to unset what a plugin needs: ",
      ],
    ] as const) {
      const { code, err } = await cli([...args], session);
      expect(code).toBe(2);
      expect(err).toContain(action);
    }
    expect(await shown(at)).toEqual(before);
    const read = await cli(
      ["plugin", "settings", ID, "--factory", "deliveries"],
      session,
    );
    expect(read.code).toBe(0);
    expect(read.out).toContain('site (Address), text, required: "a site"\n');
    expect(read.out).toContain("pages (Pages), whole number: 5 (its default)");
    expect(read.out).toContain(
      "closed (Closed ones too), yes or no: not set\n",
    );
  });
});
