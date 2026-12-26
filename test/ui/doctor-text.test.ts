// @module-tag protection
/**
 * What is taken out of a line of `ofs doctor` before `GET /api/doctor` sends it: credentials by
 * their name or form, and paths to their end, known to this machine or not.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../../src/registry/config.js";
import { cleaner } from "../../src/ui/server/doctor-text.js";

const HOME = homedir();

describe("the lines of GET /api/doctor", () => {
  it("are cleared of what is a credential by its name or its shape", () => {
    const config = defaultConfig();
    config.identities = { bot: { source: "env", name: "BOT_LOGIN" } };
    const env = { BOT_LOGIN: "of-an-identity", DB_PASSWORD: "of-the-shell" };
    const clean = cleaner("/srv/state home", config, env);
    const token = ["ghs", "0123456789abcdefghij"].join("_");
    expect(clean("of-an-identity, of-the-shell")).toBe(
      "<credential>, <credential>",
    );
    expect(clean(`with ${token} or Bearer abc.def`)).toBe(
      "with <credential> or <credential>",
    );
    expect(clean("at https://me:pw@example.com/a?t=secret now")).toBe(
      "at https://example.com/a now",
    );
    expect(clean("write it in /srv/state home/.env")).toBe(
      "write it in $OFS_HOME/.env",
    );
    expect(clean("served at http://127.0.0.1:4400/")).toBe(
      "served at http://127.0.0.1:4400/",
    );
  });

  it("are cleared of every folder of the config, each time one is named", () => {
    const config = defaultConfig();
    config.checkouts = {
      "acme-test/web": "/srv/a checkout",
      "acme-test/api": "/srv/a checkout two",
    };
    const clean = cleaner("/srv/state home", config, {});
    expect(clean("/srv/a checkout two/x is, /srv/a checkout is")).toBe(
      "<path> is, <path> is",
    );
    // The same cleaner again: nothing of the line before is kept.
    expect(clean("no /srv/a checkout, no /srv/a checkout two")).toBe(
      "no <path>, no <path>",
    );
    expect(clean("/srv/a checkout two is gone")).toBe("<path> is gone");
  });

  it.each([
    // Under a folder this machine is known to have.
    [`${HOME}/.local/bin/gh, signed in`, "<path>, signed in"],
    [`in ${HOME}/x or C:\\Users\\me`, "in <path> or <path>"],
    [`no ${HOME}/My Work/a b/c.json: gone`, "no <path>: gone"],
    [`${HOME} is gone. Sign in to it`, "<path> is gone. Sign in to it"],
    [`${HOME}/a. Sign in to it`, "<path>. Sign in to it"],
    [`${HOME}2/x and ${HOME}.old/x`, "<path> and <path>"],
    ["/srv/a checkout is no work tree", "<path> is no work tree"],
    ["/srv/a checkout/sub dir/x is", "<path> is"],
    ["/srv/state home/a and /srv/state home2/b", "$OFS_HOME/a and <path>"],
    // Known by its form alone.
    ["C:\\Program Files\\GitHub CLI\\gh.exe, signed in", "<path>, signed in"],
    ["C:\\Program Files (x86)\\GitHub CLI\\gh.exe is", "<path> is"],
    ["\\\\server\\a share\\x failed", "<path> failed"],
    ["/opt/some tools/bin/agent: not found", "<path>: not found"],
    ["open '/opt/some tools/a file.txt' failed", "open '<path>' failed"],
    ["file:///opt/x y/z and ~/a b/c", "file:<path> and <path>"],
    ["/opt/of-the-shell/a b/c is", "<path> is"],
    ["of-the-shell/a b/c is", "<path> is"],
    // No path of this machine.
    ["src/a.ts, ./b/c and acme-test/web", "src/a.ts, ./b/c and acme-test/web"],
    ["one / two, <dir> and **/*.ts", "one / two, <dir> and **/*.ts"],
  ])("hold nothing of a path, to its end: %s", (text, expected) => {
    const config = defaultConfig();
    config.checkouts = { "acme-test/web": "/srv/a checkout" };
    const env = { DB_PASSWORD: "of-the-shell" };
    expect(cleaner("/srv/state home", config, env)(text)).toBe(expected);
  });
});
