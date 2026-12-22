/** `ofs view check` (docs/cli.md): the exit codes, and what it prints for a person and as JSON. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { runCli } from "../../src/cli/program.js";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();

const fixture = (name: string) =>
  fileURLToPath(
    new URL(`../../app/src/view/fixtures/${name}.view.json`, import.meta.url),
  );

async function check(...args: string[]) {
  let out = "";
  let err = "";
  const code = await runCli(["view", "check", ...args], {
    stdout: (text) => void (out += text),
    stderr: (text) => void (err += text),
  });
  return { code, out, err };
}

it("a valid view: exit 0, its id and how many components it has", async () => {
  expect(await check(fixture("task-quality"))).toEqual({
    code: 0,
    out: "valid: example.qa/task-quality (3 components)\n",
    err: "",
  });
  const { code, out } = await check(fixture("task-quality"), "--json");
  expect(code).toBe(0);
  expect(JSON.parse(out)).toEqual({ valid: true, problems: [], missing: [] });
});

it("a view over a limit: exit 1, with the limit, the value found and the path", async () => {
  const file = fixture("over-rows");
  const message = "over the limit of 200 rows in a table: 201 found";
  expect(await check(file)).toEqual({
    code: 1,
    out: `refused: ${file}\n  body[0].rows: ${message}\n`,
    err: "",
  });
  const { code, out } = await check(file, "--json");
  expect(code).toBe(1);
  expect(JSON.parse(out)).toEqual({
    valid: false,
    problems: [
      {
        path: "body[0].rows",
        message,
        limit: { name: "rows", most: 200, found: 201 },
      },
    ],
    missing: [],
  });
});

it("a view that breaks the schema, and a file that is no JSON: exit 1", async () => {
  const file = join(temp("view"), "bad.view.json");
  writeFileSync(
    file,
    JSON.stringify({
      id: "example.qa/bad",
      attach: "task",
      title: "Bad",
      components: 0,
      body: [{ type: "text", text: "a", style: "color: red" }],
    }),
  );
  const { code, out } = await check(file, "--json");
  expect(code).toBe(1);
  expect(JSON.parse(out)).toMatchObject({
    valid: false,
    problems: [{ path: "body[0].style", message: "is no field of the schema" }],
  });
  writeFileSync(file, "{");
  const broken = await check(file);
  expect(broken.code).toBe(1);
  expect(broken.out).toContain("  the view: is not JSON: ");
});

it("a component the set lacks is said and does not refuse the view", async () => {
  const { code, out } = await check(fixture("unknown-component"));
  expect(code).toBe(0);
  expect(out).toContain(
    'body[1]: version 0 of the set has no component "heatmap"',
  );
});

it("a file that cannot be read: exit 2", async () => {
  const { code, out, err } = await check(join(temp("view"), "none.view.json"));
  expect(code).toBe(2);
  expect(out).toBe("");
  expect(err).toContain("error: cannot read the view: ");
});
