// Copies the control room's static files (HTML, CSS, SVG) from src/ui/web/static to dist/ui/web.
// `npm run build` runs it after tsc compiled the page's TypeScript there (tsconfig.web.json).
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "src", "ui", "web", "static");
const to = join(root, "dist", "ui", "web");
mkdirSync(to, { recursive: true });
for (const name of readdirSync(from)) {
  if (/\.(html|css|svg)$/.test(name))
    copyFileSync(join(from, name), join(to, name));
}
