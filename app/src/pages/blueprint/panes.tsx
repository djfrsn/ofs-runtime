/**
 * What the panel says of what is chosen in the drawing: the whole blueprint, a stage, a scope, a
 * gate, a transition, the start or the end. Everything is read from the factory's files; what the
 * design shows and the files or the API do not have is at its place, switched off.
 */
import { agoText } from "../../kit/format.ts";
import {
  FieldCard,
  Fold,
  FoldLater,
  Inspector,
  PanelNote,
  PickRow,
  StageTile,
} from "../../kit/inspector.tsx";
import {
  Callout,
  CalloutLink,
  InfoNote,
  RuleCard,
  Stats,
  WayArrow,
  WayCard,
} from "../../kit/inspector-parts.tsx";
import { titledOf, titleLine } from "../../data/title.ts";
import { taskAddress } from "../../shell/address.ts";
import type { DrawnEdge, DrawnNode } from "./layout/geometry.ts";
import { stageId } from "./layout/layout.ts";
import { lookOf, lookOfGate } from "./looks.ts";
import {
  gatesOf,
  plural,
  tasksText,
  transitionKnown,
  transitionName,
  transitionsOf,
} from "./model.ts";
import {
  opensWords,
  type PaneProps,
  Prompt,
  Prose,
  TransitionRows,
  Views,
} from "./pane-parts.tsx";
import { StagePane } from "./pane-stage.tsx";
import type { GateData } from "./reads.ts";
import { GateRows, Whole } from "./pane-whole.tsx";
import { StageName } from "../../kit/stage-name.tsx";
import { stageName } from "../../kit/stage-words.ts";

/** That a task waits at a gate now: the one that came last, with the way to it. */
function Waiting(props: {
  readonly factory: string;
  readonly stage: string;
  readonly live: PaneProps["live"];
}) {
  const { live } = props;
  const waiting =
    live?.positions.filter(
      (p) => p.stage === props.stage && p.status === "waiting_gate",
    ) ?? [];
  const [first] = waiting;
  if (first === undefined || live === undefined) return null;
  const since =
    first.since === undefined
      ? []
      : [`waiting ${agoText(first.since, live.now)}`];
  return (
    <Callout
      tone="waiting"
      title={`Waiting here now: ${plural(waiting.length, "task")}`}
      text={[titleLine(titledOf(first)), ...since].join(" · ")}
      end={
        <CalloutLink href={taskAddress(props.factory, first.id)}>
          Review
        </CalloutLink>
      }
    />
  );
}

/** When a gate opens, where its file says more than "each time". */
const Opens = ({ gate }: { readonly gate: GateData }) => (
  <>
    {gate.opens === "when" && (
      <FieldCard label="Opens when">
        <span>{gate.when ?? ""}</span>
      </FieldCard>
    )}
    {gate.openIf !== undefined && (
      <FieldCard label="The command that decides">{gate.openIf}</FieldCard>
    )}
  </>
);

function GatePane(props: PaneProps & { readonly node: DrawnNode }) {
  const { map, blueprint, live, node, onSelect } = props;
  const stage = blueprint.stages.find((s) => s.name === node.stage);
  const gate = stage?.gates.find((g) => g.name === node.gate);
  if (stage === undefined || gate === undefined) return <Whole {...props} />;
  const all = gatesOf(blueprint, live);
  const others = all.filter(
    (row) => row.scope === stage.scope && row.id !== node.id,
  );
  return (
    <Inspector
      label={`About the gate ${gate.name}`}
      shows={node.id}
      title={gate.name}
      sub={`Human gate after ${stageName(stage.name)} · ${opensWords(gate)}`}
      subKnown={`Human gate after ${stage.name} · ${opensWords(gate)}`}
      tile={<StageTile {...lookOfGate(gate)} />}
      back={{
        label: (
          <span>
            <StageName plain id={stage.name} /> › {gate.name}
          </span>
        ),
        onClick: () => onSelect(stageId(stage.name)),
      }}
      onClose={props.onClose}
    >
      <Views
        later={["Tasks"]}
        views={[
          [
            "Overview",
            <>
              <Callout
                tone="gate"
                icon="gate"
                title="Human gate"
                text="Pauses the task until a person answers"
              />
              {all.find((row) => row.id === node.id)?.waiting !== 0 && (
                <Waiting
                  factory={map.factory.id}
                  stage={stage.name}
                  live={live}
                />
              )}
              <Opens gate={gate} />
              <Fold title="Prompt" open>
                <Prompt text={gate.prompt} />
              </Fold>
              <Fold title="Answers" count={gate.answers?.length} open>
                {gate.answers === undefined ? (
                  <PanelNote>Any answer is taken.</PanelNote>
                ) : (
                  gate.answers.map((answer) => (
                    <PickRow key={answer} icon="check" name={answer} />
                  ))
                )}
              </Fold>
              <Fold title="Outputs" open>
                <Prose text={gate.outputs} />
              </Fold>
              <Fold title="Last 30 days" open>
                <Stats
                  items={[
                    { label: "Answered" },
                    { label: "Median wait" },
                    { label: "With changes" },
                  ]}
                />
              </Fold>
              {others.length > 0 && (
                <Fold
                  title={
                    stage.scope === "root"
                      ? "Other gates"
                      : `Other gates in ${stageName(stage.scope)}`
                  }
                  known={
                    stage.scope === "root"
                      ? undefined
                      : `Other gates in ${stage.scope}`
                  }
                  count={others.length}
                  open
                >
                  <GateRows
                    rows={others}
                    blueprint={blueprint}
                    onSelect={onSelect}
                  />
                  <FoldLater title="Autonomy" />
                </Fold>
              )}
              <FoldLater title="Who may answer" />
            </>,
          ],
        ]}
      />
    </Inspector>
  );
}

