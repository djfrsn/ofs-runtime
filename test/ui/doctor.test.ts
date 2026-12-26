/**
 * `GET /api/doctor`: what this machine is set up as, for the Settings page. It is held to four
 * rules over a home written for it, which has what would break each: it starts no agent and no `gh`, it
 * holds no value of a variable and no credential, it names no folder of this machine, and it
 * changes nothing of the home.
 */
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, relative } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { ReadHome } from "../../src/runtime/read.js";
import {
  doctorAnswer,
  type DoctorResponse,
} from "../../src/ui/server/api/doctor-types.js";
import {
  FIXTURE_HOOK_MS,
  http,
  makeFixture,
  PAGE_ROOT,
  serve,
  startUiServer,
  type Fixture,
} from "./helpers.js";

/** The shape of a token, put together here so that no file holds what a scan takes for one. */
const madeUp = (kind: string, rest: string) =>
  ["sk", "ant", kind, rest].join("-");

/** Values that must be in no answer: each is in the home's env file, the config or the shell. */
const SECRETS = {
  oauth: madeUp("oat01", "Zm9yLXRoZS10ZXN0LW9ubHk"),
  apiKey: madeUp("api03", "bm90LWEtcmVhbC1rZXk"),
  codex: "sk-codex-b25seS1hLWZpeHR1cmU",
  adapterEnv: "tok_adapter_env_3f9a1c2e8b07d4aa",
  model: "served-model-of-the-shell",
};

/** The programs a doctor that checked more would start. Each writes a file when it is run. */
const PROGRAMS = [
  "claude",
  "codex",
  "codex-acp",
  "opencode",
  "agy",
  "gh",
  "git",
];

let dir: string;
let home: string;
let ran: string;
let env: NodeJS.ProcessEnv;
let stop: () => Promise<void>;
let port: number;

const CONFIG = () => ({
  factories: [
    { id: "own-1a2b3c4d", name: "own", path: join(home, "own", "factory") },
    {
      id: "web-5e6f7a8b",
      name: "web",
      path: join(dir, "src", "web", "factory"),
      source: { branch: "origin/main" },
    },
    { id: "loose-9c0d1e2f", name: "loose", path: join(dir, "loose") },
  ],
  checkouts: { "example-org/web": join(dir, "src", "web") },
  adapters: {
    codex: {
      command: join(dir, "bin", "codex-acp"),
      env: { CODEX_HOME_TOKEN: SECRETS.adapterEnv },
    },
  },
  limits: { parallelRuns: 3, factories: { web: 2 } },
  roles: {
    implementer: { adapter: "claude-code", model: "opus" },
    reviewer: {
      adapter: "codex",
      model: "gpt-6.3-astra",
      reasoningLevel: "high",
      escalation: { model: "gpt-6.3-astra-max" },
      candidates: [{ adapter: "claude-code", model: "sonnet" }],
    },
  },
  delegates: {
    "desk-bot": {
      gates: [{ factory: "web", gate: "ship", answers: ["approve"] }],
      accept: [{ factory: "web" }],
      commands: [{ factory: "web", commands: ["retry", "say"] }],
    },
    "gate-bot": { gates: [{ factory: "own", gate: "ship" }] },
  },
});

