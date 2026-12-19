/** §5.8 benchmark rules that JSON Schema cannot express (stage existence is post-expansion). */
import type { Diagnostic, LoadedYamlFile } from "../../model/types.js";
import { diag } from "../codes.js";
import { indexedObjects, isString, pointer } from "../json.js";
import type { RuleContext } from "./context.js";

export function checkSuite(
  slug: string,
  suite: LoadedYamlFile,
  ctx: RuleContext,
): Diagnostic[] {
  const { file, data } = suite;
  const out: Diagnostic[] = [];
  if (
    isString(data["worker"]) &&
    !ctx.tree.present.workers.has(data["worker"])
  ) {
    out.push(
      diag(
        "benchmarks/unknown-worker",
        `no worker directory workers/${data["worker"]}/`,
        { file, pointer: "/worker" },
      ),
    );
  }
  if (isString(data["stage"]) && !ctx.hasBlueprint) {
    out.push(
      diag(
        "benchmarks/stage-without-blueprint",
        "targeting a stage requires a blueprint in factory.yaml",
        { file, pointer: "/stage" },
      ),
    );
  }

  // Every listed slug has a task file, and every task file is listed (exactly once: schema uniqueItems).
  const present = ctx.tree.present.tasks.get(slug) ?? new Set<string>();
  const listed = new Set<string>();
  (Array.isArray(data["tasks"]) ? data["tasks"] : []).forEach((task, i) => {
    if (!isString(task)) return;
    listed.add(task);
    if (!present.has(task)) {
      out.push(
        diag(
          "benchmarks/missing-task-file",
          `no task file benchmarks/${slug}/tasks/${task}.yaml`,
          { file, pointer: pointer("/tasks", i) },
        ),
      );
    }
  });
  for (const task of [...present].sort()) {
    if (!listed.has(task)) {
      out.push(
        diag(
          "benchmarks/unlisted-task-file",
          `task file is not listed in benchmarks/${slug}/suite.yaml tasks`,
          { file: `benchmarks/${slug}/tasks/${task}.yaml` },
        ),
      );
    }
  }

  const names = new Map<string, number>();
  for (const [config, i] of indexedObjects(data["configurations"])) {
    const at = pointer("/configurations", i);
    if (isString(config["name"])) {
      const first = names.get(config["name"]);
      if (first !== undefined) {
        out.push(
          diag(
            "benchmarks/duplicate-configuration-name",
            `configuration name ${JSON.stringify(config["name"])} is already used by /configurations/${first}`,
            { file, pointer: pointer(at, "name") },
          ),
        );
      } else {
        names.set(config["name"], i);
      }
    }
    for (const [override, j] of indexedObjects(config["workers"])) {
      if (
        isString(override["worker"]) &&
        !ctx.tree.present.workers.has(override["worker"])
      ) {
        out.push(
          diag(
            "benchmarks/unknown-configuration-worker",
            `no worker directory workers/${override["worker"]}/`,
            { file, pointer: pointer(at, "workers", j, "worker") },
          ),
        );
      }
    }
  }
  return out;
}

/** "A suite manifest MUST declare a unique `name`." */
export function checkSuiteNames(suites: LoadedYamlFile[]): Diagnostic[] {
  const out: Diagnostic[] = [];
  const seen = new Map<string, string>();
  for (const suite of [...suites].sort((a, b) =>
    a.file.localeCompare(b.file),
  )) {
    const name = suite.data["name"];
    if (!isString(name)) continue;
    const first = seen.get(name);
    if (first !== undefined) {
      out.push(
        diag(
          "benchmarks/duplicate-suite-name",
          `suite name ${JSON.stringify(name)} is already used by ${first}`,
          { file: suite.file, pointer: "/name" },
        ),
      );
    } else {
      seen.set(name, suite.file);
    }
  }
  return out;
}
