/** A task no stage of which has begun, as the first rows of what happened. */
import { isPaused } from "../../data/under-way.ts";
import { StartingCard, StartingLine } from "../../kit/stage-list.tsx";
import { StageName } from "../../kit/stage-name.tsx";
import { firstStage } from "./path.ts";
import type { BlueprintData, TaskData } from "./reads.ts";
import { stageLook } from "./stage-look.ts";

/** A task no stage of which has begun: where it starts, and on what machine. */
export function Starting(props: {
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
}) {
  const { task, blueprint } = props;
  const first = firstStage(blueprint);
  const paused = isPaused(task);
  return (
    <>
      {!paused && <StartingLine text="Starting task…" />}
      <StartingCard
        title={
          first === undefined ? (
            "Starting"
          ) : (
            <>
              Starting at <StageName id={first.name} />, the first stage of the{" "}
              {task.factory.name} blueprint
            </>
          )
        }
        look={first === undefined ? undefined : stageLook(first.name)}
        foot={
          paused
            ? "Runner: this machine · stopped"
            : "Runner: this machine · Queue position: starting now"
        }
      />
    </>
  );
}
