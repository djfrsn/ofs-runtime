// Builds the new control room's page (`app/`) into dist/app/page, where `ofs ui --next` serves it
// from (`build-page.mjs`), and puts the licenses of the fonts it ships beside it: the Open Font
// License asks that they travel with the fonts. They are outside the page, so nothing serves them.
import { copyFileSync, mkdirSync } from "node:fs";
import { join, relative } from "node:path";
import { buildPage, root } from "./build-page.mjs";

const out = join(root, "dist", "app", "page");
buildPage({
  name: "build-app",
  folder: "app",
  out,
  // The asset pattern of `src/app/server/server.ts`.
  asset: /^\/(?:[a-z0-9-]+\/){0,3}[a-z0-9-]+\.(?:js|css|svg|woff2)$/,
});

const licenses = join(root, "dist", "app", "font-licenses");
mkdirSync(licenses, { recursive: true });
for (const font of ["inter", "jetbrains-mono"])
  copyFileSync(
    join(root, "app", "node_modules", "@fontsource-variable", font, "LICENSE"),
    join(licenses, `${font}.txt`),
  );
process.stdout.write(`build-app: built ${relative(root, out)}\n`);
