/** The panel with nothing chosen: the whole blueprint, its lists, and the factory's tasks. */
import {
  Fold,
  FoldLater,
  Inspector,
  PanelNote,
  PickRow,
  StageTile,
} from "../../kit/inspector.tsx";
import { listed, plural, transitionsOf } from "./model.ts";
import {
  type PaneProps,
  Positions,
  Problems,
  ToFix,
  TransitionRows,
  toFixCount,
  Views,
} from "./pane-parts.tsx";

export function Whole(props: PaneProps) {
  const { map, blueprint, drawing, onSelect, selected } = props;
  const rows = listed(blueprint, drawing);
  const transitions = transitionsOf(drawing);
  const base = map.components.find((c) => c.kind === "blueprint")?.ref;
  const stages = plural(blueprint.stages.length, "stage");
  return (
    <Inspector
      label="About the blueprint"
      shows="whole"
      title={map.factory.name}
      sub={[base, stages, plural(transitions.length, "transition")]
        .filter(Boolean)
        .join(" · ")}
      tile={<StageTile icon="stage" />}
      onClose={props.onClose}
    >
      <Views
        views={[
          [
            "Overview",
            <>
              <PanelNote>
                Everything below is read from the factory's files. The
                repository is where it is changed.
              </PanelNote>
              <Fold title="Stages" count={blueprint.stages.length} open>
                {rows.map((row) => (
                  <PickRow
                    key={row.id}
                    {...row.look}
                    name={row.name}
                    depth={row.depth}
                    leads={row.leads}
                    current={row.id === selected}
                    onPick={() => onSelect(row.id)}
                  />
                ))}
              </Fold>
              <Fold title="Transitions" count={transitions.length}>
                <TransitionRows edges={transitions} onSelect={onSelect} />
              </Fold>
              {map.diagnostics.length > 0 && (
                <Fold title="Problems" count={map.diagnostics.length}>
                  <Problems list={map.diagnostics} />
                </Fold>
              )}
              {toFixCount(map) > 0 && (
                <Fold title="To fix on this machine" count={toFixCount(map)}>
                  <ToFix map={map} />
                </Fold>
              )}
              <FoldLater title="Permissions" />
              <FoldLater title="Reviewers" />
              <FoldLater title="Components" />
            </>,
          ],
          [
            "Tasks",
            <Positions
              key="tasks"
              factory={map.factory.id}
              live={props.live}
              failed={props.liveFailed}
            />,
          ],
        ]}
      />
    </Inspector>
  );
}
