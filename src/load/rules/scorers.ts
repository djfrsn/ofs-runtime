/** §5.7 scorer rules that JSON Schema cannot express (stage existence is post-expansion). */
import type { Diagnostic, LoadedMarkdownFile } from "../../model/types.js";
import { diag } from "../codes.js";
import { indexedObjects, isString, pointer } from "../json.js";
import type { RuleContext } from "./context.js";

export function checkScorer(
  scorer: LoadedMarkdownFile,
  ctx: RuleContext,
): Diagnostic[] {
  const { file, data } = scorer;
  const out: Diagnostic[] = [];
  if (scorer.body.trim() === "") {
    out.push(
      diag(
        "scorers/empty-rubric",
        "the Markdown body is the rubric and must not be empty",
        { file },
      ),
    );
  }
  if (Array.isArray(data["workers"])) {
    data["workers"].forEach((name, i) => {
      if (isString(name) && !ctx.tree.present.workers.has(name)) {
        out.push(
          diag(
            "scorers/unknown-worker",
            `no worker directory workers/${name}/`,
            { file, pointer: pointer("/workers", i) },
          ),
        );
      }
    });
  }
  if (data["stages"] !== undefined && !ctx.hasBlueprint) {
    out.push(
      diag(
        "scorers/stage-without-blueprint",
        "targeting stages requires a blueprint in factory.yaml",
        { file, pointer: "/stages" },
      ),
    );
  }
  // `x-improve` (docs/improve.md) is this runtime's key outside `x-ofs`, so no schema checks it.
  if (
    data["x-improve"] !== undefined &&
    data["x-improve"] !== true &&
    data["x-improve"] !== false
  ) {
    out.push(
      diag(
        "x-ofs/invalid-x-improve",
        `x-improve must be true or false, got ${JSON.stringify(data["x-improve"])}`,
        { file, pointer: "/x-improve" },
      ),
    );
  }
  const passing =
    typeof data["passingScore"] === "number" ? data["passingScore"] : undefined;
  const labels = indexedObjects(data["labels"]);
  const values = new Map<string, number>();
  for (const [label, i] of labels) {
    if (!isString(label["value"])) continue;
    const first = values.get(label["value"]);
    if (first !== undefined) {
      out.push(
        diag(
          "scorers/duplicate-label",
          `label value ${JSON.stringify(label["value"])} is already used by /labels/${first}`,
          { file, pointer: pointer("/labels", i, "value") },
        ),
      );
    } else {
      values.set(label["value"], i);
    }
  }
  if (passing !== undefined) {
    const scores = labels
      .map(([l]) => l["score"])
      .filter((s): s is number => typeof s === "number");
    if (!scores.some((s) => s >= passing)) {
      out.push(
        diag(
          "scorers/no-passing-label",
          `no label has score >= passingScore (${passing})`,
          { file, pointer: "/labels" },
        ),
      );
    }
    if (!scores.some((s) => s < passing)) {
      out.push(
        diag(
          "scorers/no-failing-label",
          `no label has score < passingScore (${passing})`,
          { file, pointer: "/labels" },
        ),
      );
    }
  }
  return out;
}

/** "`name` MUST be unique across all scorers in the Factory." */
export function checkScorerNames(scorers: LoadedMarkdownFile[]): Diagnostic[] {
  const out: Diagnostic[] = [];
  const seen = new Map<string, string>();
  for (const scorer of scorers.toSorted((a, b) =>
    a.file.localeCompare(b.file),
  )) {
    const name = scorer.data["name"];
    if (!isString(name)) continue;
    const first = seen.get(name);
    if (first !== undefined) {
      out.push(
        diag(
          "scorers/duplicate-name",
          `scorer name ${JSON.stringify(name)} is already used by ${first}`,
          { file: scorer.file, pointer: "/name" },
        ),
      );
    } else {
      seen.set(name, scorer.file);
    }
  }
  return out;
}
