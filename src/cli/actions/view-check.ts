/** The work of `ofs view check`; `src/cli/commands/view.ts` declares the command. */
import { readFileSync } from "node:fs";
import {
  type CheckedView,
  checkView,
  COMPONENT_SET,
  componentsOf,
} from "../../app/view.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

function checkText(text: string): CheckedView {
  let given: unknown;
  try {
    given = JSON.parse(text);
  } catch (error) {
    const message = `is not JSON: ${messageOf(error)}`;
    return { ok: false, problems: [{ path: "the view", message }] };
  }
  return checkView(given);
}

function linesOf(file: string, checked: CheckedView): string[] {
  if (!checked.ok)
    return [
      `refused: ${file}`,
      ...checked.problems.map(({ path, message }) => `  ${path}: ${message}`),
    ];
  const count = componentsOf(checked.view.body).length;
  return [
    `valid: ${checked.view.id} (${count} ${count === 1 ? "component" : "components"})`,
    ...checked.missing.map(
      ({ path, name }) =>
        `  ${path}: version ${COMPONENT_SET} of the set has no component "${name}"; a line that says so is drawn in its place`,
    ),
  ];
}

/** Exit 0 for a view that is drawn, 1 for one that is refused, 2 for a file that cannot be read. */
export function viewCheckAction(
  { io, setExitCode }: CliContext,
  file: string,
  opts: { json?: boolean },
): void {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    io.stderr(`error: cannot read the view: ${messageOf(error)}\n`);
    setExitCode(EXIT.usage);
    return;
  }
  const checked = checkText(text);
  const result = {
    valid: checked.ok,
    problems: checked.ok ? [] : checked.problems,
    missing: checked.ok ? checked.missing : [],
  };
  io.stdout(
    opts.json
      ? `${JSON.stringify(result, null, 2)}\n`
      : `${linesOf(file, checked).join("\n")}\n`,
  );
  setExitCode(checked.ok ? EXIT.ok : EXIT.failed);
}
