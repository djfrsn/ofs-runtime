/**
 * Eval (b): two registered factories that share one blueprint (the same inline graph in two
 * factory folders) drive two repositories. Tasks, gates, sessions, workspaces and stores stay
 * separate, `inbox` shows both gates labelled by factory, and answering one does not move the other.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { Store } from "../../src/exec/store.js";
import { readConfig } from "../../src/registry/config.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  gitIn,
  makeRepo,
  taskIdFrom,
  useTemp,
  writeFactory,
  parseJson,
  present,
} from "./helpers.js";

const temp = useTemp();

/** The fields of `ofs show --json` the test reads. */
const shownSchema = z.looseObject({
  status: z.string(),
  openGates: z.array(z.looseObject({ id: z.string() })),
});

/** The fields of `ofs inbox --json` the test reads. */
const gatesSchema = z.array(
  z.looseObject({
    id: z.string(),
    factory: z.looseObject({ name: z.string() }),
  }),
);

/** A `--json` list of records with ids. */
const idsSchema = z.array(z.looseObject({ id: z.string() }));

/** The part of a factory's factory.yaml after `blueprint:`. */
function blueprintOf(dir: string): string | undefined {
  return readFileSync(join(dir, "factory.yaml"), "utf8").split("blueprint:")[1];
}

