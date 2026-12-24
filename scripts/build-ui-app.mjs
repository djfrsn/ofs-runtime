// Builds the classic page (`ui/`) into dist/ui/app, where `ofs ui --classic` serves it from
// (`build-page.mjs`), and checks that a person's own theme can win over the page's styles.
import { join, relative } from "node:path";
import { buildPage, root } from "./build-page.mjs";

const out = join(root, "dist", "ui", "app");
const { html, fail } = buildPage({
  name: "build-ui-app",
  folder: "ui",
  out,
  // The asset pattern of `src/ui/server/server.ts`.
  asset: /^\/(?:[a-z0-9-]+\/){0,3}[a-z0-9-]+\.(?:js|css|svg)$/,
});
const page = html.search(/<link rel="stylesheet"[^>]* href="\/assets\//);
const theme = html.indexOf('<link rel="stylesheet" href="/theme.css">');
if (page === -1 || theme < page)
  fail("index.html must link /theme.css after the page's own stylesheet");
process.stdout.write(`build-ui-app: built ${relative(root, out)}\n`);
