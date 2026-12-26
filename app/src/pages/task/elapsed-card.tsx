/** Elapsed time at the end of the card of the task's stages. */
import { ElapsedSection, type LongestStage } from "../../kit/elapsed.tsx";
import {
  dayClockText,
  groupsOf,
  longestFirst,
  type TaskSpent,
} from "./elapsed.ts";
import type { ElapsedView } from "./elapsed-view.ts";
import type { ShownStages } from "./shown-stages.ts";

export function ElapsedPart(props: {
  readonly spent: TaskSpent;
  readonly view: ElapsedView;
  readonly stages: ShownStages;
  readonly longest: LongestStage | undefined;
}) {
  const { spent, view, stages, longest } = props;
  const { groups, alone } = groupsOf(spent);
  const { startedAt, endedAt, now } = spent;
  return (
    <ElapsedSection
      seconds={spent.seconds}
      parts={spent.parts}
      groups={groups.map((group) => ({
        ...group,
        parts: longestFirst(group.parts),
      }))}
      alone={alone}
      times={[
        ...(startedAt === undefined
          ? []
          : [{ name: "Started", text: dayClockText(startedAt, now) }]),
        ...(endedAt === undefined
          ? []
          : [{ name: "Finished", text: dayClockText(endedAt, now) }]),
      ]}
      longest={longest}
      open={view.isOpen}
      onTurn={view.turn}
      chosen={spent.parts.find(({ kind }) => kind === view.picked)?.kind}
      onChoose={(kind) => view.choose(kind, stages.opened)}
    />
  );
}
