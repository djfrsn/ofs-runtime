// @module-tag protection
/** The credentials of a plugin (docs/plugins.md, "Credentials"): handed over, and found nowhere after. */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { PLUGIN_LIMITS } from "../../src/plugins/connection.js";
import { readRecords } from "../../src/plugins/extension-store.js";
import { Secrets } from "../../src/plugins/secrets.js";
import { BESIDE } from "../helpers/beside.js";
import { gone, pidWritten } from "../helpers/pid-file.js";
import { cli, parseJson, useTemp } from "../runtime/helpers.js";
import type { Home } from "./deliver-helpers.js";
import type { Fields } from "./helpers.js";
import { Clock, homeWithJob, ID, runner } from "./jobs-helpers.js";

// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");

/** With characters that JSON writes in another way than they are. */
const VALUE = String.raw`tok"en\of-the-tracker-41c7`;
/** What stays of the value when a text is cut within it. */
const PART = "of-the-tracker";

const FIELDS: Fields = {
  credentials: [
    { name: "token", label: "API token", for: "reading the site's issues" },
  ],
};

const set = (...args: string[]) => [
  "plugin",
  "set",
  ID,
  "token",
  ...args,
  "--factory",
  "deliveries",
];

/** A command that runs `code` with node, on every system. */
function commandOf(code: string): string {
  const script = join(temp("command"), "source.mjs");
  writeFileSync(script, code);
  return `"${process.execPath}" "${script}"`;
}

/** The files under the home that hold a part of the value. */
const holding = (at: Home, part = PART) =>
  readdirSync(at.home, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => readFileSync(file).includes(part));

/** Everything the commands say of the plugin. */
async function said(at: Home): Promise<string> {
  let all = "";
  for (const args of [
    ["list"],
    ["doctor"],
    ["records", "--factory", "deliveries"],
    ["settings", ID, "--factory", "deliveries"],
  ])
    for (const more of [[], ["--json"]]) {
      const { out, err } = await cli(["plugin", ...args, ...more], at);
      all += out + err;
    }
  return all;
}

const jobSchema = z.array(
  z.looseObject({
    enabledFor: z.array(
      z.looseObject({
        delivery: z.looseObject({
          failures: z.number(),
          pausedAt: z.string().optional(),
          lastError: z.string().optional(),
        }),
        jobs: z.array(
          z.looseObject({
            outcome: z.string(),
            error: z.string().optional(),
          }),
        ),
      }),
    ),
  }),
);

async function standing(at: Home) {
  const [plugin] = parseJson(
    jobSchema,
    await at.ofs(["plugin", "list", "--json"]),
  );
  return plugin?.enabledFor[0];
}

/** Says whether it was handed the value, which its own code holds to compare. */
const SAYS = `return { records: [view(told.credentials.token === ${JSON.stringify(VALUE)} ? "has it" : "has it not")], checkpoint: null };`;

const bodies = (at: Home) =>
  readRecords(at.factory.id, {}, at.env).map(({ record }) =>
    record.record === "view" ? record.view.body : record,
  );