describe("eval (b): two factories, one blueprint, two repositories", () => {
  it("keeps tasks, gates, sessions, workspaces and stores apart", async () => {
    const home = temp("home");
    const alphaFactory = writeFactory(temp("alpha-factory"), {
      name: "alpha-factory",
      repositories: [{ owner: "acme-test", name: "alpha" }],
    });
    const betaFactory = writeFactory(temp("beta-factory"), {
      name: "beta-factory",
      repositories: [{ owner: "acme-test", name: "beta" }],
    });
    // The two factories share the blueprint: identical factory files apart from the name and repository.
    expect(blueprintOf(alphaFactory)).toBe(blueprintOf(betaFactory));
    const alphaRepo = makeRepo(
      join(temp("alpha-repo"), "alpha"),
      "https://github.com/acme-test/alpha.git",
    );
    const betaRepo = makeRepo(
      join(temp("beta-repo"), "beta"),
      "ssh://git@github.com/acme-test/beta.git",
    );
    const drivers = fakeDrivers();
    const opts = { home, driverFactory: drivers.factory };

    expect(
      (
        await cli(
          [
            "register",
            alphaFactory,
            "--checkout",
            `acme-test/alpha=${alphaRepo}`,
          ],
          opts,
        )
      ).code,
    ).toBe(0);
    expect(
      (
        await cli(
          ["register", betaFactory, "--checkout", `acme-test/beta=${betaRepo}`],
          opts,
        )
      ).code,
    ).toBe(0);

    const alphaRun = await cli(["run", "Change alpha"], {
      ...opts,
      cwd: alphaRepo,
    });
    const betaRun = await cli(["run", "Change beta"], {
      ...opts,
      cwd: betaRepo,
    });
    expect([alphaRun.code, betaRun.code]).toEqual([0, 0]);
    const [alphaTask, betaTask] = [
      taskIdFrom(alphaRun.out),
      taskIdFrom(betaRun.out),
    ];
    const [alphaGate, betaGate] = [
      gateIdFrom(alphaRun.out),
      gateIdFrom(betaRun.out),
    ];

    // Each run used its own factory's driver, store and workspace.
    expect(drivers.agents).toHaveLength(2);
    const [alphaAgent, betaAgent] = drivers.agents;
    expect(alphaAgent?.calls.every((c) => c.taskId === alphaTask)).toBe(true);
    expect(betaAgent?.calls.every((c) => c.taskId === betaTask)).toBe(true);
    const factories = readConfig({ OFS_HOME: home }).factories;
    const alpha = factories.find((f) => f.name === "alpha-factory");
    const beta = factories.find((f) => f.name === "beta-factory");
    const alphaCwd = present(alphaAgent?.calls[0]?.cwd, "alpha's first call");
    const betaCwd = present(betaAgent?.calls[0]?.cwd, "beta's first call");
    expect(
      alphaCwd.startsWith(
        join(home, "factories", present(alpha?.id, "alpha's id"), "workspaces"),
      ),
    ).toBe(true);
    expect(
      betaCwd.startsWith(
        join(home, "factories", present(beta?.id, "beta's id"), "workspaces"),
      ),
    ).toBe(true);
    expect(
      resolve(
        gitIn(
          alphaCwd,
          "rev-parse",
          "--path-format=absolute",
          "--git-common-dir",
        ),
      ),
    ).toBe(join(alphaRepo, ".git"));
    expect(
      resolve(
        gitIn(
          betaCwd,
          "rev-parse",
          "--path-format=absolute",
          "--git-common-dir",
        ),
      ),
    ).toBe(join(betaRepo, ".git"));

    // The inbox shows both gates, each labelled with its factory.
    const inbox = await cli(["inbox"], opts);
    expect(inbox.out).toContain(
      `gate ${alphaGate}  alpha-factory / task ${alphaTask} / stage implement / gate ship`,
    );
    expect(inbox.out).toContain(
      `gate ${betaGate}  beta-factory / task ${betaTask} / stage implement / gate ship`,
    );

    // Answering alpha's gate moves alpha only.
    const answered = await cli(["answer", alphaGate, "approve"], opts);
    expect(answered.code).toBe(0);
    expect(answered.out).toContain(`task ${alphaTask} completed`);
    const alphaShow = parseJson(
      shownSchema,
      (await cli(["show", alphaTask, "--json"], opts)).out,
    );
    const betaShow = parseJson(
      shownSchema,
      (await cli(["show", betaTask, "--json"], opts)).out,
    );
    expect(alphaShow.status).toBe("completed");
    expect(betaShow.status).toBe("waiting_gate");
    expect(betaShow.openGates.map((g) => g.id)).toEqual([betaGate]);
    expect(betaAgent?.calls.every((c) => c.taskId === betaTask)).toBe(true);
    const inboxAfter = parseJson(
      gatesSchema,
      (await cli(["inbox", "--json"], opts)).out,
    );
    expect(inboxAfter.map((g) => [g.id, g.factory.name])).toEqual([
      [betaGate, "beta-factory"],
    ]);

    // Stores are separate files; each holds only its own task, gates and sessions.
    const storeOf = (name: string, root: string) =>
      Store.open({ name, root }, { env: { OFS_HOME: home } });
    const alphaStore = storeOf("alpha-factory", alphaFactory);
    const betaStore = storeOf("beta-factory", betaFactory);
    try {
      expect(alphaStore.paths.stateDb).not.toBe(betaStore.paths.stateDb);
      expect(alphaStore.listTasks().map((t) => t.id)).toEqual([alphaTask]);
      expect(betaStore.listTasks().map((t) => t.id)).toEqual([betaTask]);
      expect(alphaStore.getGate(betaGate)).toBeUndefined();
      expect(betaStore.getGate(alphaGate)).toBeUndefined();
      expect(
        alphaStore
          .listSessions()
          .every((s) => s.sessionKey.startsWith(`${alphaTask}:`)),
      ).toBe(true);
      expect(
        betaStore
          .listSessions()
          .every((s) => s.sessionKey.startsWith(`${betaTask}:`)),
      ).toBe(true);
      expect(betaStore.listSessions()).toHaveLength(1);
    } finally {
      alphaStore.close();
      betaStore.close();
    }

    // Task ids are found across factories: show and log work without --factory.
    expect((await cli(["log", betaTask], opts)).out).toContain(
      "gate ship opened",
    );
    // From neither checkout nor factory, `tasks` lists both factories.
    const all = await cli(["tasks"], { ...opts, cwd: home });
    // The ticket column is between the id and the status, and both tasks have no key.
    expect(all.out).toMatch(
      new RegExp(`${alphaTask} +completed {5}alpha-factory`),
    );
    expect(all.out).toMatch(
      new RegExp(`${betaTask} +waiting_gate {2}beta-factory`),
    );
    // --factory narrows it.
    const onlyBeta = await cli(
      ["tasks", "--factory", "beta-factory", "--json"],
      opts,
    );
    expect(parseJson(idsSchema, onlyBeta.out).map((t) => t.id)).toEqual([
      betaTask,
    ]);
    expect(
      existsSync(join(alphaRepo, "change.txt")) ||
        existsSync(join(betaRepo, "change.txt")),
    ).toBe(false);
  });
});
