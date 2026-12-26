/** The stages of the task's path, beside what happened; the title leads to the whole blueprint. */
import { spentText } from "../../kit/format.ts";
import { PathList } from "../../kit/path-list.tsx";
import { SideCard } from "../../kit/record.tsx";
import { Text } from "../../kit/text.tsx";
import { pageAddress } from "../../shell/address.ts";
import { useStepsAhead } from "./ahead-read.ts";
import { pathMarksOf } from "./checkpoint-read.ts";
import { useCheckpoints } from "./checkpoints.tsx";
import { useClosedGates } from "./closed-gates.tsx";
import { ElapsedPart } from "./elapsed-card.tsx";
import type { TaskSpent } from "./elapsed.ts";
import { type ElapsedView, useSpent } from "./elapsed-view.ts";
import { pathOf, type TaskStep } from "./path.ts";
import type { BlueprintData, TaskData } from "./reads.ts";
import type { ShownStages } from "./shown-stages.ts";
import type { SmallSteps } from "./small-steps.ts";

/** How long the visits of a step took together, where the server says it. */
function secondsAt(
  { visits }: TaskStep,
  spent: TaskSpent | undefined,
): number | undefined {
  if (spent === undefined || visits.length === 0) return undefined;
  return spent.visits
    .filter(({ n }) => n !== undefined && visits.includes(n))
    .reduce((sum, { seconds }) => sum + seconds, 0);
}

export function PathCard(props: {
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
  readonly small: SmallSteps;
  readonly stages: ShownStages;
  readonly elapsed: ElapsedView;
}) {
  const { task, blueprint, small, stages, elapsed } = props;
  const spent = useSpent(task);
  const steps = pathOf(task, {
    blueprint,
    small,
    ahead: useStepsAhead(task),
    closed: useClosedGates(task),
    marks: pathMarksOf(useCheckpoints(task)),
  });
  const timed = steps.map((step) => ({
    step,
    seconds: secondsAt(step, spent),
  }));
  const longest = timed.toSorted(
    (a, b) => (b.seconds ?? 0) - (a.seconds ?? 0),
  )[0];
  return (
    <SideCard
      title="Stages"
      to={{ kind: "inside", path: pageAddress(task.factory.id, "blueprint") }}
    >
      {steps.length === 0 ? (
        <Text
          look="note"
          text="No stage has run yet, and the server does not say which come."
        />
      ) : (
        <PathList
          steps={timed.map(({ step: { visits, ...step }, seconds }) =>
            visits.length === 0
              ? step
              : {
                  ...step,
                  time: seconds === undefined ? undefined : spentText(seconds),
                  open: visits.some(stages.isShown),
                  onPress: () => {
                    elapsed.close();
                    stages.press(visits);
                  },
                },
          )}
        />
      )}
      {spent !== undefined && (
        <ElapsedPart
          spent={spent}
          view={elapsed}
          stages={stages}
          longest={
            longest?.seconds === undefined
              ? undefined
              : {
                  stage: longest.step.known ?? longest.step.name,
                  seconds: longest.seconds,
                  onPress: () => {
                    elapsed.close();
                    stages.show(longest.step.visits);
                  },
                }
          }
        />
      )}
    </SideCard>
  );
}