describe("a credential", BESIDE, () => {
  it.each(["a variable", "a command"])(
    "from %s is handed to a job, and is in no file, log or output",
    async (from) => {
      const { at } = await homeWithJob(temp, { run: SAYS, fields: FIELDS });
      if (from === "a variable") {
        at.env["TRACKER_TOKEN"] = VALUE;
        await at.ofs(set("--from-env", "TRACKER_TOKEN"));
      } else {
        const code = `console.error(${JSON.stringify(VALUE)}); console.log(${JSON.stringify(VALUE)});`;
        await at.ofs(set("--from-command", commandOf(code)));
      }
      const runs = runner(at, new Clock());
      await runs.pass();
      expect(bodies(at)).toEqual([[{ type: "text", text: "has it" }]]);
      expect(await standing(at)).toMatchObject({
        jobs: [{ outcome: "worked" }],
      });
      expect(holding(at)).toEqual([]);
      expect(runs.log).toEqual([]);
      const out = await said(at);
      expect(out).not.toContain(PART);
      expect(out).toContain(
        from === "a variable"
          ? "from the variable TRACKER_TOKEN of the runner's environment"
          : "from the command `",
      );
    },
  );

  it.each([
    ["its standard error", `console.error(told.credentials.token); ${SAYS}`],
    [
      "a record",
      `return { records: [view("the token is " + told.credentials.token)], checkpoint: null };`,
    ],
    [
      "a checkpoint",
      `return { records: [], checkpoint: { [told.credentials.token]: 1 } };`,
    ],
    [
      "a request",
      `await read({ id: told.credentials.token }); return { records: [], checkpoint: null };`,
    ],
    [
      "an error message",
      `send({ id: 2, error: { code: 1, message: "401 for " + told.credentials.token } }); await once(() => false);`,
    ],
    [
      "a line that is no message, which is cut within it",
      `process.stdout.write("x".repeat(60) + told.credentials.token + "\\n"); await once(() => false);`,
    ],
    [
      "a line that has no end",
      `process.stdout.write(told.credentials.token); process.exitCode = 3; process.stdin.destroy(); await once(() => true);`,
    ],
  ])(
    "that the plugin writes to %s is in no file, log or output",
    async (where, run) => {
      const { at } = await homeWithJob(temp, { run, fields: FIELDS });
      at.env["TRACKER_TOKEN"] = VALUE;
      await at.ofs(set("--from-env", "TRACKER_TOKEN"));
      const clock = new Clock();
      const runs = runner(at, clock, { failures: 2 }, { graceMs: 500 });
      await runs.pass();
      clock.now += 1000;
      await runs.pass();
      expect(holding(at)).toEqual([]);
      expect(await said(at)).not.toContain(PART);
      expect(runs.log.join("\n")).not.toContain(PART);
      const state = await standing(at);
      if (where === "its standard error") {
        expect(state?.jobs[0]?.outcome).toBe("worked");
        return;
      }
      // Paused, so what the runner logs was looked at too, and it names the credential.
      expect(runs.log).toHaveLength(1);
      expect(state?.jobs[0]?.outcome).toBe("failed");
      expect(state?.jobs[0]?.error).toMatch(
        /the value of the credential token;|<credential token>/,
      );
      expect(bodies(at)).toEqual([]);
    },
  );
});

describe("a credential of several lines", BESIDE, () => {
  /** Lines of 8 characters and more, one with a quote and one set in, and one that is shorter. */
  const KEY = '-----BEGIN KEY-----\nmII"evAIBADAN\n  bgkqhkiG\nQC7==';
  /** A part of each long line, which neither JSON nor a trim changes. */
  const PARTS = ["BEGIN KEY", "evAIBADAN", "bgkqhkiG"];
  const SECOND = `told.credentials.token.split("\\n")[1]`;

  it.each([
    [
      "its standard output",
      `process.stdout.write(told.credentials.token + "\\n"); await once(() => false);`,
    ],
    [
      "a long line of its standard output, one line of it",
      `process.stdout.write("x".repeat(60) + ${SECOND} + "\\n"); await once(() => false);`,
    ],
    [
      "a record, one line of it",
      `return { records: [view("it is " + ${SECOND})], checkpoint: null };`,
    ],
    [
      "an error message, one line of it",
      `send({ id: 2, error: { code: 1, message: "401 for " + ${SECOND} } }); await once(() => false);`,
    ],
  ])(
    "that the plugin writes to %s leaves no long line in a file, a log or an output",
    async (_, run) => {
      const { at } = await homeWithJob(temp, { run, fields: FIELDS });
      at.env["TRACKER_TOKEN"] = KEY;
      await at.ofs(set("--from-env", "TRACKER_TOKEN"));
      const clock = new Clock();
      const runs = runner(at, clock, { failures: 2 }, { graceMs: 500 });
      await runs.pass();
      clock.now += 1000;
      await runs.pass();
      const out = `${await said(at)}${runs.log.join("\n")}`;
      for (const part of PARTS) {
        expect(holding(at, part)).toEqual([]);
        expect(out).not.toContain(part);
      }
      // Paused, so what the runner logs was looked at too.
      expect(runs.log).toHaveLength(1);
      const job = (await standing(at))?.jobs[0];
      expect(job?.outcome).toBe("failed");
      expect(job?.error).toMatch(
        /the value of the credential token;|<credential token>/,
      );
      expect(bodies(at)).toEqual([]);
    },
  );
});

