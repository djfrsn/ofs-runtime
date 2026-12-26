/** The tasks of one factory on the board: a column for each stage of its blueprint. */
import { useQuery } from "@tanstack/react-query";
import { Board } from "../../kit/board.tsx";
import { Content } from "../../kit/data-state.tsx";
import type { SaysOfRow } from "../../kit/row-tip.tsx";
import type { Place } from "../../kit/place.ts";
import { useServices } from "../../shell/services.ts";
import { blueprintQuery } from "../task/reads.ts";
import { columnsOf, type Placed } from "./columns.ts";
import type { TasksData } from "./reads.ts";

const ABOUT =
  "Unfinished tasks by the stage they are in. Empty stages fold to a strip.";

/** The order of the stages: the answer about the tasks has their names alone. */
export function useBlueprint(factory: string, wanted: boolean) {
  const { ask } = useServices();
  return useQuery({ ...blueprintQuery(ask, factory), enabled: wanted });
}

export function StageBoard(props: {
  readonly factory: string;
  readonly data: TasksData;
  readonly cards: readonly Placed[];
  readonly says: SaysOfRow;
  readonly finished: boolean;
  readonly list: Place;
  /** Whether the list has the finished tasks and no others. */
  readonly listsFinished: boolean;
}) {
  const { factory, data, cards, says, ...rest } = props;
  const { data: blueprint, isPending } = useBlueprint(factory, true);
  if (isPending)
    return (
      <Content state={{ kind: "loading", label: "Loading the stages" }}>
        {null}
      </Content>
    );
  const stages =
    blueprint?.stages ??
    data.stages.map((name) => ({ name, kind: "leaf" }) as const);
  return (
    <>
      {!blueprint && (
        <p className="ofs-list-chosen">
          The blueprint cannot be read. The stages are those the tasks were in,
          by name.
        </p>
      )}
      <Board
        label="Tasks by stage"
        about={ABOUT}
        columns={columnsOf(cards, { stages, ...rest })}
        now={data.now}
        says={says}
      />
    </>
  );
}
