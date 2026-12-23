/**
 * The acting routes of the control room's server: the one folder of the server that may reach the
 * runtime's human-only modules, loaded by `server.ts` alone and not at all by a server started
 * with `--read-only` (`test/ui/imports.test.ts`). Its routes take who acts from the request's
 * identity (`access.ts`) and from nothing else, so a new kind of access changes no route.
 */
import type { Hono } from "hono";
import { AnswerBody, ANSWER_PATH, type Refused } from "../../act.js";
import { HttpError } from "../../../ui/server/http.js";
import type { AppEnv } from "../policy.js";
import { actsOf } from "../session.js";
import { ActRefused, recordAnswer } from "./answer.js";
import { ownPageOnly, smallBodyOnly } from "./guard.js";

/** Every address under this is an act: nothing under it is read. */
export const ACT_ROUTES = "/api/act/*";

interface Acting {
  /** The environment the server was started in: the runtime of an act is opened over it. */
  env: NodeJS.ProcessEnv;
  /** The token of this server's start. */
  token: string;
}

/** The body as JSON; 400 for one that is none. */
async function jsonOf(request: { json(): Promise<unknown> }): Promise<unknown> {
  try {
    return await request.json();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "bad request: the body is not JSON");
  }
}

/** Adds the acting routes to `app`, before the rule that every other route answers only GET. */
export function mountAct(app: Hono<AppEnv>, { env, token }: Acting): void {
  app.use(ACT_ROUTES, ownPageOnly(token), smallBodyOnly);
  app.post(ANSWER_PATH, async (c) => {
    const body = AnswerBody.safeParse(await jsonOf(c.req));
    if (!body.success) {
      const [issue] = body.error.issues;
      const at = issue?.path.join(".") ?? "";
      throw new HttpError(
        400,
        `bad request: ${at === "" ? "" : `${at}: `}${issue?.message ?? "the body is not an answer"}`,
      );
    }
    try {
      const acts = actsOf(c.get("identity"), false);
      return c.json(await recordAnswer(env, acts, body.data));
    } catch (error) {
      if (!(error instanceof ActRefused)) throw error;
      const refused: Refused = { error: error.message, command: error.command };
      return c.json(refused, error.status as 403);
    }
  });
  app.all(ACT_ROUTES, () => {
    throw new HttpError(404, "no such act");
  });
}
