/**
 * The tasks of the fixture's first two factories, day by day: what each is, which gate a person
 * answers and how. Human actions go through `runtime/human.ts`.
 */
import { isSimulatedCrash } from "../../exec/errors.js";
import { reply } from "../../exec/fake-agent.js";
import { continueTask, startTask } from "../../runtime/api.js";
import { answerGate, cancelTask, retryTask } from "../../runtime/human.js";
import type { Runtime } from "../../runtime/runtime.js";
import { MARKUP_IMAGE, MARKUP_SCRIPT } from "./manifest.js";
import {
  COST,
  INTERACTIVE,
  NON_INTERACTIVE,
  type Clock,
  type Script,
} from "./script.js";

function findEntry(runtime: Runtime, taskId: string) {
  for (const entry of runtime.factories())
    if (runtime.store(entry).getTask(taskId)) return entry;
  throw new Error(`no task ${taskId}`);
}

/** The runtime the tasks run in, the script and clock it runs on, and every task and gate by role. */
export class FixtureRun {
  readonly tasks: Record<string, string> = {};
  readonly gates: Record<string, string> = {};
  readonly runtime: Runtime;
  readonly script: Script;
  readonly clock: Clock;

  constructor(runtime: Runtime, script: Script, clock: Clock) {
    this.runtime = runtime;
    this.script = script;
    this.clock = clock;
  }

  /** The id of the task started for `role`; every role is started before it is read. */
  taskOf(role: string): string {
    const id = this.tasks[role];
    if (id === undefined) throw new Error(`no task was started for ${role}`);
    return id;
  }

  async start(
    factory: string,
    request: string,
    detach = false,
  ): Promise<string> {
    const { task } = await startTask(this.runtime, {
      factory,
      request,
      detach,
    });
    return task.id;
  }

  openGateOf(taskId: string): string {
    const gate = this.runtime
      .store(findEntry(this.runtime, taskId))
      .listGates({ taskId, status: "open" })[0];
    if (!gate) throw new Error(`task ${taskId} has no open gate`);
    return gate.id;
  }

  async answer(
    taskId: string,
    choice: string,
    text?: string,
    who: { interactive: boolean } = NON_INTERACTIVE,
  ): Promise<string> {
    const gateId = this.openGateOf(taskId);
    const gateAnswer: Parameters<typeof answerGate>[2] = { choice };
    if (text !== undefined) gateAnswer.text = text;
    answerGate(this.runtime, gateId, gateAnswer, who);
    await continueTask(this.runtime, taskId);
    return gateId;
  }
}

/** Every task of storefront, in the order of its log. */
export async function storefrontStory(run: FixtureRun): Promise<void> {
  await storefrontHistory(run);
  await storefrontToday(run);
}

/** Every task of docs-site, in the order of its log. */
export async function docsStory(run: FixtureRun): Promise<void> {
  await docsProofs(run);
  await docsToday(run);
}

/** Days -6 to -2 in storefront: completed, kicked back, failed, retried and cancelled tasks. */
async function storefrontHistory(run: FixtureRun): Promise<void> {
  // Day -6: a completed task (plan, implement, ship approved, report with no reported cost).
  // Its first implement result leaves out the summary the stage's output schema requires, so
  // the runtime sends it back (`output.rejected`) and takes the second attempt.
  run.clock.at(-6, 9);
  run.tasks["completed"] = await run.start(
    "storefront",
    "Add a size guide to the product page\n\nShow a table of sizes under the size picker.",
    true,
  );
  let summarised = false;
  run.script.byTask.set(run.tasks["completed"], (turn) => {
    if (turn.meta.stage !== "implement" || summarised) return undefined;
    summarised = true;
    return {
      ...reply.done(
        { note: "Added the size table." },
        {
          files: { "change.txt": "ready\n" },
          text: "Added the size table under the size picker.",
        },
      ),
      usage: COST(0.0218, 2600, 190),
    };
  });
  await continueTask(run.runtime, run.tasks["completed"]);
  // The one answer of the fixture a person typed at a terminal; every other one is a script's.
  run.gates["completedShip"] = await run.answer(
    run.tasks["completed"],
    "approve",
    undefined,
    INTERACTIVE,
  );

  // Day -5: a kickback: a person rejects at ship, the work goes back to plan, then ships.
  run.clock.at(-5, 10);
  run.tasks["kickback"] = await run.start(
    "storefront",
    "Show the delivery estimate on the cart page",
    true,
  );
  run.script.kickback.add(run.tasks["kickback"]);
  await continueTask(run.runtime, run.tasks["kickback"]);
  run.gates["kickbackReject"] = await run.answer(
    run.tasks["kickback"],
    "reject",
    "The estimate must use the warehouse zone, not the browser locale.",
  );
  run.gates["kickbackApprove"] = await run.answer(
    run.tasks["kickback"],
    "approve",
  );

  // Day -4: a failed task: the check fails on both attempts; a permission is denied.
  run.clock.at(-4, 11);
  run.tasks["failed"] = await run.start(
    "storefront",
    'Rename the checkout button to "Pay now"',
    true,
  );
  run.script.byTask.set(run.tasks["failed"], (turn) =>
    turn.meta.stage === "implement"
      ? {
          ...reply.done(
            { summary: "Renamed the button." },
            { text: "I could not run the build: the command was denied." },
          ),
          toolCalls: [
            {
              kind: "execute",
              title: "rm -rf build && npm run build",
              command: "rm -rf build && npm run build",
              permission: "denied",
            },
            // A refused command that holds markup: every view shows it as text, never as markup.
            {
              kind: "execute",
              title: `echo "${MARKUP_SCRIPT}" > index.html`,
              command: `echo "${MARKUP_SCRIPT}" > index.html`,
              permission: "denied",
            },
          ],
          usage: COST(0.0391, 4100, 300),
        }
      : undefined,
  );
  await continueTask(run.runtime, run.tasks["failed"]);

  // Day -3: a retry: fails, a person retries, then it reaches the ship gate and is approved.
  run.clock.at(-3, 9, 30);
  run.tasks["retried"] = await run.start(
    "storefront",
    "Fix the currency rounding in order totals",
    true,
  );
  let fixed = false;
  run.script.byTask.set(run.tasks["retried"], (turn) =>
    turn.meta.stage === "implement" && !fixed
      ? {
          ...reply.done(
            { summary: "Rounded totals." },
            { text: "Rounded the totals." },
          ),
          usage: COST(0.0275, 3000, 210),
        }
      : undefined,
  );
  await continueTask(run.runtime, run.tasks["retried"]);
  fixed = true;
  run.clock.at(-3, 14);
  retryTask(run.runtime, run.tasks["retried"], {
    ...NON_INTERACTIVE,
    note: "The rounding helper is fixed upstream; try again.",
  });
  await continueTask(run.runtime, run.tasks["retried"]);
  run.gates["retriedShip"] = await run.answer(run.tasks["retried"], "approve");

  // Day -2: a cancelled task: it reached its gate and a person cancelled it.
  run.clock.at(-2, 16);
  run.tasks["cancelled"] = await run.start(
    "storefront",
    "Move product images to the new image host",
  );
  run.gates["cancelledShip"] = run.openGateOf(run.tasks["cancelled"]);
  await cancelTask(run.runtime, run.tasks["cancelled"], {
    ...NON_INTERACTIVE,
    reason: "Superseded by the image pipeline work.",
  });
}

