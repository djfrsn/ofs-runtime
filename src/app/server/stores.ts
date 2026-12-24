/**
 * The one place of the control room's server that knows a factory's stores. Every read goes
 * through here: the routes of the API, answered by the same handlers as
 * `ofs ui --classic` (`src/ui/server/api/`; the one about a task then loses its paths, `task.ts`), and the live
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
import { TERMINAL_STATUSES } from "../../exec/store.js";
import { locateGate, locateTask } from "../../runtime/records.js";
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

  /** The machine these stores are on: its environment and its config, for who may act. */
  get machine() {
    return this.context.home;
  }

  /**
   * One gate, with its factory and that factory's store, and whether its task has ended; throws
   * when no gate has the id.
   */
  gate(id: string) {
    const at = locateGate(this.context.home, id);
    const task = at.store.getTask(at.gate.taskId);
    const ended = task === undefined || TERMINAL_STATUSES.includes(task.status);
    return { ...at, ended };
  }

  /** One task, with its factory; throws when no task has the id. */
  task(id: string) {
    return locateTask(this.context.home, id);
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