describe("when a credential is handed over", BESIDE, () => {
  it("is for a delivery too, and not at the start of doctor", async () => {
    const files = temp("files");
    const { at } = await homeWithJob(temp, {
      run: `return { records: [], checkpoint: null };`,
      deliver: `writeFileSync(${JSON.stringify(join(files, "delivered"))}, String(Object.keys(told.credentials))); return {};`,
      events: true,
      fields: FIELDS,
    });
    // The command leaves a line each time it is asked.
    const asked = join(files, "asked");
    await at.ofs(
      set(
        "--from-command",
        commandOf(
          `import { appendFileSync } from "node:fs"; appendFileSync(${JSON.stringify(asked)}, "x"); console.log("a long value");`,
        ),
      ),
    );
    await at.ofs(["plugin", "doctor"]);
    await said(at);
    expect(existsSync(asked)).toBe(false);
    await at.ofs(["run", "some work", "--detach"]);
    await runner(at, new Clock()).pass(1);
    expect(readFileSync(join(files, "delivered"), "utf8")).toBe("token");
    // Once for the process, which did the delivery and the job.
    expect(readFileSync(asked, "utf8")).toBe("x");
  });

  it("is not while it has no source, and enable says in plain words what it grants", async () => {
    const { at, enable, words } = await homeWithJob(temp, {
      run: SAYS,
      fields: FIELDS,
    });
    const text = await enable();
    expect(text).toContain(
      "is handed the credential token (API token) whenever it runs for a delivery or a job, for: reading the site's issues",
    );
    const why = `not started: the credential token (API token) has no source; set it with: ofs plugin set ${ID} token --from-env <variable> --factory ${at.factory.id}`;
    expect(text).toContain(why);
    await runner(at, new Clock()).pass();
    expect(words()).toEqual([]);
    expect((await cli(["plugin", "doctor"], at)).out).toContain(why);

    // A value given by mistake is refused, not kept and not repeated.
    const refused = await cli(set(VALUE), at);
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("ofs keeps the value of none");
    expect(refused.err).not.toContain(PART);
    expect(holding(at)).toEqual([]);
    for (const args of [
      ["--from-env", "A B"],
      ["--from-command", " "],
      ["--from-env", "A", "--from-command", "b"],
      [],
    ])
      expect((await cli(set(...args), at)).code, args.join(" ")).toBe(2);
  });

  it("is not when a linked plugin asks for it only later, before a person enables it again", async () => {
    const { at, enable, words } = await homeWithJob(temp, { run: SAYS });
    const { path } = parseJson(
      z.array(z.looseObject({ path: z.string() })).min(1),
      await at.ofs(["plugin", "list", "--json"]),
    )[0]!;
    const manifest = join(path, "ofs-plugin.json");
    const before = parseJson(
      z.record(z.string(), z.json()),
      readFileSync(manifest, "utf8"),
    );
    writeFileSync(manifest, JSON.stringify({ ...before, ...FIELDS }));
    at.env["TRACKER_TOKEN"] = VALUE;
    await at.ofs(set("--from-env", "TRACKER_TOKEN"));
    const clock = new Clock();
    await runner(at, clock).pass();
    expect(words()).toEqual([]);
    expect((await cli(["plugin", "doctor"], at)).out).toContain(
      "not started: it now asks for the credential token, which it did not when it was enabled",
    );
    await enable();
    clock.now = Date.now();
    await runner(at, clock).pass();
    expect(bodies(at)).toEqual([[{ type: "text", text: "has it" }]]);
  });
});

