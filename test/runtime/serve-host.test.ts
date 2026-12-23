/**
 * `ofs start --serve --host`: a server that other machines could reach is refused before anything
 * is opened unless access control is configured, and with it answers only to the access token,
 * which is made here at run time and must be kept nowhere.
 */
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { http } from "../ui/helpers.js";
import { cli, fakeDrivers, useTemp } from "./helpers.js";
import { interrupt, listening, queued, start } from "./serve-helpers.js";

const temp = useTemp();
const ACCESS_DIGEST = "OFS_ACCESS_TOKEN_SHA256";
const token = randomBytes(32).toString("hex");
const digest = createHash("sha256").update(token).digest("hex");

const SECOND_LOOPBACK = "127.0.0.2";
const hasSecondLoopback = await new Promise<boolean>((done) => {
  const probe = createServer();
  probe.once("error", () => done(false));
  probe.listen(0, SECOND_LOOPBACK, () => probe.close(() => done(true)));
});

/** Every file under `dir`, as text. */
function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory()
      ? filesUnder(path)
      : [readFileSync(path, "latin1")];
  });
}

describe("ofs start --serve --host: a server other machines reach", () => {
  it("refuses to start open, before anything is opened", async () => {
    for (const host of ["192.0.2.10", "10.1.2.3", "ofs.example", "fd00::5"]) {
      for (const value of [undefined, "", "  "]) {
        const home = temp("home");
        const refused = await cli(
          ["start", "--serve", "--port", "0", "--host", host],
          { home, env: { [ACCESS_DIGEST]: value } },
        );
        expect(refused.code, host).toBe(2);
        expect(refused.err).toBe(
          `error: --host ${host}: a control room that other machines can reach does not start without access control; set ${ACCESS_DIGEST} to the SHA-256 of an access token (docs/ui.md, "One process, and a hosted one")\n`,
        );
        expect(refused.out).toBe("");
        expect(readdirSync(home)).toEqual([]);
      }
    }
  });

  it("refuses every address at once, and a digest that is none, the same way", async () => {
    const home = temp("home");
    for (const host of ["0.0.0.0", "::"]) {
      const refused = await cli(["start", "--serve", "--host", host], {
        home,
        env: { [ACCESS_DIGEST]: digest },
      });
      expect(refused.code, host).toBe(2);
      expect(refused.err).toContain(
        `--host ${host}: name the one address or host name`,
      );
    }
    // The token itself where its digest belongs: refused, and not repeated.
    const mistaken = await cli(["start", "--serve", "--host", "192.0.2.10"], {
      home,
      env: { [ACCESS_DIGEST]: token.slice(0, 50) },
    });
    expect(mistaken.code).toBe(2);
    expect(mistaken.err).toContain(`${ACCESS_DIGEST} must be the SHA-256`);
    expect(mistaken.err + mistaken.out).not.toContain(token.slice(0, 50));
    expect(readdirSync(home)).toEqual([]);
  });

  it("ofs restart refuses the same while the old runner still runs", async () => {
    const home = temp("home");
    const old = start([], home);
    await old.said(/runner started/);
    const refused = await cli(["restart", "--serve", "--host", "192.0.2.10"], {
      home,
    });
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("does not start without access control");
    expect(old.out).not.toContain("runner stopped");
  });

  it("stays on loopback for this machine's own names, with no token asked", async () => {
    const home = temp("home");
    const started = start(
      ["--serve", "--port", "0", "--host", "localhost"],
      home,
    );
    const port = await started.port();
    expect((await http(port, "/api/overview")).status).toBe(200);
    expect(started.out).not.toContain("access token");
  });

  it("with the digest set, answers only with the token, and keeps the token nowhere", async () => {
    const { home, task } = await queued();
    const started = start(["--serve", "--port", "0"], home, {
      env: { [ACCESS_DIGEST]: digest },
      driverFactory: fakeDrivers().factory,
    });
    const port = await started.port();
    expect(started.out).toContain("(answers only with the access token)");
    expect((await http(port, "/api/overview")).status).toBe(401);
    const known = await http(port, "/api/overview", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(known.status).toBe(200);
    // The runner has worked with the variable set: a task ran to its gate.
    await started.said(new RegExp(`${task} waiting_gate`));
    expect(await interrupt(started)).toBe(0);
    expect(started.out + started.err).not.toContain(token);
    expect(filesUnder(home).some((text) => text.includes(token))).toBe(false);
  });

  // An address that is not one of this machine's own names and still needs no network: Linux and
  // Windows have the whole of 127.0.0.0/8, macOS has 127.0.0.1 alone and skips this.
  it.skipIf(!hasSecondLoopback)(
    "starts on another address with the digest set, and answers only there, to the token",
    async () => {
      const host = SECOND_LOOPBACK;
      const home = temp("home");
      const started = start(["--serve", "--port", "0", "--host", host], home, {
        env: { [ACCESS_DIGEST]: digest },
      });
      const port = await started.port();
      expect(started.out).toContain(
        `control room: http://${host}:${port}/ (answers only with the access token)`,
      );
      const at = { address: host, host: `${host}:${port}` };
      expect((await http(port, "/api/overview", at)).status).toBe(401);
      expect(
        (
          await http(port, "/api/overview", {
            ...at,
            headers: { Authorization: `Bearer ${token}` },
          })
        ).status,
      ).toBe(200);
      // Not on loopback as well.
      expect(await listening(port)).toBe(false);
    },
  );
});
