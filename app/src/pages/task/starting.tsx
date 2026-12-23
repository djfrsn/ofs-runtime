/** A task no stage of which has begun, as the first rows of what happened. */
import { StartingCard, StartingLine } from "../../kit/stage-list.tsx";
import { firstStage, notStarted } from "./path.ts";
import type { BlueprintData, TaskData } from "./reads.ts";
import { stageLook } from "./stage-look.ts";

/** A task no stage of which has begun: where it starts, and the stages ahead of it. */
export function Starting(props: {
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
}) {
  const { task, blueprint } = props;
  const first = firstStage(blueprint);
  const ahead = blueprint === null ? [] : notStarted(task, blueprint);
  return (
    <>
      <StartingLine text="Starting task…" />
      <StartingCard
        title={
          first === undefined ? (
            "Starting"
          ) : (
            <>
              Starting at <code>{first.name}</code>, the first stage of the{" "}
              {task.factory.name} blueprint
            </>
          )
        }
        look={first === undefined ? undefined : stageLook(first.name)}
        label="Path through the blueprint"
        stages={ahead.map((name) => ({
          name,
          look: stageLook(name),
          text: blueprint?.stages.find((stage) => stage.name === name)
            ?.description,
        }))}
        foot="Runner: this machine · Queue position: starting now"
      />
    </>
  );
}