/** One end of a transition: a stage with its tile, the start or the end of its scope. */
function End(props: {
  readonly label: string;
  readonly node: DrawnNode | undefined;
  readonly pane: PaneProps;
}) {
  const { node, pane } = props;
  if (node === undefined) return null;
  const tasks =
    node.kind === "stage" && pane.live !== undefined
      ? pane.live.stages[node.stage ?? ""]?.tasks
      : undefined;
  return (
    <WayCard
      label={props.label}
      tile={<StageTile {...lookOf(node, pane.blueprint)} small />}
      name={node.label}
      known={node.stage}
      where={
        node.scope === "root" ? undefined : (
          <>
            in <StageName plain id={node.scope} />
          </>
        )
      }
      count={tasks === undefined ? undefined : tasksText(tasks)}
      onPick={() => pane.onSelect(node.id)}
    />
  );
}

function TransitionPane(props: PaneProps & { readonly edge: DrawnEdge }) {
  const { blueprint, drawing, edge, onSelect } = props;
  const siblings = transitionsOf(drawing).filter(
    (e) => e.scope === edge.scope && e.source === edge.source,
  );
  const byId = (id: string) => drawing.nodes.find((n) => n.id === id);
  const from = byId(edge.source === "start" ? edge.from : stageId(edge.source));
  const through = byId(edge.from);
  const scope = blueprint.scopes.find((s) => s.name === edge.scope);
  const subWith = (scopeName: string) =>
    [
      edge.scope === "root" ? "Transition" : `Transition in ${scopeName}`,
      through?.kind === "gate"
        ? `passes through the ${through.label} gate`
        : undefined,
      edge.back ? "leads back" : undefined,
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <Inspector
      label={`About the transition ${transitionName(edge)}`}
      shows={edge.id}
      title={transitionName(edge)}
      known={transitionKnown(edge)}
      sub={subWith(stageName(edge.scope))}
      subKnown={subWith(edge.scope)}
      tile={<StageTile icon="transition" hue="tile-blue" />}
      onClose={props.onClose}
    >
      <Views
        views={[
          [
            "Overview",
            <>
              <End label="Transition start" node={from} pane={props} />
              <WayArrow />
              <End label="Transition end" node={byId(edge.to)} pane={props} />
              <RuleCard
                label="Transition rule"
                rule={
                  edge.when ??
                  "No condition. It is taken when no rule before it holds."
                }
              />
              <Stats items={[{ label: "Taken" }, { label: "Last taken" }]} />
              <Fold
                title="Transition priority"
                count={siblings.length}
                note={
                  <>
                    from <StageName plain id={edge.source} />
                  </>
                }
                open
              >
                <TransitionRows
                  edges={siblings}
                  viewing={edge.id}
                  numbered
                  onSelect={onSelect}
                />
              </Fold>
              {scope !== undefined && (
                <InfoNote icon="worker">
                  <strong>How it is chosen:</strong> by{" "}
                  <code>{scope.worker}</code>. When{" "}
                  <StageName plain id={edge.source} /> ends, the rules are tried
                  from the top and the first that holds is taken.
                </InfoNote>
              )}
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
  const node = drawing.nodes.find((n) => n.id === selected);
  const edge = transitionsOf(drawing).find((e) => e.id === selected);
  if (edge !== undefined) return <TransitionPane {...props} edge={edge} />;
  if (node === undefined) return <Whole {...props} />;
  if (node.kind === "gate") return <GatePane {...props} node={node} />;
  if (node.kind === "start" || node.kind === "end")
    return <TerminalPane {...props} node={node} />;
  return <StagePane {...props} node={node} />;
}
