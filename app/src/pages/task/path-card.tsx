/** The task's path through the blueprint, beside what happened, and the way to the whole blueprint. */
import { Link } from "../../kit/link.tsx";
import { PathList } from "../../kit/path-list.tsx";
import { SideCard } from "../../kit/record.tsx";
import { Text } from "../../kit/text.tsx";
import { pageAddress } from "../../shell/address.ts";
import { useStepsAhead } from "./ahead-read.ts";
import { pathMarksOf } from "./checkpoint-read.ts";
import { useCheckpoints } from "./checkpoints.tsx";
import { useClosedGates } from "./closed-gates.tsx";
import { pathOf, whereOf } from "./path.ts";
import type { BlueprintData, TaskData } from "./reads.ts";
import type { ShownStages } from "./shown-stages.ts";
import type { SmallSteps } from "./small-steps.ts";

export function PathCard(props: {
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
  readonly small: SmallSteps;
  readonly stages: ShownStages;
}) {
  const { task, blueprint, small, stages } = props;
  const steps = pathOf(task, {
    blueprint,
    small,
    ahead: useStepsAhead(task),
    closed: useClosedGates(task),
    marks: pathMarksOf(useCheckpoints(task)),
  });
  return (
    <SideCard
      title="Path through the blueprint"
      way={
        <Link
          small
          text="Open blueprint"
          to={{
            kind: "inside",
            path: pageAddress(task.factory.id, "blueprint"),
          }}
        />
      }
    >
      {steps.length === 0 ? (
        <Text
          look="note"
          text="No stage has run yet, and the server does not say which come."
        />
      ) : (
        <PathList
          where={whereOf(task, steps)}
          steps={steps.map(({ visits, ...step }) =>
            visits.length === 0
              ? step
              : {
                  ...step,
                  open: visits.some(stages.isOpen),
                  onPress: (at: HTMLElement) => stages.press(visits, at),
                },
          )}
        />
      )}
    </SideCard>
  );
}
