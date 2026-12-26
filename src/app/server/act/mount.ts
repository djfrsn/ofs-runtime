/**
 * The acting routes of the control room's server: the one folder of the server that may reach the
 * runtime's human-only modules, loaded by `server.ts` alone and not at all by a server started
 * with `--read-only` (`test/ui/imports.test.ts`). Its routes take who acts from the request's
 * identity (`access.ts`) and from nothing else, so a new kind of access changes no route.
 */
import type { Hono } from "hono";
import { z } from "zod";
import {
  AnswerBody,
  ANSWER_PATH,
  RUNNER_ACT_PATH,
  RUNNER_ACTS,
  RunnerBody,
  StartBody,
  START_PATH,
  TASK_ACT_PATH,
  TASK_ACTS,
  TaskAct,
} from "../../act.js";
import {
  DRAFT_CHECK_PATH,
  DRAFT_PUBLISH_PATH,
  DraftBody,
} from "../../act-draft.js";
import {
  AUTOMATION_RUN_PATH,
  AutomationRunBody,
} from "../../act-automation.js";
import {
  AUTOMATION_CREATE_PATH,
  AUTOMATION_SWITCH_PATH,
  AutomationCreateBody,
  AutomationSwitchBody,
  COMPLAINTS_SWITCH_PATH,
  ComplaintsSwitchBody,
} from "../../act-automation-file.js";
import {
  BENCH_CANCEL_PATH,
  BENCH_NOW_PATH,
  BENCH_START_PATH,
  BenchRunBody,
  BenchStartBody,
} from "../../act-bench.js";
import { QA_PATH, QaBody } from "../../act-qa.js";
import { QUEUE_ACT_PATH, QUEUE_ACTS, QueueAct } from "../../act-queue.js";
import { LABEL_PATH, LabelBody } from "../../act-label.js";
import { VERSION_PATH, VersionBody } from "../../act-version.js";
import { DismissBody, DISMISS_PATH } from "../../act-improve.js";
import {
  PARALLEL_TASKS_PATH,
  ParallelTasksBody,
  PLUGIN_DISABLE_PATH,
  PLUGIN_ENABLE_PATH,
  PluginDisableBody,
  PluginEnableBody,
  SOURCE_PATH,
  SourceBody,
} from "../../act-settings.js";
import {
  CHECKOUT_PATH,
  CheckoutBody,
  REGISTER_PATH,
  RegisterBody,
} from "../../setup.js";
import { HttpError } from "../../../ui/server/http.js";
import type { Identity } from "../access.js";
import type { AppEnv } from "../policy.js";
import { actsOf, starterOf } from "../session.js";
import { recordAnswer } from "./answer.js";
import { runAutomationFor } from "./automation.js";
import {
  createLoopFor,
  switchAutomationFor,
  switchComplaintsFor,
} from "./automation-file.js";
import { cancelBenchFor, hurryBenchFor, startBenchFor } from "./bench.js";
import { mapFor } from "./checkout.js";
import { ownPageOnly, boundedBodyOnly } from "./guard.js";
import { checkDraftFor, publishDraftFor } from "./draft.js";
import { labelFor } from "./label.js";
import { dismissFor } from "./improve.js";
import { ActRefused, refusal } from "./refused.js";
import { qaFor } from "./qa.js";
import { changeQueueFor } from "./queue.js";
import { disableFor, enableFor } from "./plugins.js";
import { registerFor } from "./register.js";
import { actOnRunner, type RunnerStart } from "./runner.js";
import { setParallelTasks, setSource } from "./settings.js";
import { startFor } from "./start.js";
import { actOnTask, renameFor } from "./task.js";
import { versionFor } from "./version.js";

/** Every address under this is an act: nothing under it is read. */
const ACT_ROUTES = "/api/act/*";

interface Acting {
  /** The environment the server was started in: the runtime of an act is opened over it. */
  env: NodeJS.ProcessEnv;
  /** The token of this server's start. */
  token: string;
  /** How a runner is started from the page; this build's own command without it. */
  runner?: RunnerStart | undefined;
}

/** What a body holds, read by the act's schema; 400 for one that is no JSON, or not that act. */
function bodyIn<Body>(schema: z.ZodType<Body>, text: string): Body {
  let json: ReturnType<typeof schema.safeParse>;
  try {
    json = schema.safeParse(JSON.parse(text));
  } catch {
    throw new HttpError(400, "bad request: the body is not JSON");
  }
  if (json.success) return json.data;
  const [issue] = json.error.issues;
  const at = issue?.path.join(".") ?? "";
  throw new HttpError(
    400,
    `bad request: ${at === "" ? "" : `${at}: `}${issue?.message ?? "the body is not this act"}`,
  );
}

const Fields = z.record(z.string(), z.unknown());

/** The body with the act its address names; one that names an act itself is left to be refused. */
function withAct(text: string, kind: string): string {
  try {
    const body = Fields.safeParse(JSON.parse(text));
    return body.success && !("act" in body.data)
      ? JSON.stringify({ ...body.data, act: kind })
      : JSON.stringify({ act: null });
  } catch {
    return text;
  }
}

