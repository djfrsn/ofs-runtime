import type { Diagnostic } from "../model/types.js";
import type { FactoryTree } from "./loader.js";
import { type DocumentKind, validateDocument } from "./schemas.js";
import {
  checkAllXOfs,
  checkAutomationXOfs,
  checkBenchmarkSuiteXOfs,
  checkBenchmarkTaskXOfs,
  checkMcpServersXOfs,
  checkScorerXOfs,
  checkWorkerXOfs,
} from "./xofs.js";

export interface SchemaCheckResult {
  diagnostics: Diagnostic[];
  /** Factory-relative paths of documents that failed schema validation. */
  invalidFiles: Set<string>;
}

/** Validates every parsed document of the tree, and every `x-ofs` value in factory.yaml, workers, scorers, benchmark suites and benchmark tasks. */
export function checkSchemas(tree: FactoryTree): SchemaCheckResult {
  const diagnostics: Diagnostic[] = [];
  const invalidFiles = new Set<string>();
  const run = (
    kind: DocumentKind,
    doc: { file: string; data: Parameters<typeof validateDocument>[1] },
  ): void => {
    const found = validateDocument(kind, doc.data, doc.file);
    if (found.length > 0) invalidFiles.add(doc.file);
    diagnostics.push(...found);
  };

  if (tree.factory) {
    run("factory", tree.factory);
    // x-ofs problems do not make the OFS document structurally invalid, so they do not
    // block cross-file checks or the effective factory.
    diagnostics.push(...checkAllXOfs(tree.factory.data, tree.factory.file));
  }
  for (const doc of Object.values(tree.workers)) {
    run("worker", doc);
    diagnostics.push(
      ...checkMcpServersXOfs(doc.data["mcpServers"], doc.file, "/mcpServers"),
      ...checkWorkerXOfs(doc.data, doc.file),
    );
  }
  for (const doc of Object.values(tree.automations)) {
    run("automation", doc);
    diagnostics.push(...checkAutomationXOfs(doc.data, doc.file));
  }
  for (const doc of Object.values(tree.runners)) run("runner", doc);
  for (const doc of Object.values(tree.webhooks)) run("webhook", doc);
  for (const doc of Object.values(tree.scorers)) {
    run("scorer", doc);
    diagnostics.push(...checkScorerXOfs(doc.data, doc.file));
  }
  for (const suite of Object.values(tree.benchmarks)) {
    run("benchmark-suite", suite.suite);
    diagnostics.push(
      ...checkBenchmarkSuiteXOfs(suite.suite.data, suite.suite.file),
    );
    for (const task of Object.values(suite.tasks)) {
      run("benchmark-task", task);
      diagnostics.push(...checkBenchmarkTaskXOfs(task.data, task.file));
    }
  }
  return { diagnostics, invalidFiles };
}
