// @module-tag ordinary
import { expect, test } from "vitest";
import { actionWords } from "./action-words.ts";

const doing = (kind: string, what: string) => actionWords({ kind, what }).doing;

test.each([
  ["npx vitest run test/index.test.ts", "Running tests"],
  ["cd /work/shop && npm test -- --run", "Running tests"],
  ["ofs exec -- npx vitest run test/a.test.ts", "Running tests"],
  ["node --test src/a.test.js", "Running tests"],
  ["npm --prefix app run typecheck", "Running the type checker"],
  ["npx tsc -p tsconfig.json --noEmit", "Running the type checker"],
  ["CI=1 npm run lint", "Running the linter"],
  ["npx biome format --write src", "Running the formatter"],
  ["npm run build", "Running the build"],
  ["npm ci", "Running an install"],
  ["npm ci --no-audit --no-fund", "Running an install"],
  ["pip install requests", "Running an install"],
  ["pnpm -r test", "Running tests"],
  ["node -r ts-node/register node_modules/.bin/mocha", "Running tests"],
  ["npx playwright test", "Running tests"],
  ["npm --prefix test run build:app", "Running the build"],
  ["node scripts/build.mjs --watch", "Running the build"],
  ["cargo +nightly clippy", "Running the linter"],
  ["ruff format .", "Running the formatter"],
  ["npx playwright install", "Running an install"],
  // The arguments of a tool are no tools: none of these runs a test.
  ["npx prettier --write test/ui/doing.test.ts", "Running the formatter"],
  ["npx biome check --write app/src/data/doing.test.ts", "Running biome"],
  ["npx oxlint test/ui", "Running the linter"],
  ["npx tsc --noEmit -p test/tsconfig.json", "Running the type checker"],
  ["npx eslint test", "Running the linter"],
  ["npx tsx scripts/seed.ts test build", "Running npx"],
  ["node src/a.test.js", "Running node"],
  ["mkdir -p test build", "Running mkdir"],
  ["sed -i '' s/a/b/ src/a.ts", "Editing files"],
  ["sed -n 1,9p src/a.ts", "Reading files"],
  ["cat > src/a.ts", "Editing files"],
  // What it looks for is no program: these start no test.
  ['rg -n "vitest" test | head', "Searching files"],
  ["cat test/a.test.ts", "Reading files"],
  ["git status --short", "Running git status"],
  ["git -C sub log", "Running git"],
  ["/usr/local/bin/terraform plan", "Running terraform"],
  ['"$TOOL" go', "Running a command"],
  ["", "Running a command"],
])("the command %s is said as %s", (line, words) => {
  expect(doing("execute", line)).toBe(words);
});

test.each([
  ["read", "Read src/data/reads.ts (1 - 5)", "Reading reads.ts"],
  ["read", "something else", "Reading a file"],
  ["edit", "Edit src/data/reads.ts", "Editing reads.ts"],
  ["search", "grep", "Searching files"],
  ["fetch", "https://example.com", "Reading a web page"],
  ["think", "Plan", "Thinking"],
  ["delete", "x", "Deleting a file"],
  ["move", "x", "Moving a file"],
  ["other", "x", "Using a tool"],
])("a call of the kind %s, %s, is said as %s", (kind, what, words) => {
  expect(doing(kind, what)).toBe(words);
});

test("once it has ended it is said as done", () => {
  expect(actionWords({ kind: "execute", what: "npm test" }).did).toBe(
    "ran tests",
  );
  expect(actionWords({ kind: "edit", what: "Edit a/b.ts" }).did).toBe(
    "edited b.ts",
  );
});
