/**
 * The acting routes of the control room's server: the one folder of the server that may reach the
 * runtime's human-only modules, loaded by `server.ts` alone and not at all by a server started
 * with `--read-only` (`test/ui/imports.test.ts`). Its routes take who acts from the request's
 * identity (`access.ts`) and from nothing else, so a new kind of access changes no route.
 */
import type { Hono } from "hono";
import { AnswerBody, ANSWER_PATH, type Refused } from "../../act.js";
import { DismissBody, DISMISS_PATH } from "../../act-improve.js";
import { HttpError } from "../../../ui/server/http.js";
import type { AppEnv } from "../policy.js";
import { actsOf } from "../session.js";
import { ActRefused, recordAnswer } from "./answer.js";
import { ownPageOnly, smallBodyOnly } from "./guard.js";
import { dismissFor } from "./improve.js";

/** Every address under this is an act: nothing under it is read. */
const ACT_ROUTES = "/api/act/*";

interface Acting {
  /** The environment the server was started in: the runtime of an act is opened over it. */
  env: NodeJS.ProcessEnv;
  /** The token of this server's start. */
  token: string;
}

/** The answer a body holds; 400 for one that is no JSON, or no answer. */
function answerIn(text: string): AnswerBody {
  let body: ReturnType<typeof AnswerBody.safeParse>;
  try {
    body = AnswerBody.safeParse(JSON.parse(text));
  } catch {
    throw new HttpError(400, "bad request: the body is not JSON");
  }
  if (body.success) return body.data;
  const [issue] = body.error.issues;
  const at = issue?.path.join(".") ?? "";
  throw new HttpError(
    400,
    `bad request: ${at === "" ? "" : `${at}: `}${issue?.message ?? "the body is not an answer"}`,
  );
}

/** The dismissal a body holds; 400 for one that is no JSON, or no dismissal. */
function dismissalIn(text: string): DismissBody {
  let body: ReturnType<typeof DismissBody.safeParse>;
  try {
    body = DismissBody.safeParse(JSON.parse(text));
  } catch {
    throw new HttpError(400, "bad request: the body is not JSON");
  }
  if (body.success) return body.data;
  const [issue] = body.error.issues;
  const at = issue?.path.join(".") ?? "";
  throw new HttpError(
    400,
    `bad request: ${at === "" ? "" : `${at}: `}${issue?.message ?? "the body is not a dismissal"}`,
  );
}

/** A refusal as the page reads one: the reason, and the command that does the same. */
function refusedAnswer(error: ActRefused): Response {
  const refused: Refused = { error: error.message, command: error.command };
  return new Response(JSON.stringify(refused), {
    status: error.status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

/** Adds the acting routes to `app`, before the rule that every other route answers only GET. */
export function mountAct(app: Hono<AppEnv>, { env, token }: Acting): void {
  app.use(ACT_ROUTES, ownPageOnly(token), smallBodyOnly);
  app.post(ANSWER_PATH, async (c) => {
    const body = answerIn(await c.req.text());
    try {
      const acts = actsOf(c.get("identity"), false);
      return c.json(await recordAnswer(env, acts, body));
    } catch (error) {
      if (!(error instanceof ActRefused)) throw error;
      return refusedAnswer(error);
    }
  });
  app.post(DISMISS_PATH, async (c) => {
    const body = dismissalIn(await c.req.text());
    try {
      const acts = actsOf(c.get("identity"), false);
      return c.json(await dismissFor(env, acts, body));
    } catch (error) {
      if (!(error instanceof ActRefused)) throw error;
      return refusedAnswer(error);
    }
  });
  app.all(ACT_ROUTES, () => {
    throw new HttpError(404, "no such act");
  });
}
