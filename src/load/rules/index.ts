/**
 * Cross-file invariants of SPEC §4–5 that can be checked before shared components are
 * resolved. Each document-level rule runs only on schema-valid documents, so one mistake
 * does not cascade. Stage-reference checks live in `checkEffective` (post-expansion).
 */
import type { Diagnostic } from "../../model/types.js";
import type { FactoryTree } from "../loader.js";
import { checkAutomation } from "./automations.js";
import { checkSuite, checkSuiteNames } from "./benchmarks.js";
import type { RuleContext } from "./context.js";
import { checkHooks } from "./hooks.js";
import {
  checkFactoryRepositories,
  checkRequiredRepos,
  type RepoIndex,
  repoIndex,
} from "./repos.js";
import { checkScorer, checkScorerNames } from "./scorers.js";
import { checkWebhook } from "./webhooks.js";
import {
  checkFactoryRunners,
  checkRunnerRef,
  checkSpawnableBy,
} from "./workers.js";
import { isObject } from "../json.js";

export function checkInvariants(
  tree: FactoryTree,
  invalidFiles: ReadonlySet<string>,
): Diagnostic[] {
  const isValid = (file: string): boolean => !invalidFiles.has(file);
  const factoryDoc =
    tree.factory && isValid(tree.factory.file) ? tree.factory : undefined;
  const ctx: RuleContext = {
    tree,
    hasBlueprint: tree.factory?.data["blueprint"] !== undefined,
    isValid,
  };
  if (factoryDoc) ctx.factory = factoryDoc.data;
  const repos: RepoIndex | undefined = factoryDoc
    ? repoIndex(factoryDoc.data)
    : undefined;
  const out: Diagnostic[] = [];

  if (factoryDoc) {
    const { file, data } = factoryDoc;
    out.push(...checkFactoryRepositories(data, file));
    out.push(...checkHooks(data["hooks"], "/hooks", file, repos));
    if (isObject(data["workerDefaults"]))
      out.push(
        ...checkHooks(
          data["workerDefaults"]["hooks"],
          "/workerDefaults/hooks",
          file,
          repos,
        ),
      );
    out.push(...checkFactoryRunners(data, file, ctx));
  }

  for (const worker of Object.values(tree.workers)) {
    if (!isValid(worker.file)) continue;
    out.push(...checkSpawnableBy(worker.data, worker.file, ctx));
    out.push(
      ...checkRunnerRef(worker.data["runner"], worker.file, "/runner", ctx),
    );
    out.push(...checkHooks(worker.data["hooks"], "/hooks", worker.file, repos));
    if (repos) out.push(...checkRequiredRepos(worker.data, repos, worker.file));
  }

  for (const automation of Object.values(tree.automations)) {
    if (!isValid(automation.file)) continue;
    out.push(...checkAutomation(automation.data, automation.file, ctx));
    out.push(
      ...checkRunnerRef(
        automation.data["runner"],
        automation.file,
        "/runner",
        ctx,
      ),
    );
    if (repos)
      out.push(...checkRequiredRepos(automation.data, repos, automation.file));
  }

  for (const webhook of Object.values(tree.webhooks)) {
    if (isValid(webhook.file))
      out.push(...checkWebhook(webhook.data, webhook.file));
  }

  const scorers = Object.values(tree.scorers).filter((s) => isValid(s.file));
  for (const scorer of scorers) {
    out.push(...checkScorer(scorer, ctx));
    out.push(
      ...checkRunnerRef(scorer.data["runner"], scorer.file, "/runner", ctx),
    );
  }
  out.push(...checkScorerNames(scorers));

  const suites = Object.values(tree.benchmarks).filter((b) =>
    isValid(b.suite.file),
  );
  for (const suite of suites) {
    out.push(...checkSuite(suite.slug, suite.suite, ctx));
    const scorer = suite.suite.data["correctnessScorer"];
    if (isObject(scorer))
      out.push(
        ...checkRunnerRef(
          scorer["runner"],
          suite.suite.file,
          "/correctnessScorer/runner",
          ctx,
        ),
      );
  }
  out.push(...checkSuiteNames(suites.map((s) => s.suite)));
  return out;
}
