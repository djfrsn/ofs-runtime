/**
 * The checks of `GET /api/doctor?probe=1` that open a session with each agent: only when they are
 * asked for, never for another site's page, kept for a short time, and without a folder or a
 * credential. The agents are those of `doctor-home.ts`, and there is no `gh`: the cases with one
 * are in `doctor-probes-gh.test.ts`.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cli, useTemp } from "../runtime/helpers.js";
import { KEY, machine, SECRET, serveHome } from "./doctor-home.js";
import { http } from "./helpers.js";

const temp = useTemp();

describe("the probes of GET /api/doctor", () => {
  it("open a session with each agent only for ?probe=1, and neither answer stands in for the other", async () => {
    const { home, sessions, withoutGh } = await machine(temp);
    const { ask } = await serveHome(home, withoutGh);
    const plain = await ask();
    expect(plain.check("sign-in").message).toBe("not checked (no ?probe=1)");
    await ask("?probe=0");
    expect(readdirSync(sessions)).toEqual([]);

    const probed = await ask("?probe=1");
    expect(probed.answer.probed).toBe(true);
    expect(probed.check("sign-in mock")).toMatchObject({
      state: "ok",
      message:
        "the sign-in is there, as far as opening a session shows (2 models offered), and was not tried with a model: whether it has expired is not known, and an expired one can look the same",
    });
    expect(probed.check("sign-in refuses").state).toBe("warn");
    expect(readdirSync(sessions)).toHaveLength(1);
    expect((await ask()).answer).toMatchObject({
      probed: false,
      checks: plain.answer.checks,
    });
  });

  it("are refused to the page of another site, which starts no agent", async () => {
    const { home, sessions, withoutGh } = await machine(temp);
    const { port } = await serveHome(home, withoutGh);
    const from = (site: string, path: string) =>
      http(port, path, { headers: { "Sec-Fetch-Site": site } });
    expect((await from("cross-site", "/api/doctor?probe=1")).status).toBe(403);
    expect(readdirSync(sessions)).toEqual([]);
    expect((await from("cross-site", "/api/doctor")).status).toBe(200);
    expect((await from("same-origin", "/api/doctor?probe=1")).status).toBe(200);
  });
});

describe("how long the checks of GET /api/doctor are kept", () => {
  it("makes them once for requests close together, and again after the time is over", async () => {
    const { home, sessions, withoutGh } = await machine(temp);
    const { ask, clock } = await serveHome(home, withoutGh);
    const [first, beside] = await Promise.all([
      ask("?probe=1"),
      ask("?probe=1"),
    ]);
    clock.now += 29_000;
    const later = await ask("?probe=1");
    expect(readdirSync(sessions)).toHaveLength(1);
    for (const one of [beside, later])
      expect(one.answer.checkedAt).toBe(first.answer.checkedAt);
    // The rest of the answer is of now.
    expect(later.answer.now).not.toBe(first.answer.now);
    clock.now += 2_000;
    expect((await ask("?probe=1")).answer.checkedAt).not.toBe(
      first.answer.checkedAt,
    );
    expect(readdirSync(sessions)).toHaveLength(2);
  });
});

describe("what the checks of GET /api/doctor do not hold", () => {
  it("name no folder and no credential, though the doctor's lines and an agent's error do", async () => {
    const { home, dir, withoutGh } = await machine(temp);
    const { ask } = await serveHome(home, withoutGh);
    const command = await cli(["doctor"], { home, env: withoutGh });
    // What must not be there is in what the command prints.
    expect(command.out).toContain(dir);
    expect(command.out).toContain(SECRET);
    expect(readFileSync(join(home, ".env"), "utf8")).toContain(KEY);
    for (const query of ["", "?probe=1"]) {
      const { body, answer } = await ask(query);
      for (const hidden of [dir, "of a person", SECRET, KEY])
        expect(body, query).not.toContain(hidden);
      // Nor what is left of a path whose start was taken out: `<path>/x`.
      for (const { name, message, fix = "" } of answer.checks)
        for (const text of [name, message, fix])
          expect(text).not.toMatch(
            /(?:^|[\s'"=(>])(?:[\\/][A-Za-z_.]|~[\\/]|[A-Za-z]:[\\/])/,
          );
    }
    const refused = (await ask("?probe=1")).check("sign-in refuses");
    expect(refused.message).toContain("cannot use <credential> from <path>");
  });
});
