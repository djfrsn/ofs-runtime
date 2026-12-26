/** `ofs resolve <dir> --review-rules <file>`: the default rules of a review as a file to edit. */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { insideRoot } from "../../resolve/prompt-file.js";
import { defaultRulesText } from "../../review/rules.js";
import type { CliContext } from "../context.js";

/** Why the file is not written, or undefined. */
function refusal(dir: string, name: string | undefined): string | undefined {
  if (!existsSync(join(dir, "factory.yaml")))
    return `${dir} holds no factory.yaml: name the factory's folder`;
  if (name === undefined)
    return "--review-rules takes a path inside the factory's folder";
  // A second run must not take back what was edited since the first.
  if (existsSync(join(dir, name)))
    return `${name} is there already and was left as it is: name another file`;
  return undefined;
}

export function writeReviewRules(
  { io, setExitCode }: CliContext,
  dir: string,
  path: string,
): void {
  const name = insideRoot(path);
  const refused = refusal(dir, name);
  if (name === undefined || refused !== undefined) {
    io.stderr(`${refused}\n`);
    setExitCode(2);
    return;
  }
  const file = join(dir, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, defaultRulesText(), { flag: "wx" });
  io.stdout(
    `wrote the default review rules to ${name}\nTo review by it, name it on the review stage in factory.yaml:\n\n  x-ofs:\n    review: { rules: ${name} }\n`,
  );
}
