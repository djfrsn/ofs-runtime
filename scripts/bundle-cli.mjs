// Bundles the CLI entry into one file: `dist/cli/main.js`, which `bin` points at.
//
// `npm run build` runs `tsc` first (every module of `src` into `dist/`, with its types, for the
// library entry points other code imports: the control room's server, the MCP server, the test
// suite), then this script, which overwrites `dist/cli/main.js` with a bundle of everything the
// CLI reaches *while it registers its commands*: `main.ts`, `program.ts`, every command file in
// `src/cli/commands/` and commander. One file, no import of its own but Node's built-ins.
//
// A **dynamic** import stays a dynamic import of a file in `dist/`: that is what makes a command's
// implementation load only when that command runs (decision D-start-1). Bundling those too
// would put every command's imports back into one file whose top level runs at startup, which is
// the cost this change removes. The plugin below rewrites each such specifier so that it is
// relative to the bundle's own folder (`dist/cli/`) instead of the source file's.
//
// Everything reached only through a dynamic import is therefore external and stays as `tsc` wrote
// it: every command's implementation (`src/cli/actions/`), the runtime, the harness and the
// agent adapter packages, the MCP SDK, `node:sqlite`, zod, Ajv, yaml and semver.
//
// esbuild is the bundler: one dev dependency with no configuration file, it reads TypeScript
// directly (the types are `tsc`'s job, which runs before it), it emits ESM for Node, and its
// resolve hook is what lets a dynamic import stay one (decision D-start-2).
import { build } from "esbuild";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "src");
const entry = join(src, "cli", "main.ts");
// `--outfile <path>`: another build of the whole package (`test/cli/startup.test.ts` builds one
// of its own, so the suite never writes the `dist/` a person uses). Default: the package's own.
const given = process.argv.indexOf("--outfile");
const outfile =
  given === -1
    ? join(root, "dist", "cli", "main.js")
    : resolve(process.argv[given + 1] ?? "");
const outdir = dirname(outfile);
/** The `dist` the bundle sits in: its dynamic imports name files next to it. */
const dist = dirname(outdir);

/** `src/cli/actions/tasks.js` as the bundle must name it: `./actions/tasks.js`. */
function distSpecifier(absolute) {
  const inDist = join(dist, relative(src, absolute));
  const path = relative(outdir, inDist).split(sep).join("/");
  return path.startsWith(".") ? path : `./${path}`;
}

/** Keeps every dynamic import out of the bundle, pointing at the built file in `dist/`. */
const keepDynamicImports = {
  name: "keep-dynamic-imports",
  setup(plugin) {
    plugin.onResolve({ filter: /.*/ }, (args) => {
      if (args.kind !== "dynamic-import") return null;
      // A package (not a relative path) resolves from node_modules at run time, as written.
      if (!args.path.startsWith("."))
        return { path: args.path, external: true };
      const absolute = resolve(args.resolveDir, args.path);
      if (!absolute.startsWith(src + sep)) {
        process.stderr.write(
          `bundle-cli: dynamic import ${args.path} in ${relative(root, args.importer)} leaves src/\n`,
        );
        process.exit(1);
      }
      return { path: distSpecifier(absolute), external: true };
    });
  },
};

const result = await build({
  entryPoints: [entry],
  outfile,
  bundle: true,
  format: "esm",
  platform: "node",
  // The engine this package declares (package.json `engines`).
  target: "node24",
  // A readable stack trace from the bundled entry: the map is written next to it and ships with
  // the package, with the source text in it, so `node --enable-source-maps` names the line of the
  // TypeScript file even where `src/` was never installed (docs/quality.md says what a person
  // sees).
  sourcemap: true,
  sourcesContent: true,
  // Nothing is minified: a stack trace and a `grep` of the shipped file stay readable.
  minify: false,
  metafile: true,
  logLevel: "warning",
  plugins: [keepDynamicImports],
});

const written = Object.keys(result.metafile.outputs).find((o) =>
  o.endsWith(".js"),
);
const inputs = Object.keys(
  result.metafile.outputs[written ?? ""]?.inputs ?? {},
);
process.stdout.write(
  `bundle-cli: built ${relative(root, outfile)} from ${inputs.length} modules\n`,
);
