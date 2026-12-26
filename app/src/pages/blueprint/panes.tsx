/**
 * What the panel says of what is chosen in the drawing: the whole blueprint, a stage, a scope, a
 * gate, the start or the end. Everything is read from the factory's files; what the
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
import { Callout, CalloutLink, Stats } from "../../kit/inspector-parts.tsx";
import { titledOf, titleLine } from "../../data/title.ts";
import { taskAddress } from "../../shell/address.ts";
import { END, lookOfGate, START } from "./looks.ts";
import { type Chosen, gateId, gatesOf, plural, stageId } from "./model.ts";
import {
  opensWords,
  type PaneProps,
  Prompt,
  Prose,
  Views,
  Ways,
} from "./pane-parts.tsx";
import { StagePane } from "./pane-stage.tsx";
import type { GateData, StageData } from "./reads.ts";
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

function GatePane(
  props: PaneProps & { readonly stage: StageData; readonly gate: GateData },
) {
  const { map, blueprint, live, stage, gate, onSelect } = props;
  const id = gateId(stage.name, gate.name);
  const all = gatesOf(blueprint, live);
  const others = all.filter(
    (row) => row.scope === stage.scope && row.id !== id,
  );
  return (
    <Inspector
      label={`About the gate ${gate.name}`}
      shows={id}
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
              {all.find((row) => row.id === id)?.waiting !== 0 && (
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

function TerminalPane(props: PaneProps & { readonly kind: "start" | "end" }) {
  const start = props.kind === "start";
  const routes = (props.reads.get("root")?.routes ?? []).filter((route) =>
    start ? route.source === "start" : route.target === "end",
  );
  return (
    <Inspector
      label={start ? "About the start" : "About the end"}
      shows={props.kind}
      title={start ? "Start" : "End"}
      mono={false}
      sub={start ? "Entry point." : "A task that arrives here is complete."}
      tile={<StageTile {...(start ? START : END)} />}
      onClose={props.onClose}
    >
      <Ways
        {...props}
        title={start ? "Goes on to" : "Comes from"}
        routes={routes}
      />
    </Inspector>
  );
}

/** The panel for what is chosen; for nothing, or for something that is not there, the whole. */
export function Pane(
  props: PaneProps & { readonly chosen: Chosen | undefined },
) {
  const { chosen } = props;
  if (chosen === undefined) return <Whole {...props} />;
  if (chosen.kind !== "stage")
    return <TerminalPane {...props} kind={chosen.kind} />;
  const { stage, gate } = chosen;
  return gate === undefined ? (
    <StagePane {...props} stage={stage} />
  ) : (
    <GatePane {...props} stage={stage} gate={gate} />
  );
}