/** Every file under `folder` with the hash of what it holds. */
function snapshot(folder: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (at: string) => {
    for (const name of readdirSync(at)) {
      const path = join(at, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (!/\.db-(shm|wal)$/.test(name))
        out.set(
          relative(folder, path),
          createHash("sha256").update(readFileSync(path)).digest("hex"),
        );
    }
  };
  walk(folder);
  return out;
}

async function start(): Promise<void> {
  const readHome = new ReadHome({ env });
  const server = await startUiServer({
    home: readHome,
    port: 0,
    webRoot: PAGE_ROOT,
    readOnly: true,
  });
  port = server.port;
  stop = async () => {
    await server.close();
    readHome.close();
  };
}

async function ask(): Promise<{ body: string; answer: DoctorResponse }> {
  const reply = await http(port, "/api/doctor");
  expect(reply.status).toBe(200);
  // The schema is strict: a field it does not name fails here.
  return {
    body: reply.body,
    answer: doctorAnswer.parse(JSON.parse(reply.body)),
  };
}

beforeAll(async () => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "ofs-doctor-")));
  home = join(dir, "state home");
  ran = join(dir, "ran");
  mkdirSync(join(dir, "bin"), { recursive: true });
  mkdirSync(home, { recursive: true });
  mkdirSync(ran);
  for (const name of PROGRAMS) {
    const program = join(dir, "bin", name);
    writeFileSync(program, `#!/bin/sh\n: > "${join(ran, name)}"\nexit 1\n`);
    chmodSync(program, 0o755);
    // Windows starts no script by its first line. The runtime finds an agent there by the file of
    // its name, as here; what a shell would start is the `.cmd` beside it, which leaves the same file.
    writeFileSync(
      `${program}.cmd`,
      `@echo off\r\ntype nul > "${join(ran, name)}"\r\nexit /b 1\r\n`,
    );
  }
  writeFileSync(
    join(home, "config.yaml"),
    stringify(CONFIG(), { lineWidth: 0 }),
  );
  writeFileSync(
    join(home, ".env"),
    [
      `CLAUDE_CODE_OAUTH_TOKEN=${SECRETS.oauth}`,
      `ANTHROPIC_API_KEY="${SECRETS.apiKey}"`,
      "OFS_HARNESSES=claude-code,codex",
      "",
    ].join("\n"),
  );
  env = {
    OFS_HOME: home,
    PATH: [join(dir, "bin"), process.env["PATH"] ?? ""].join(delimiter),
    CODEX_API_KEY: SECRETS.codex,
    OPENAI_API_KEY: SECRETS.codex,
    OFS_CODEX_MODEL: SECRETS.model,
  };
  await start();
});

afterAll(async () => {
  await stop?.();
  rmSync(dir, { recursive: true, force: true });
});

