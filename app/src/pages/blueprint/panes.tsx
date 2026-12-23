/**
 * What the panel says of what is chosen in the drawing: the whole blueprint, a stage, a scope, a
 * gate, a transition, the start or the end. Everything is read from the factory's files; what the
 * design shows and the files or the API do not have is at its place, switched off.
 */
import {
  FieldCard,
  Fold,
  FoldLater,
  Inspector,
  PanelNote,
  PickRow,
  StageTile,
} from "../../kit/inspector.tsx";
import type { DrawnEdge, DrawnNode } from "./layout/geometry.ts";
import { stageId } from "./layout/layout.ts";
import { lookOf, lookOfGate } from "./looks.ts";
import { transitionName, transitionsOf } from "./model.ts";
import {
  type PaneProps,
  Prompt,
  Prose,
  TransitionRows,
  Views,
} from "./pane-parts.tsx";
import { StagePane } from "./pane-stage.tsx";
import { Whole } from "./pane-whole.tsx";

function GatePane(props: PaneProps & { readonly node: DrawnNode }) {
  const { blueprint, node, onSelect } = props;
  const stage = blueprint.stages.find((s) => s.name === node.stage);
  const gate = stage?.gates.find((g) => g.name === node.gate);
  if (stage === undefined || gate === undefined) return <Whole {...props} />;
  return (
    <Inspector
      label={`About the gate ${gate.name}`}
      shows={node.id}
      title={gate.name}
      sub={`Human gate of ${stage.name}. A task waits here for a person.`}
      tile={<StageTile {...lookOfGate(gate)} />}
      back={{
        label: `${stage.name} › ${gate.name}`,
        onClick: () => onSelect(stageId(stage.name)),
      }}
      onClose={props.onClose}
    >
      <Views
        views={[
          [
            "Overview",
            <>
              <FieldCard label={gate.opens === "when" ? "Opens when" : "Opens"}>
                <span>
                  {gate.opens === "when"
                    ? (gate.when ?? "")
                    : gate.opens === "openIf"
                      ? "When a command says so"
                      : "Each time a task leaves the stage"}
                </span>
              </FieldCard>
              {gate.openIf !== undefined && (
                <FieldCard label="The command that decides">
                  {gate.openIf}
                </FieldCard>
              )}
              <Fold title="Prompt" open>
                <Prompt text={gate.prompt} />
              </Fold>
              <Fold title="Outputs" open>
                <Prose text={gate.outputs} />
              </Fold>
              <Fold title="Answers" count={gate.answers?.length}>
                {gate.answers === undefined ? (
                  <PanelNote>Any answer is taken.</PanelNote>
                ) : (
                  gate.answers.map((answer) => (
                    <PickRow key={answer} icon="check" name={answer} />
                  ))
                )}
              </Fold>
              <FoldLater title="Who may answer" />
              <FoldLater title="Answered so far" />
            </>,
          ],
        ]}
      />
    </Inspector>
  );
}

function TransitionPane(props: PaneProps & { readonly edge: DrawnEdge }) {
  const { drawing, edge, onSelect } = props;
  const siblings = transitionsOf(drawing).filter(
    (e) => e.scope === edge.scope && e.source === edge.source,
  );
  return (
    <Inspector
      label={`About the transition ${transitionName(edge)}`}
      shows={edge.id}
      title={transitionName(edge)}
      sub={edge.back ? "Transition · leads back" : "Transition"}
      tile={<StageTile icon="transition" />}
      onClose={props.onClose}
    >
      <Views
        views={[
          [
            "Overview",
            <>
              <FieldCard label="Transition start">{edge.source}</FieldCard>
              <FieldCard label="Transition end">{edge.target}</FieldCard>
              <FieldCard label="Transition rule">
                <span>
                  {edge.when ??
                    "No condition. It is taken when no rule before it holds."}
                </span>
              </FieldCard>
              <Fold title="Transition priority" count={siblings.length} open>
                <TransitionRows
                  edges={siblings}
                  viewing={edge.id}
                  numbered
                  onSelect={onSelect}
                />
              </Fold>
              <FoldLater title="Times taken" />
            </>,
          ],
        ]}
      />
    </Inspector>
  );
}

function TerminalPane(props: PaneProps & { readonly node: DrawnNode }) {
  const { blueprint, drawing, node, onSelect } = props;
  const start = node.kind === "start";
  const edges = transitionsOf(drawing).filter((e) =>
    start ? e.from === node.id : e.to === node.id,
  );
  return (
    <Inspector
      label={start ? "About the start" : "About the end"}
      shows={node.id}
      title={node.label}
      mono={false}
      sub={start ? "Entry point." : "A task that arrives here is complete."}
      tile={<StageTile {...lookOf(node, blueprint)} />}
      onClose={props.onClose}
    >
      <Views
        views={[
          [
            "Overview",
            <Fold
              key="edges"
              title={start ? "Outgoing transitions" : "Incoming transitions"}
              count={edges.length}
              open
            >
              <TransitionRows
                edges={edges}
                numbered={start}
                onSelect={onSelect}
              />
            </Fold>,
          ],
        ]}
      />
    </Inspector>
  );
}

/** The panel for what is chosen; for nothing, or for something that is not there, the whole. */
export function Pane(props: PaneProps) {
  const { drawing, selected } = props;
  const node = drawing.nodes.find((n) => n.id === selected && !n.port);
  const edge = transitionsOf(drawing).find((e) => e.id === selected);
  if (edge !== undefined) return <TransitionPane {...props} edge={edge} />;
  if (node === undefined) return <Whole {...props} />;
  if (node.kind === "gate") return <GatePane {...props} node={node} />;
  if (node.kind === "start" || node.kind === "end")
    return <TerminalPane {...props} node={node} />;
  return <StagePane {...props} node={node} />;
}