/** Day -1 in docs-site: two tasks with an approved proof plan, evidence and a reviewer. */
async function docsProofs(run: FixtureRun): Promise<void> {
  // Day -1, docs-site: a proof plan approved at a gate, evidence collected, a reviewer assigned.
  run.clock.at(-1, 9);
  run.tasks["proof"] = await run.start(
    "docs-site",
    "Document the API rate limits",
  );
  run.gates["proofPlan"] = await run.answer(run.tasks["proof"], "approve");
  run.gates["proofPublish"] = await run.answer(run.tasks["proof"], "publish");
  run.clock.at(-1, 13);
  run.tasks["proofSecond"] = await run.start(
    "docs-site",
    "Explain how rate limits reset",
  );
  run.gates["proofSecondPlan"] = await run.answer(
    run.tasks["proofSecond"],
    "approve",
  );
  run.gates["proofSecondPublish"] = await run.answer(
    run.tasks["proofSecond"],
    "publish",
  );
}

/** Today in storefront: an open gate, a task whose runner died mid-turn, and a queued one. */
async function storefrontToday(run: FixtureRun): Promise<void> {
  // Today: a gate left open whose reply holds markup.
  run.clock.at(0, 8, 15);
  run.tasks["waiting"] = await run.start(
    "storefront",
    "Add a gift message field to checkout",
    true,
  );
  run.script.byTask.set(run.tasks["waiting"], (turn) =>
    turn.meta.stage === "implement"
      ? {
          ...reply.done(
            {
              summary: `Added the field. Its preview renders ${MARKUP_SCRIPT} as text.`,
            },
            {
              files: { "change.txt": "ready\n" },
              text: `Added the gift message field. A message such as ${MARKUP_SCRIPT} or ${MARKUP_IMAGE} is escaped before it is shown.`,
            },
          ),
          usage: COST(0.0712, 6400, 830),
        }
      : undefined,
  );
  await continueTask(run.runtime, run.tasks["waiting"]);
  run.gates["waitingShip"] = run.openGateOf(run.tasks["waiting"]);

  // Today: a task left running (its runner died mid-turn, so its implement turn is still in
  // flight: a `turn.started` with no `turn.completed`), and a queued one.
  run.clock.at(0, 11);
  run.tasks["running"] = await run.start(
    "storefront",
    "Speed up the search results page",
    true,
  );
  run.script.byTask.set(run.tasks["running"], (turn) =>
    turn.meta.stage === "implement" ? { crash: true } : undefined,
  );
  try {
    await continueTask(run.runtime, run.tasks["running"]);
  } catch (error) {
    if (
      !isSimulatedCrash(error) &&
      !(error instanceof Error && isSimulatedCrash(error.cause))
    )
      throw error;
  }
  run.clock.at(0, 12);
  run.tasks["queued"] = await run.start(
    "storefront",
    "Translate the footer into German",
    true,
  );
}

/** Today in docs-site: a gate with an evidence sheet, and one with a plan. */
async function docsToday(run: FixtureRun): Promise<void> {
  // Today: a docs task whose proof plan a person approved, left at the publish gate. Its
  // evidence sheet is what the inbox shows in a frame.
  run.clock.at(0, 9);
  run.tasks["proofWaiting"] = await run.start(
    "docs-site",
    "Document the webhook retry limits",
  );
  run.gates["proofWaitingPlan"] = await run.answer(
    run.tasks["proofWaiting"],
    "approve",
  );
  run.gates["proofWaitingPublish"] = run.openGateOf(run.tasks["proofWaiting"]);

  run.clock.at(0, 10);
  run.tasks["docsWaiting"] = await run.start(
    "docs-site",
    "Fix the broken links in the API guide",
  );
  run.gates["docsWaitingPlan"] = run.openGateOf(run.tasks["docsWaiting"]);
}