describe("GET /api/doctor over a home written for it", () => {
  it("says what the machine config and the names of the variables say", async () => {
    const { answer } = await ask();
    expect(answer.config).toBe("ok");
    expect(answer.runtime.home).toBe("OFS_HOME");
    expect(answer.runtime.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(answer.runner).toEqual({ alive: false, slotsUsed: 0 });
    expect(answer.harness).toEqual({
      type: "claude-code",
      source: "detected",
      by: "OFS_HARNESSES",
      usable: true,
    });
    expect(answer.limits).toEqual({ parallelRuns: 3 });
    const agents = new Map(answer.agents.map((agent) => [agent.type, agent]));
    expect([...agents.keys()]).toEqual([
      "antigravity",
      "claude-code",
      "codex",
      "opencode",
    ]);
    expect(agents.get("claude-code")).toMatchObject({
      program: true,
      chosen: true,
      setUp: true,
      // The key of the env file gives way to the subscription token beside it.
      credential: {
        used: "CLAUDE_CODE_OAUTH_TOKEN",
        metered: false,
        notPassed: ["ANTHROPIC_API_KEY"],
      },
      models: { implementer: "opus", reviewer: "sonnet", other: "sonnet" },
    });
    expect(agents.get("codex")).toMatchObject({
      program: true,
      chosen: false,
      setUp: true,
      credential: {
        used: "CODEX_API_KEY",
        metered: true,
        notPassed: ["OPENAI_API_KEY"],
      },
      // The shell names its model: the variable is said, and what it holds is not.
      models: { by: "OFS_CODEX_MODEL" },
    });
    expect(agents.get("opencode")).toMatchObject({
      chosen: false,
      setUp: false,
    });
  });

  it("lists the roles as mapped, the delegates and the factories", async () => {
    const { answer } = await ask();
    expect(answer.roles).toEqual([
      {
        role: "implementer",
        from: "config",
        adapter: "claude-code",
        model: "opus",
      },
      {
        role: "reviewer",
        from: "config",
        adapter: "codex",
        model: "gpt-6.3-astra",
        reasoningLevel: "high",
        escalation: { model: "gpt-6.3-astra-max" },
        candidates: [{ adapter: "claude-code", model: "sonnet" }],
      },
    ]);
    expect(answer.otherRoles).toEqual({
      adapter: "claude-code",
      model: "sonnet",
    });
    expect(answer.delegates).toEqual([
      {
        name: "desk-bot",
        gates: [{ factory: "web", gate: "ship", answers: ["approve"] }],
        accept: ["web"],
        commands: [{ factory: "web", commands: ["retry", "say"] }],
      },
      {
        name: "gate-bot",
        gates: [{ factory: "own", gate: "ship" }],
        accept: [],
        commands: [],
      },
    ]);
    expect(answer.factories).toEqual([
      {
        id: "own-1a2b3c4d",
        name: "own",
        folder: { in: "home", path: "own/factory" },
      },
      {
        id: "web-5e6f7a8b",
        name: "web",
        branch: "origin/main",
        folder: {
          in: "repository",
          repository: "example-org/web",
          path: "factory",
        },
        limit: 2,
      },
      { id: "loose-9c0d1e2f", name: "loose", folder: { in: "elsewhere" } },
    ]);
  });
});

describe("what GET /api/doctor does not say and does not do", () => {
  it("holds no value of a variable, of the env file or of an adapter's own environment", async () => {
    const { body } = await ask();
    // What must not be there is in the home, so the rule has something to hold.
    const written =
      readFileSync(join(home, ".env"), "utf8") +
      readFileSync(join(home, "config.yaml"), "utf8");
    expect(written).toContain(SECRETS.oauth);
    expect(written).toContain(SECRETS.apiKey);
    expect(written).toContain(SECRETS.adapterEnv);
    for (const value of Object.values(SECRETS))
      expect(body).not.toContain(value);
    expect(body).not.toContain("CODEX_HOME_TOKEN");
  });

  it("names no folder of this machine: not the home, a checkout, a factory or an adapter's program", async () => {
    const { body } = await ask();
    const config = readFileSync(join(home, "config.yaml"), "utf8");
    for (const folder of [
      home,
      join(dir, "src"),
      join(dir, "bin"),
      join(dir, "loose"),
    ])
      expect(config).toContain(folder);
    expect(body).not.toContain(dir);
    expect(body).not.toContain(tmpdir());
    expect(body).not.toContain("state home");
    expect(body).not.toMatch(/"(?:\/|~[\\/]|[A-Za-z]:[\\/])/);
  });

  it("starts no program of this environment: no agent and no gh", async () => {
    await ask();
    // Each of them is on the PATH and would have left a file.
    for (const name of PROGRAMS)
      expect(existsSync(join(dir, "bin", name)), name).toBe(true);
    expect(readdirSync(ran)).toEqual([]);
  });

  it("changes nothing of the home, and answers only GET", async () => {
    const before = snapshot(home);
    await ask();
    expect(snapshot(home)).toEqual(before);
    const post = await http(port, "/api/doctor", { method: "POST" });
    expect(post.status).toBe(405);
  });

  it("names the variable, not the model it holds, for a role nobody mapped", async () => {
    const good = readFileSync(join(home, "config.yaml"), "utf8");
    try {
      const { roles: _, ...rest } = CONFIG();
      writeFileSync(
        join(home, "config.yaml"),
        stringify(rest, { lineWidth: 0 }),
      );
      const { body, answer } = await ask();
      expect(answer.roles).toEqual([
        {
          role: "implementer",
          from: "default",
          adapter: "claude-code",
          model: "opus",
        },
        {
          role: "reviewer",
          from: "default",
          adapter: "codex",
          modelBy: "OFS_CODEX_MODEL",
        },
      ]);
      expect(body).not.toContain(SECRETS.model);
    } finally {
      writeFileSync(join(home, "config.yaml"), good);
    }
  });

  it("says only that a config that cannot be used is invalid", async () => {
    const good = readFileSync(join(home, "config.yaml"), "utf8");
    try {
      writeFileSync(
        join(home, "config.yaml"),
        `factories: [\n  token: ${SECRETS.adapterEnv}\n  path: ${dir}\n`,
      );
      const { body, answer } = await ask();
      expect(answer).toMatchObject({
        config: "invalid",
        agents: [],
        roles: [],
        delegates: [],
        factories: [],
      });
      expect(answer.harness).toBeUndefined();
      expect(body).not.toContain(SECRETS.adapterEnv);
      expect(body).not.toContain(dir);
    } finally {
      writeFileSync(join(home, "config.yaml"), good);
    }
  });
});

describe("GET /api/doctor over the fixture home", () => {
  let fixture: Fixture;
  beforeAll(async () => {
    fixture = await makeFixture();
  }, FIXTURE_HOOK_MS);
  afterAll(() => fixture?.cleanup());

  it("lists every registered factory, and leaves every file of the home as it was", async () => {
    const before = snapshot(fixture.manifest.home);
    const ui = await serve(fixture);
    try {
      const reply = await http(ui.server.port, "/api/doctor");
      const answer = doctorAnswer.parse(JSON.parse(reply.body));
      expect(answer.config).toBe("ok");
      expect(answer.factories.map(({ id }) => id).toSorted()).toEqual(
        Object.values(fixture.manifest.factories)
          .map(({ id }) => id)
          .toSorted(),
      );
      expect(reply.body).not.toContain(fixture.dir);
    } finally {
      await ui.close();
    }
    expect(snapshot(fixture.manifest.home)).toEqual(before);
  });
});
