// Builds one page of the control room from its package into `dist/`, for `build-ui-app.mjs` (`ui/`)
// and `build-app.mjs` (`app/`). `npm run build` runs both, and so does `prepare`: a package
// installed from git is built in a fresh clone where only the root's dependencies are installed, so
// this installs the page's own (from its lock file) when they are missing. Then it checks what Vite
// wrote against what the page's server accepts and what its Content-Security-Policy allows, and
// fails loudly if anything is off.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Runs npm with `args`: the npm that runs this script when there is one, else the one on PATH. */
function npm(args, fail) {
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

/**
 * Builds the package in `folder` into `out`. `asset` is the server's pattern: every file but
 * index.html must fit it. Gives the built index.html and what ends the build with a message.
 */
export function buildPage({ name, folder, out, asset }) {
  const fail = (message) => {
    process.stderr.write(`${name}: ${message}\n`);
    process.exit(1);
  };
  const source = join(root, folder);
  if (!existsSync(join(source, "node_modules", "vite", "package.json"))) {
    process.stdout.write(`${name}: installing ${folder}/'s dependencies\n`);
    // Dev dependencies included: Vite is what builds the page.
    npm(
      [
        "ci",
        "--prefix",
        source,
        "--include=dev",
        "--no-audit",
        "--no-fund",
        "--ignore-scripts",
      ],
      fail,
    );
  }
  npm(
    [
      "run",
      "build",
      "--prefix",
      source,
      "--",
      "--outDir",
      out,
      "--emptyOutDir",
    ],
    fail,
  );

  const index = join(out, "index.html");
  if (!existsSync(index)) fail(`no index.html in ${relative(root, out)}`);
  for (const file of files(out)) {
    const path = `/${relative(out, file).split(sep).join("/")}`;
    if (path !== "/index.html" && !asset.test(path))
      fail(
        `${path} is a name the server refuses; see ${folder}/vite.config.ts`,
      );
  }
  const html = readFileSync(index, "utf8");
  if (/<style\b|\sstyle=/i.test(html)) fail("index.html has an inline style");
  for (const tag of html.match(/<script\b[^>]*>/gi) ?? []) {
    if (!/\ssrc="\/[^"]+"/.test(tag))
      fail(`index.html has an inline script: ${tag}`);
  }
  return { html, fail };
}
