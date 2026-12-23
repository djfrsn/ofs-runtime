/**
 * Setting a machine up from the control room (docs/first-run.md): `POST /api/act/register` does
 * what `ofs register` does and `POST /api/act/checkout` what `ofs checkout` does, for a person
 * only, and no answer names a folder of this machine but in the words that were typed.
 */
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CHECKOUT_PATH,
  CheckedOut,
  REGISTER_PATH,
  Registered,
  SetupRefused,
} from "../../src/app/setup.js";
import { START_PATH, Started } from "../../src/app/act.js";
import { readConfig } from "../../src/registry/config.js";
import {
  makeRepo,
  personEnv,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";
import { AGENT, PERSON, room, type Sent } from "./act-helpers.js";

const temp = useTemp();

const REPO = { owner: "example-org", name: "web" };

/** An empty home, a factory's folder that declares one repository, and a clone of it. */
function machine(prefix: string) {
  const home = temp(`${prefix}-home`);
  const factory = writeFactory(temp(`${prefix}-factory`), {
    name: `${prefix}-factory`,
    repositories: [REPO],
  });
  const clone = makeRepo(
    temp(`${prefix}-clone`),
    "https://github.com/example-org/web.git",
  );
  return { home, factory, clone, name: `${prefix}-factory` };
}

const configOf = (home: string) => readConfig(personEnv({ OFS_HOME: home }));

/** No folder of this machine is in an answer, but where the words that were typed are. */
function pathless(sent: Sent, typed: string, ...folders: string[]) {
  const rest = sent.body.replaceAll(JSON.stringify(typed).slice(1, -1), "");
  for (const folder of folders)
    for (const one of [folder, realpathSync(folder), dirname(folder)])
      expect(rest, one).not.toContain(one);
}

describe("registering a factory from the page", () => {
  it("registers the folder a person typed, as `ofs register` does, and says which repositories lack a checkout", async () => {
    const m = machine("reg");
    const r = await room(m.home);
    expect(JSON.parse((await r.get("/api/overview")).body).factories).toEqual(
      [],
    );
    const sent = await r.act(REGISTER_PATH, { path: `  ${m.factory}  ` });
    expect(sent.status, sent.body).toBe(200);
    const said = Registered.parse(JSON.parse(sent.body));
    expect(said).toMatchObject({
      factory: { name: m.name },
      created: true,
      repositories: [{ repository: "example-org/web", mapped: false }],
    });
    // Nothing of the answer is a folder: not the factory's, not the home's.
    pathless(sent, "", m.factory, m.home);
    expect(configOf(m.home).factories).toMatchObject([
      { id: said.factory.id, name: m.name, path: realpathSync(m.factory) },
    ]);
    // The server that was running reads it at once: no restart.
    const overview = JSON.parse((await r.get("/api/overview")).body);
    expect(overview.factories).toMatchObject([{ id: said.factory.id }]);
    // The same folder again reads its entry again.
    const again = await r.act(REGISTER_PATH, { path: m.factory });
    expect(Registered.parse(JSON.parse(again.body)).created).toBe(false);
  });

  it("refuses a folder that is not whole, is not there or holds no valid factory, in the runtime's words and with the command", async () => {
    const m = machine("reg-no");
    const r = await room(m.home);
    const refused = async (path: string, says: RegExp) => {
      const sent = await r.act(REGISTER_PATH, { path });
      expect([sent.status, sent.body]).toEqual([422, sent.body]);
      const said = SetupRefused.parse(JSON.parse(sent.body));
      expect(said.error).toMatch(says);
      expect(said.command).toContain("ofs register ");
      pathless(sent, path, m.factory, m.home);
      return said;
    };
    await refused("factories/web", /whole path/);
    await refused("./web", /whole path/);
    // A folder that is not there, typed through a detour: it is said as typed.
    const detour = `${dirname(m.factory)}/x/../${basename(m.factory)}-gone`;
    const gone = await refused(detour, /./);
    expect(gone.error).not.toContain(`${basename(m.factory)}-gone (`);
    // Files that do not validate: the runtime's sentence, and what is wrong in them.
    const broken = temp("reg-broken");
    mkdirSync(broken, { recursive: true });
    writeFileSync(join(broken, "factory.yaml"), "name: 7\n");
    const invalid = await refused(broken, /not valid/);
    expect(invalid.error).toContain(broken);
    expect(invalid.problems?.length).toBeGreaterThan(0);
    expect(configOf(m.home).factories).toEqual([]);
    // A body that is not the act.
    for (const body of [{}, { path: "" }, { path: m.factory, branch: "main" }])
      expect((await r.act(REGISTER_PATH, body)).status).toBe(400);
  });

  it("is a person's act alone: a delegate, an agent, a read-only room and one behind a token get nothing", async () => {
    const m = machine("reg-who");
    for (const started of [
      AGENT,
      { CLAUDECODE: "1", OFS_ACTOR: "" },
      { OFS_AGENT_SESSION: "1" },
    ]) {
      const r = await room(m.home, started);
      for (const [path, body] of [
        [REGISTER_PATH, { path: m.factory }],
        [CHECKOUT_PATH, { repository: "example-org/web", path: m.clone }],
      ] as const) {
        const sent = await r.act(path, body);
        expect([sent.status, sent.body]).toEqual([403, sent.body]);
        expect(SetupRefused.parse(JSON.parse(sent.body)).command).toMatch(
          /^ofs (?:register|checkout) /,
        );
      }
    }
    const readOnly = await room(m.home, PERSON, { readOnly: true });
    expect(
      (await readOnly.act(REGISTER_PATH, { path: m.factory }, "x")).status,
    ).toBe(403);
    expect(configOf(m.home)).toMatchObject({ factories: [], checkouts: {} });
  });

  it("is held to the guard of every act", async () => {
    const m = machine("reg-guard");
    const r = await room(m.home);
    const { token = "" } = await r.session();
    const body = JSON.stringify({ path: m.factory });
    const json = { "Content-Type": "application/json" };
    const from = (path: string, headers: Record<string, string>) =>
      fetch(`${r.origin}${path}`, { method: "POST", headers, body }).then(
        (reply) => reply.status,
      );
    for (const path of [REGISTER_PATH, CHECKOUT_PATH]) {
      // Another site's page, a page with no token, and a form.
      expect(
        await from(path, {
          ...json,
          Origin: "http://elsewhere.example",
          "x-ofs-act-token": token,
        }),
      ).toBe(403);
      expect(await from(path, { ...json, Origin: r.origin })).toBe(403);
      expect(
        await from(path, {
          "Content-Type": "text/plain",
          Origin: r.origin,
          "x-ofs-act-token": token,
        }),
      ).toBe(415);
      expect((await r.get(path)).status).toBe(405);
    }
    expect(configOf(m.home).factories).toEqual([]);
  });
});

describe("mapping a repository to its checkout from the page", () => {
  it("maps it as `ofs checkout` does, after which a first task can be queued", async () => {
    const m = machine("map");
    const r = await room(m.home);
    const { factory } = Registered.parse(
      JSON.parse((await r.act(REGISTER_PATH, { path: m.factory })).body),
    );
    const readiness = async () =>
      JSON.parse((await r.get(`/api/factory/${factory.id}`)).body).readiness;
    expect(await readiness()).toMatchObject({
      canRun: false,
      missingCheckouts: [{ repository: "example-org/web" }],
    });
    const toFix = async () =>
      JSON.parse((await r.get("/api/overview")).body).factories[0].thingsToFix;
    expect(await toFix()).toBe(1);
    // A folder inside the clone: the top of its work tree is recorded, and not named.
    const inside = join(m.clone, "docs");
    mkdirSync(inside);
    const sent = await r.act(CHECKOUT_PATH, {
      repository: "example-org/web",
      path: inside,
    });
    expect(sent.status, sent.body).toBe(200);
    const said = CheckedOut.parse(JSON.parse(sent.body));
    expect(said.repository).toBe("example-org/web");
    expect(said.notes.join("\n")).toMatch(/top folder of its work tree/);
    pathless(sent, inside, m.clone, m.home);
    expect(configOf(m.home).checkouts).toEqual({
      "example-org/web": realpathSync(m.clone),
    });
    expect(await readiness()).toMatchObject({
      canRun: true,
      missingCheckouts: [],
    });
    // The Dashboard's count is of the machine as it is now, not as it was checked before.
    expect(await toFix()).toBe(0);
    const started = await r.act(START_PATH, {
      factory: factory.id,
      request: "say hello",
    });
    expect(started.status, started.body).toBe(200);
    const { task } = Started.parse(JSON.parse(started.body));
    expect(
      JSON.parse((await r.get(`/api/task/${task.id}`)).body),
    ).toMatchObject({ task: { status: "queued" } });
  });

  it("refuses what is no repository, no whole folder and no git work tree, and says a folder only as typed", async () => {
    const m = machine("map-no");
    const r = await room(m.home);
    const refused = async (body: Record<string, string>, says: RegExp) => {
      const sent = await r.act(CHECKOUT_PATH, body);
      expect([sent.status, sent.body]).toEqual([422, sent.body]);
      const said = SetupRefused.parse(JSON.parse(sent.body));
      expect(said.error).toMatch(says);
      expect(said.command).toContain("ofs checkout ");
      return sent;
    };
    await refused({ repository: "web", path: m.clone }, /not a repository/);
    await refused(
      { repository: "example-org/web", path: "clone" },
      /whole path/,
    );
    const plain = temp("map-plain");
    mkdirSync(plain, { recursive: true });
    const sent = await refused(
      { repository: "example-org/web", path: `${plain}/` },
      /not a git work tree/,
    );
    pathless(sent, `${plain}/`, m.home);
    expect(configOf(m.home).checkouts).toEqual({});
  });
});
