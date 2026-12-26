/**
 * The tests that hold the whole repository to a rule, rather than one part of it to its behaviour.
 * Two changes that each pass can break such a rule together (one adds a kind of event, the other
 * the test that every kind has words), so the delivery's quick check runs these after main was
 * merged into the branch (quality/delivery-check.ts).
 *
 * WRITING ONE? Add its path to `REPOSITORY_RULES`, with what it holds. A test that `looksLikeARule`
 * and stands in neither list below fails `test/quality/repository-rules.test.ts`. One that lists
 * files through a helper, or none, is not noticed: add it all the same.
 */
import type { Package } from "./moved-tests.ts";

/** Each test by its path from the repository's root, with the rule it holds. */
export const REPOSITORY_RULES = {
  "app/src/data/keys.test.ts": "no two files of the page share a read's key",
  "app/src/kit/tooltip-words.test.ts":
    "every tooltip of the page is two plain sentences at the most",
  "app/src/kit/values.test.ts": "every value of the page is a token",
  "app/src/page-source.test.ts": "the page loads nothing from elsewhere",
  "app/src/pages/registry.test.tsx": "each folder is a page, listed nowhere",
  "app/src/styles/motion-rules.test.ts":
    "every move of the page is timed by a duration token",
  "app/src/workbench/browser-lists.test.ts":
    "the browser suite's lists name every state of the workbench",
  "test/app/server.test.ts": "one module of the page's server knows the stores",
  "test/cli/packed.test.ts": "the package imports only what it declares",
  "test/cli/startup.test.ts": "which areas of src/ each command loads",
  "test/docs.test.ts": "the documents' links, titles and lists",
  "test/docs-history.test.ts": "the history is indexed and mentions lead there",
  "test/guarantees/docs.test.ts": "what guarantees/ imports and its document",
  "test/hermetic-env.test.ts": "no test reads an agent's marker",
  "test/improve/imports.test.ts": "what src/improve may import",
  "test/load/schemas.test.ts": "every schema shipped here is a valid one",
  "test/mcp/imports.test.ts": "what the MCP server may import",
  "test/mcp/plugin.test.ts": "the plugin's files agree with the server",
  "test/plugins/pull-request-outcomes-apart.test.ts":
    "src/ knows nothing of the example plugin, which imports the SDK only",
  "test/published/project.test.ts": "who imports src/published; its document",
  "test/quality/launches.test.ts": "how many programs a task starts",
  "test/quality/projects.test.ts": "every test runs once, on one runner",
  "test/quality/repository-rules.test.ts": "this list is whole",
  "test/quality/setup-action.test.ts": "the setup of a CI job is written once",
  "test/quality/time-ci.test.ts": "CI runs every part of the check",
  "test/quality/walking-tests.test.ts":
    "a browser test that walks the whole workbench says so",
  "test/review/examples.test.ts": "every factory shipped here is valid",
  "test/runner-env.test.ts": "every variable of the runtime is known",
  "test/runtime/docs.test.ts": "every command and setting is documented",
  "test/runtime/human.test.ts": "what src/runtime/api.ts may import",
  "test/runtime/one-harness-defaults.test.ts": "which files name a harness",
  "test/runtime/own-factory-files.test.ts": "this repository's own factory",
  "test/scaffold.test.ts": "the vendored schemas",
  "test/ui/blueprint-layout.test.ts": "every factory here can be drawn",
  "test/ui/event-words.test.ts": "every kind in src/exec/events has words",
  "test/ui/imports.test.ts": "what the control room may import",
  "test/ui/steps-walk.test.ts": "the steps ahead in every factory here",
} satisfies Record<string, string>;

/** Tests that look like one to `looksLikeARule` and are not, each with the reason. */
export const NOT_A_RULE = {
  "test/app/act-automation-file.test.ts": "lists the folders it made itself",
  "test/guarantees/base.test.ts": "lists the folders it made itself",
  "test/guarantees/check.test.ts": "lists the folders it made itself",
  "test/helpers/leftovers.test.ts": "lists the folders it made itself",
  "test/measure/trial-fair.test.ts": "lists the folders it made itself",
  "test/plugins/doctor.test.ts": "lists the folders it made itself",
  "test/quality/checkpoint.test.ts": "of the checkpoint itself",
  "test/quality/clock.test.ts": "of test/numbers alone, and takes 20 seconds",
  "test/quality/delivery-check.test.ts": "of the quick check itself",
  "test/runtime/deploy-factory.test.ts": "copies one example",
  "test/runtime/meets.test.ts": "lists the folders it made itself",
  "test/ui/doctor.test.ts": "lists the folders it made itself",
} satisfies Record<string, string>;

const LISTS_FILES =
  /\breaddir(?:Sync)?\(|\bls-files\b|\bglob(?:Sync)?(?:<[^(]*>)?\(/;
const NAMES_THE_REPOSITORY =
  /\bimport\.meta\.(?:url|dirname|filename|glob)\b|\bprocess\.cwd\(\)|["'`](?:src|test|docs|examples)["'`]/;

/** Whether a test's text lists files and names a folder of the repository. */
export function looksLikeARule(text: string): boolean {
  return LISTS_FILES.test(text) && NAMES_THE_REPOSITORY.test(text);
}

/** The tests of the list that the suite of `name` runs, as that package names them. */
export function rulesOf(name: Package): string[] {
  const files = Object.keys(REPOSITORY_RULES);
  return name === "."
    ? files.filter((file) => file.startsWith("test/"))
    : files
        .filter((file) => file.startsWith(`${name}/`))
        .map((file) => file.slice(name.length + 1));
}
