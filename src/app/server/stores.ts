/**
 * The one place of the new control room's server that knows a factory's stores. Every read goes
 * through here: the routes of the API, answered by the same handlers as `ofs ui`
 * (`src/ui/server/api/`; the one about a task then loses its paths, `task.ts`), and the live
 * stream that follows the logs. A further store of a factory
 * (a plugin's own) is added here and nowhere else; `test/app/server.test.ts` holds the rest of
 * the server to that.
 */
import type { ServerResponse } from "node:http";
import { UiContext } from "../../ui/server/context.js";
import { HttpError } from "../../ui/server/http.js";
import { LiveHub } from "../../ui/server/live.js";
import { matchRoute } from "../../ui/server/routes.js";
import type { UiServerOptions } from "../../ui/server/server.js";
import { ofsHome } from "../../exec/home.js";
import { TASK_ADDRESS, taskAnswer } from "./task.js";

export class FactoryStores {
  private readonly context: UiContext;
  private readonly live: LiveHub;

  constructor(options: UiServerOptions) {
    const now = options.now ?? options.home.now;
    this.context = new UiContext(
      options.home,
      now,
      options.offsetMinutes ?? (() => -new Date(now()).getTimezoneOffset()),
    );
    this.live = new LiveHub(this.context, options.pollMs ?? 500);
  }

  /** The view at an API address, or `undefined` when its handler wrote the response itself. */
  async read(url: URL, res: ServerResponse) {
    const found = matchRoute(url.pathname);
    if (!found) throw new HttpError(404, "no such route");
    const answer = await found.route.handle({
      ctx: this.context,
      url,
      params: found.params,
      res,
    });
    return TASK_ADDRESS.test(url.pathname)
      ? taskAnswer(ofsHome(this.context.home.env)).parse(answer)
      : answer;
  }

  /** Sends every new event of every factory to `res` until it closes. */
  follow(res: ServerResponse): void {
    this.live.connect(res);
  }

  /** Ends every stream. */
  close(): void {
    this.live.closeAll();
  }
}