/** Adds the acting routes to `app`, before the rule that every other route answers only GET. */
export function mountAct(
  app: Hono<AppEnv>,
  { env, token, runner }: Acting,
): void {
  app.use(ACT_ROUTES, ownPageOnly(token), boundedBodyOnly);
  /** One act: its address, the schema of its body, and what does it for whoever sent it. */
  const act = <Body>(
    path: string,
    schema: z.ZodType<Body>,
    done: (identity: Identity, body: Body) => Promise<object>,
  ) =>
    app.post(path, async (c) => {
      const body = bodyIn(schema, await c.req.text());
      try {
        return c.json(await done(c.get("identity"), body));
      } catch (error) {
        if (error instanceof ActRefused) return refusal(error);
        throw error;
      }
    });
  act(ANSWER_PATH, AnswerBody, (identity, body) =>
    recordAnswer(env, actsOf(identity, false), body),
  );
  act(START_PATH, StartBody, (identity, body) =>
    startFor(env, starterOf(identity, false), body),
  );
  act(LABEL_PATH, LabelBody, (identity, body) =>
    labelFor(env, actsOf(identity, false), body),
  );
  act(VERSION_PATH, VersionBody, (identity, body) =>
    versionFor(env, actsOf(identity, false), body),
  );
  act(DRAFT_CHECK_PATH, DraftBody, (identity, body) =>
    checkDraftFor(env, actsOf(identity, false), body),
  );
  act(DRAFT_PUBLISH_PATH, DraftBody, (identity, body) =>
    publishDraftFor(env, actsOf(identity, false), body),
  );
  act(DISMISS_PATH, DismissBody, (identity, body) =>
    dismissFor(env, actsOf(identity, false), body),
  );
  // A benchmark run: a person's acts alone, and the runner's to carry out.
  act(BENCH_START_PATH, BenchStartBody, (identity, body) =>
    startBenchFor(env, actsOf(identity, false), body),
  );
  act(BENCH_NOW_PATH, BenchRunBody, (identity, body) =>
    hurryBenchFor(env, actsOf(identity, false), body),
  );
  act(BENCH_CANCEL_PATH, BenchRunBody, (identity, body) =>
    cancelBenchFor(env, actsOf(identity, false), body),
  );
  // Setting a machine up (docs/first-run.md): a person's acts alone.
  act(REGISTER_PATH, RegisterBody, (identity, body) =>
    registerFor(env, actsOf(identity, false), body),
  );
  act(CHECKOUT_PATH, CheckoutBody, (identity, body) =>
    mapFor(env, actsOf(identity, false), body),
  );
  act(AUTOMATION_RUN_PATH, AutomationRunBody, (identity, body) =>
    runAutomationFor(env, starterOf(identity, false), body),
  );
  act(QA_PATH, QaBody, (identity, body) =>
    qaFor(
      env,
      { acts: actsOf(identity, false), starter: starterOf(identity, false) },
      body,
    ),
  );
  // A change of the queue (docs/queue.md): an agent may make one too, as on the command line.
  for (const kind of QUEUE_ACTS)
    app.post(`${QUEUE_ACT_PATH}/${kind}`, async (c) => {
      const body = bodyIn(QueueAct, withAct(await c.req.text(), kind));
      try {
        return c.json(
          await changeQueueFor(env, starterOf(c.get("identity"), false), body),
        );
      } catch (error) {
        if (error instanceof ActRefused) return refusal(error);
        throw error;
      }
    });
  // The act is named by the address, so a request is to one command and its body cannot say another.
  for (const kind of TASK_ACTS)
    app.post(`${TASK_ACT_PATH}/${kind}`, async (c) => {
      const body = bodyIn(TaskAct, withAct(await c.req.text(), kind));
      try {
        const identity = c.get("identity");
        return c.json(
          await (body.act === "rename"
            ? renameFor(env, starterOf(identity, false), body)
            : actOnTask(env, actsOf(identity, false), body)),
        );
      } catch (error) {
        if (error instanceof ActRefused) return refusal(error);
        throw error;
      }
    });
  // The runner's commands take nothing but their address.
  for (const kind of RUNNER_ACTS)
    act(`${RUNNER_ACT_PATH}/${kind}`, RunnerBody, (identity) =>
      actOnRunner(env, actsOf(identity, false), kind, runner),
    );
  // The settings of the machine (docs/ui/settings.md): a person's acts alone.
  act(PARALLEL_TASKS_PATH, ParallelTasksBody, (identity, body) =>
    setParallelTasks(env, actsOf(identity, false), body),
  );
  act(SOURCE_PATH, SourceBody, (identity, body) =>
    setSource(env, actsOf(identity, false), body),
  );
  act(PLUGIN_ENABLE_PATH, PluginEnableBody, (identity, body) =>
    enableFor(env, actsOf(identity, false), body),
  );
  act(PLUGIN_DISABLE_PATH, PluginDisableBody, (identity, body) =>
    disableFor(env, actsOf(identity, false), body),
  );
  // An automation's file in the factory's folder (docs/ui/automations.md): a person's acts alone.
  act(AUTOMATION_SWITCH_PATH, AutomationSwitchBody, (identity, body) =>
    switchAutomationFor(env, actsOf(identity, false), body),
  );
  act(AUTOMATION_CREATE_PATH, AutomationCreateBody, (identity, body) =>
    createLoopFor(env, actsOf(identity, false), body),
  );
  act(COMPLAINTS_SWITCH_PATH, ComplaintsSwitchBody, (identity, body) =>
    switchComplaintsFor(env, actsOf(identity, false), body),
  );
  app.all(ACT_ROUTES, () => {
    throw new HttpError(404, "no such act");
  });
}