describe("a source that gives no credential", BESIDE, () => {
  const SECOND = `return { records: [], checkpoint: (checkpoint ?? 0) + 1 };`;

  it.each([
    [
      "a variable that is not set",
      () => ["--from-env", "NO_SUCH_TOKEN"],
      "credential token: the variable NO_SUCH_TOKEN of the runner's environment gave nothing",
    ],
    [
      "a command that writes nothing",
      () => ["--from-command", commandOf("")],
      "gave nothing",
    ],
    [
      "a command that fails, with the value on its standard error",
      () => [
        "--from-command",
        commandOf(
          `console.error(${JSON.stringify(VALUE)}); process.exitCode = 4;`,
        ),
      ],
      "ended with exit code 4",
    ],
    [
      "a command that writes too little",
      () => ["--from-command", commandOf(`console.log("short");`)],
      "gave fewer than 8 characters",
    ],
  ])(
    "fails the job and is tried again and paused by the one rule: %s",
    async (_, source, why) => {
      const { at, asked } = await homeWithJob(temp, {
        run: SECOND,
        fields: FIELDS,
      });
      at.env["TRACKER_TOKEN"] = VALUE;
      await at.ofs(set("--from-env", "TRACKER_TOKEN"));
      const clock = new Clock();
      const runs = runner(at, clock);
      await runs.pass();
      expect(asked()).toHaveLength(1);

      const given = source();
      await at.ofs(set(...given));
      clock.now += 60 * 60 * 1000;
      await runs.pass();
      const state = await standing(at);
      expect(state?.jobs[0]).toMatchObject({
        outcome: "failed",
        error: expect.stringContaining(why),
      });
      expect(state?.jobs[0]?.error).toContain("credential token: the ");
      expect(state?.delivery.failures).toBe(1);
      for (const wait of [1000, 2000, 4000, 8000]) {
        clock.now += wait;
        await runs.pass();
      }
      expect((await standing(at))?.delivery).toMatchObject({
        failures: 5,
        pausedAt: expect.any(String),
      });
      expect(runs.log).toHaveLength(1);
      expect(runs.log[0]).toContain(why);
      // The plugin was never started without it.
      expect(asked()).toHaveLength(1);
      expect(holding(at)).toEqual([]);
      expect(await said(at)).not.toContain(PART);
    },
  );

  it("fails within its time when it hangs, and leaves no process", async () => {
    expect(PLUGIN_LIMITS.sourceMs).toBe(10_000);
    const { at, words } = await homeWithJob(temp, {
      run: SECOND,
      fields: FIELDS,
    });
    const pid = join(temp("pid"), "pid");
    const hangs = commandOf(
      `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(pid)}, String(process.pid)); setInterval(() => undefined, 1000);`,
    );
    await at.ofs(set("--from-command", hangs));
    const runs = runner(at, new Clock(), {}, { sourceMs: 3000 });
    await runs.pass();
    expect(await gone(await pidWritten(pid))).toBe(true);
    expect(words()).toEqual([]);
    // Its first start: no job of it is known by name yet, so it is the plugin that failed.
    const { out } = await cli(["plugin", "list"], at);
    expect(out).toContain("1 failed since: credential token: the command `");
    expect(out).toContain("did not end within 3000 ms, and was ended");
  });

  it("is ended with the runner, and that is no failure", async () => {
    const { at, words } = await homeWithJob(temp, {
      run: SECOND,
      fields: FIELDS,
    });
    const pid = join(temp("pid"), "pid");
    const hangs = commandOf(
      `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(pid)}, String(process.pid)); setInterval(() => undefined, 1000);`,
    );
    await at.ofs(set("--from-command", hangs));
    const runs = runner(at, new Clock());
    runs.look();
    const started = await pidWritten(pid);
    await runs.pump.end();
    expect(await gone(started)).toBe(true);
    expect(words()).toEqual([]);
    expect(await at.ofs(["plugin", "list"])).not.toContain("failed since");
  });
});

describe("Secrets", BESIDE, () => {
  it("finds and hides a value as it is and as JSON writes it, the longer one first", () => {
    const secrets = new Secrets({ short: "abcdefgh", long: "abcdefgh-ijk" });
    expect(secrets.hide("x abcdefgh-ijk abcdefgh")).toBe(
      "x <credential long> <credential short>",
    );
    const lines = new Secrets({ key: "first line\nsecond" });
    expect(lines.within({ a: ["a first line\nsecond b"] })).toBe("key");
    // A line of it alone is found too, when it is long enough to say something.
    expect(lines.within({ a: "the first line of it" })).toBe("key");
    expect(lines.within({ a: "second" })).toBeUndefined();
    expect(lines.hide("first line, second")).toBe("<credential key>, second");
    expect(lines.hide(JSON.stringify("first line\nsecond"))).toBe(
      '"<credential key>"',
    );
    expect(new Secrets().within({ a: "b" })).toBeUndefined();
  });
});
