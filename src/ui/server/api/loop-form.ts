/**
 *   GET /api/factory/<id>/loop-form   what a person can choose in the form of a new self-improvement
 *                                     loop: the machine's time zone, the stages and the scorers
 *
 * A viewer's read of the factory's files. A factory whose files do not load gives neither stages
 * nor scorers, and `problem` says why no file is written; the form itself still opens.
 */
import { stringList } from "../../../load/json.js";
import { changeStage } from "../../../load/xofs-read-only.js";
import { stageRefusal, stagesOf } from "../../../runtime/entry-stage.js";
import { effectiveFactory } from "../../../runtime/trigger-view.js";
import type { UiContext } from "../context.js";
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";
import type { LoopFormResponse } from "./loop-form-types.js";

async function loopForm(ctx: UiContext, id: string): Promise<LoopFormResponse> {
  const entry = ctx.home.registered().find((e) => e.id === id);
  if (!entry) throw new HttpError(404, "no such factory");
  const answer: LoopFormResponse = {
    now: ctx.nowIso(),
    zone: {
      name: new Intl.DateTimeFormat().resolvedOptions().timeZone,
      offsetMinutes: ctx.offsetMinutes(),
    },
    stages: [],
    scorers: [],
  };
  if (entry.source !== undefined)
    answer.problem = `The factory is read from the branch ${entry.source.branch}, so a file written in its folder would not be read. Add the file on that branch, or have the factory read from its folder in Settings, Machine.`;
  const read = await effectiveFactory(ctx.home, entry);
  if ("problem" in read) {
    answer.problem ??=
      "The factory's files do not validate, so no file is added to them. The Blueprint lists what is wrong.";
    return answer;
  }
  const { effective } = read;
  answer.stages = stagesOf(effective).map((name) => ({
    name,
    starts: stageRefusal({ entry, effective }, name) === undefined,
  }));
  const proposing = changeStage(effective)?.name;
  if (proposing !== undefined) answer.proposing = proposing;
  answer.scorers = Object.entries(effective.loaded.scorers).map(
    ([name, { data }]) => ({ name, stages: stringList(data["stages"]) }),
  );
  return answer;
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)\/loop-form$/,
    handle: ({ ctx, params }) => loopForm(ctx, params["id"] ?? ""),
  },
];
