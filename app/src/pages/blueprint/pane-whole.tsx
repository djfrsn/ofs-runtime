/** The panel with nothing chosen: the whole blueprint, its lists, and the factory's tasks. */
import { CheckpointsPane } from "../../kit/checkpoint-pane.tsx";
import {
  Fold,
  FoldLater,
  Inspector,
  PickRow,
  StageTile,
} from "../../kit/inspector.tsx";
import { InfoNote, Part, RowEnd } from "../../kit/inspector-parts.tsx";
import { paneOf } from "./checkpoints.ts";
import { type GateRow, gatesOf, listed, plural } from "./model.ts";
import {
  opensWords,
  type PaneProps,
  Positions,
  Problems,
  ToFix,
  toFixCount,
  Views,
} from "./pane-parts.tsx";
import { stageName } from "../../kit/stage-words.ts";

/** The rows of some gates: after which stage each opens and when, and who waits at it. */
export function GateRows(props: {
  readonly rows: readonly GateRow[];
  readonly blueprint: PaneProps["blueprint"];
  readonly onSelect: PaneProps["onSelect"];
}) {
  return props.rows.map((row) => {
    const gate = props.blueprint.stages
      .find((s) => s.name === row.stage)
      ?.gates.find((g) => g.name === row.name);
    const opens = gate === undefined ? "" : ` · ${opensWords(gate)}`;
    return (
      <PickRow
        key={row.id}
        {...row.look}
        name={row.name}
        note={`after ${stageName(row.stage)}${opens}`}
        noteKnown={`after ${row.stage}${opens}`}
        end={<RowEnd waiting={row.waiting} />}
        onPick={() => props.onSelect(row.id)}
      />
    );
  });
}

export function Whole(props: PaneProps) {
  const { map, blueprint, reads, live, onSelect, checkpoints } = props;
  const gates = gatesOf(blueprint, live);
  const routes = [...reads.values()].flatMap((read) => read.routes);
  const base = map.components.find((c) => c.kind === "blueprint")?.ref;
  const stages = plural(blueprint.stages.length, "stage");
  return (
    <Inspector
      label="About the blueprint"
      shows="whole"
      title={map.factory.name}
      mono={false}
      sub={[
        base === undefined ? undefined : `Extends ${base}`,
        stages,
        plural(routes.length, "route"),
      ]
        .filter(Boolean)
        .join(" · ")}
      tile={<StageTile icon="blueprint" />}
      onClose={props.onClose}
    >
      <Views
        views={[
          [
            "Overview",
            <>
              <InfoNote>
                This view reads the factory's files. Change them in your editor;
                the page reads them again when it is opened.
              </InfoNote>
              <Fold title="Stages" count={blueprint.stages.length} open>
                {listed(blueprint, reads, live).map(({ title, rows }) => (
                  <Part key={title} label={title}>
                    {rows.map((row) => (
                      <PickRow
                        key={row.id}
                        {...row.look}
                        name={row.name}
                        known={row.known}
                        depth={row.depth}
                        leads={row.leads}
                        count={row.count}
                        mark={row.mark}
                        onPick={() => onSelect(row.id)}
                      />
                    ))}
                  </Part>
                ))}
              </Fold>
              {gates.length > 0 && (
                <Fold title="Human gates" count={gates.length} open>
                  <GateRows
                    rows={gates}
                    blueprint={blueprint}
                    onSelect={onSelect}
                  />
                  <FoldLater title="Autonomy" />
                </Fold>
              )}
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
              {checkpoints ? (
                <CheckpointsPane {...paneOf(checkpoints)} />
              ) : (
                <FoldLater title="Checkpoints" />
              )}
              <FoldLater title="Permissions" />
              <FoldLater title="Reviewers" />
              <FoldLater title="Gate owners" />
              <FoldLater title="Components" />
            </>,
          ],
          [
            "Tasks",
            <Positions
              key="tasks"
              factory={map.factory.id}
              live={live}
              failed={props.liveFailed}
            />,
            live?.positions.length,
          ],
        ]}
      />
    </Inspector>
  );
}
