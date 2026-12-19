// Builds the control room's new page (`ui/`) into dist/ui/app, where `ofs ui` serves it from.
// `npm run build` runs it, and so does `prepare`: a package installed from git is built in a fresh
// clone where only the root's dependencies are installed, so this installs `ui/`'s own (from its
// lock file) when they are missing. Then it checks what Vite wrote against what the server
// accepts and what the page's Content-Security-Policy allows, and fails loudly if anything is off.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ui = join(root, "ui");
const out = join(root, "dist", "ui", "app");

/** The asset pattern of `src/ui/server/server.ts`: every file but index.html must fit it. */
const ASSET = /^\/(?:[a-z0-9-]+\/){0,3}[a-z0-9-]+\.(?:js|css|svg)$/;

function fail(message) {
  process.stderr.write(`build-ui-app: ${message}\n`);
  process.exit(1);
}

/** Runs npm with `args`: the npm that runs this script when there is one, else the one on PATH. */
function npm(args) {
  const cli = process.env.npm_execpath;
  const result =
    cli === undefined || cli === ""
      ? spawnSync("npm", args, {
          stdio: "inherit",
          shell: process.platform === "win32",
        })
      : spawnSync(process.execPath, [cli, ...args], { stdio: "inherit" });
  if (result.error !== undefined)
    fail(`npm ${args.join(" ")}: ${result.error.message}`);
  if (result.status !== 0)
    fail(`npm ${args.join(" ")} exited with ${result.status ?? result.signal}`);
}

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

if (!existsSync(join(ui, "node_modules", "vite", "package.json"))) {
  process.stdout.write("build-ui-app: installing ui/'s dependencies\n");
  // Dev dependencies included: Vite and Tailwind are what builds the page.
  npm([
    "ci",
    "--prefix",
    ui,
    "--include=dev",
    "--no-audit",
    "--no-fund",
    "--ignore-scripts",
  ]);
}
npm(["run", "build", "--prefix", ui, "--", "--outDir", out, "--emptyOutDir"]);

const index = join(out, "index.html");
if (!existsSync(index)) fail(`no index.html in ${relative(root, out)}`);
for (const file of files(out)) {
  const path = `/${relative(out, file).split(sep).join("/")}`;
  if (path !== "/index.html" && !ASSET.test(path))
    fail(`${path} is a name the server refuses; see ui/vite.config.ts`);
}
const html = readFileSync(index, "utf8");
if (/<style\b|\sstyle=/i.test(html)) fail("index.html has an inline style");
for (const tag of html.match(/<script\b[^>]*>/gi) ?? []) {
  if (!/\ssrc="\/[^"]+"/.test(tag))
    fail(`index.html has an inline script: ${tag}`);
}
const page = html.search(/<link rel="stylesheet"[^>]* href="\/assets\//);
const theme = html.indexOf('<link rel="stylesheet" href="/theme.css">');
if (page === -1 || theme < page)
  fail("index.html must link /theme.css after the page's own stylesheet");
process.stdout.write(`build-ui-app: built ${relative(root, out)}\n`);
