/** Made-up answers for a task that is paused, stopped and resumed from its page. Every name is made up. */
import type { TaskPauseView } from "../../../../src/ui/server/api-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import {
  ALL,
  commanding,
  DELEGATE,
  NO_RULE,
  PERSON,
  taken,
} from "./seed-commands.ts";
import type { TaskDetailView } from "./seed-types.ts";
import { made, RUNNING } from "./seed.ts";

const TURN: TaskDetailView["cuts"] = { step: "turn", stage: "implement" };
const COMMAND: TaskDetailView["cuts"] = {
  step: "command",
  stage: "implement",
  commandLost: true,
};
const AT_WORK: TaskDetailView = { ...RUNNING, cuts: TURN };
const IN_COMMAND: TaskDetailView = { ...RUNNING, cuts: COMMAND };

/** The running task once somebody paused or stopped it; `cuts` while its step has not ended. */
function paused(
  pause: Pick<TaskPauseView, "how" | "note">,
  cuts?: TaskDetailView["cuts"],
): TaskDetailView {
  const { doing: _doing, turnInProgress: _turn, ...still } = RUNNING;
  return {
    ...(cuts === undefined ? still : { ...RUNNING, cuts }),
    holds: [
      {
        kind: "paused",
        message: `paused by human via cli; go on with: ofs resume ${RUNNING.id}`,
        since: minutesAgo(2),
        pause: {
          ...pause,
          by: "human",
          actor: { kind: "person", name: "sam", via: "control-room" },
          ...(cuts !== undefined && { pausing: true }),
        },
      },
    ],
  };
}

const NOTE = "Wait for the new size of the index";
const PAUSING = paused({ how: "pause", note: NOTE }, TURN);
const PAUSED = paused({ how: "pause", note: NOTE });
const STOPPED = paused({ how: "stop" });

export const PAUSE_STATES = {
  running: commanding(made(AT_WORK), AT_WORK, PERSON, ALL, taken(PAUSING)),
  stopping: commanding(made(AT_WORK), AT_WORK, PERSON, ALL, taken(STOPPED)),
  command: commanding(
    made(IN_COMMAND),
    IN_COMMAND,
    PERSON,
    ALL,
    taken(STOPPED),
  ),
  pausing: commanding(made(PAUSING), PAUSING, PERSON, ALL, taken(STOPPED)),
  paused: commanding(made(PAUSED), PAUSED, PERSON, ALL, taken(AT_WORK)),
  noRule: commanding(made(PAUSED), PAUSED, DELEGATE, NO_RULE),
} as const;
