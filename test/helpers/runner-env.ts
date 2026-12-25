/**
 * The variables the runtime gives a command it runs. A check of a factory may be this suite, and
 * then they are in the environment of every test: `OFS_HOME` is the home of the runner at work,
 * and a test that forgets to set its own would write there. `no-default-home.ts` removes them
 * before every test file.
 *
 * Written out so that the setup loads no runtime module; `test/runner-env.test.ts` fails when the
 * runtime names a variable that is neither here nor among those it only reads.
 */
export const RUNNER_VARIABLES: readonly string[] = [
  "OFS_HOME",
  "OFS_TASK_ID",
  "OFS_STAGE",
  "OFS_TASK_BRANCH",
  "OFS_TASK_BASE",
  "OFS_TASK_STATUS",
  "OFS_TASK_REASON",
  "OFS_TASK_PULL_REQUEST",
  "OFS_OUTPUTS_FILE",
  "OFS_SCRATCH",
  "OFS_VISIT_STARTED_AT",
  "OFS_STAGE_TIMEOUT_SECONDS",
  "OFS_UNITS",
  "OFS_ARTIFACT",
  "OFS_EVIDENCE_DIR",
  "OFS_PROOF_COMMIT",
  "OFS_PROOF_CRITERION",
  "OFS_VIEWPORT_HEIGHT",
  "OFS_VIEWPORT_WIDTH",
  "OFS_BENCH_TASK",
  "OFS_CLAIMANT",
  "OFS_CLAIM_ACTION",
  "OFS_CLAIM_LEASE_SECONDS",
  "OFS_ITEM_BRANCH",
  "OFS_ITEM_KEY",
  "OFS_ITEM_TICKET",
  "GIT_OPTIONAL_LOCKS",
];

/** Removes them from `env`. */
export function clearRunnerVariables(env: NodeJS.ProcessEnv): void {
  for (const name of RUNNER_VARIABLES) delete env[name];
}
