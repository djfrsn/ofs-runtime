/** The panel of a stage, and of a scope: what it does, how it is set up, and the tasks at it. */
import type { ReactNode } from "react";
import { NotBuiltYet } from "../../kit/button.tsx";
import { IconField } from "../../kit/icon-field.tsx";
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
  Overline,
  RowEnd,
  Stats,
  WorkerCard,
} from "../../kit/inspector-parts.tsx";
import type { DrawnEdge, DrawnNode } from "./layout/geometry.ts";
import { gateId, stageId } from "./layout/layout.ts";
import { lookOfGate, lookOfStage, lookWords } from "./looks.ts";
import { gatesOf, listed, transitionsOf } from "./model.ts";
import {
  opensWords,
  type PaneProps,
  Positions,
  Prompt,
  Prose,
  TransitionRows,
  Views,
  Visits,
} from "./pane-parts.tsx";
import type { StageData } from "./reads.ts";
import { stageName } from "../../kit/stage-words.ts";

const SESSION = {
  worker: "One conversation for the task",
  fresh: "A new conversation at each visit",
} as const;

function runsOn(stage: StageData): string[] {
  if (stage.reviewers !== undefined)
    return ["The reviewer is chosen for each task"];
  return [stage.adapter, stage.model, stage.reasoningLevel ?? ""].filter(
    (word) => word !== "",
  );
}

/** What the design has no card for, as the factory's files set it: a list that folds. */
function Settings({ stage }: { readonly stage: StageData }) {
  const rows: (readonly [string, string])[] = [
    ["Session", `${SESSION[stage.conversation]} · ${stage.session}`],
  ];
  if (stage.review !== undefined)
    rows.push([
      "Review",
      `Reviews the change, up to ${Math.round(stage.review.maxDiffBytes / 1000).toLocaleString("en-US")} kB of it`,
    ]);
  if (stage.proofPlan !== undefined)
    rows.push(["Proof plan", `Approved at the gate ${stage.proofPlan.gate}`]);
  if (stage.collectsEvidence === true)
    rows.push(["Evidence", "Collected at this stage"]);
  if (stage.importedFrom !== undefined)
    rows.push(["Comes from", stage.importedFrom]);
  return (
    <Fold title="Settings" count={rows.length}>
      {rows.map(([label, value]) => (
        <FieldCard key={label} label={label}>
          <span>{value}</span>
        </FieldCard>
      ))}
    </Fold>
  );
}

function Config(props: {
  readonly stage: StageData;
  readonly worker: string;
  readonly outgoing: readonly DrawnEdge[];
  readonly gates: ReactNode;
  readonly onSelect: PaneProps["onSelect"];
}) {
  const { stage, worker, outgoing } = props;
  const leaf = stage.kind === "leaf";
  const chosen = lookWords(stage);
  return (
    <>
      <Overline>{leaf ? "Worker" : "Orchestrated by"}</Overline>
      <WorkerCard name={worker} chips={runsOn(stage)} />
      {leaf && (
        <Fold title="Prompt" open>
          <Prompt text={stage.prompt} />
        </Fold>
      )}
      <Fold
        title="Transitions"
        count={outgoing.length}
        note="in priority order"
        open
      >
        <TransitionRows edges={outgoing} numbered onSelect={props.onSelect} />
      </Fold>
      <Fold title="Inputs" open>
        <Prose text={stage.inputs} />
      </Fold>
      <Fold title="Outputs" open>
        <Prose text={stage.outputs} />
      </Fold>
      {props.gates}
      <Fold title="Checks" count={stage.checks.length}>
        {stage.checks.length === 0 && <PanelNote>None.</PanelNote>}
        {stage.checks.map((check) => (
          <PickRow
            key={check.name}
            icon="check"
            name={check.name}
            note={`${check.run} · at most ${check.timeoutSeconds} s`}
          />
        ))}
      </Fold>
      <Fold title="Icon" note={chosen.name}>
        <IconField
          {...lookOfStage(stage)}
          name={chosen.name}
          note={chosen.from}
          action={
            <NotBuiltYet
              text="Change"
              about={`the icon of ${stageName(stage.name)}`}
            />
          }
        />
      </Fold>
      <Settings stage={stage} />
      <FoldLater title="Entry conditions" />
      <FoldLater title="Exit conditions" />
      <FoldLater title="Permissions" />
      {stage.reviewers !== undefined && <FoldLater title="Reviewers" />}
      <Stats
        items={[
          {
            label: "Max visits",
            value: String(stage.maxVisits),
            note: "of a task",
          },
          {
            label: "Max attempts",
            value: String(stage.maxAttempts),
            note: "per visit",
          },
        ]}
      />
    </>
  );
}

/** The figures of a stage: what is known, and what the control room cannot say yet. */
const Figures = (props: {
  readonly live: PaneProps["live"];
  readonly tasks: number | undefined;
}) => (
  <Stats
    items={[
      {
        label: "Tasks",
        value:
          props.live === undefined
            ? undefined
            : (props.tasks ?? 0).toLocaleString("en-US"),
      },
      { label: "Median time" },
      { label: "Sent back" },
    ]}
  />
);

/** For a stage no task has come to: that it is so, and the transitions that lead to it. */
function WayIn(props: {
  readonly stage: StageData;
  readonly transitions: readonly DrawnEdge[];
  readonly live: PaneProps["live"];
  readonly onSelect: PaneProps["onSelect"];
}) {
  const { stage, live } = props;
  // Nothing is claimed before the read is there; a stage it does not name was never entered.
  if (live === undefined || (live.stages[stage.name]?.entries ?? 0) > 0)
    return null;
  const arriving = props.transitions.filter(
    (e) => e.scope === stage.scope && e.target === stage.name,
  );
  return (
    <Fold title="No task yet" count={arriving.length} open>
      <PanelNote>
        No task of this factory has come to this stage. One comes when:
      </PanelNote>
      <TransitionRows edges={arriving} onSelect={props.onSelect} />
    </Fold>
  );
}

/** The line under a stage's name: what it is, where, and who does its work. */
function subOf(
  stage: StageData,
  worker: string,
  name: (stage: string) => string,
): string {
  const where = stage.scope === "root" ? "" : ` in ${name(stage.scope)}`;
  return stage.kind === "leaf"
    ? `Stage${where} · worker ${worker}`
    : `Scope${where} · orchestrated by ${worker}`;
}

export function StagePane(props: PaneProps & { readonly node: DrawnNode }) {
  const { map, blueprint, drawing, node, onSelect } = props;
  const stage = blueprint.stages.find((s) => s.name === node.stage);
  // A box of a stage is drawn from the blueprint's own stage, so it is there.
  if (stage === undefined) return null;
  const scope = blueprint.scopes.find((s) => s.name === stage.name);
  const leaf = stage.kind === "leaf";
  const worker = leaf ? stage.worker : (scope?.worker ?? stage.worker);
  const transitions = transitionsOf(drawing);
  const outgoing = transitions.filter(
    (e) => e.scope === stage.scope && e.source === stage.name,
  );
  const entries = transitions.filter(
    (e) => e.scope === stage.name && e.source === "start",
  );
  const nested = listed(blueprint, drawing, props.live).filter((row) =>
    scope?.stages.some((name) => stageId(name) === row.id),
  );
  const waiting = gatesOf(blueprint, props.live).filter(
    (row) => row.stage === stage.name,
  );
  const gates = (
    <Fold title="Human gates" count={stage.gates.length} open>
      {stage.gates.length === 0 && <PanelNote>None.</PanelNote>}
      {stage.gates.map((gate) => (
        <PickRow
          key={gate.name}
          {...lookOfGate(gate)}
          name={gate.name}
          note={opensWords(gate)}
          end={
            <RowEnd
              waiting={waiting.find((row) => row.name === gate.name)?.waiting}
            />
          }
          onPick={() => onSelect(gateId(stage.name, gate.name))}
        />
      ))}
    </Fold>
  );
  const tasks = props.live?.stages[stage.name]?.tasks;
  const overview = leaf ? (
    <>
      <Figures live={props.live} tasks={tasks} />
      <PanelNote>
        {stage.description ??
          "The factory's file has no description of this stage."}
      </PanelNote>
      <WayIn
        stage={stage}
        transitions={transitions}
        live={props.live}
        onSelect={onSelect}
      />
      {gates}
      <FoldLater title="Entry conditions" />
      <FoldLater title="Exit conditions" />
    </>
  ) : (
    <>
      <PanelNote>
        {stage.description ??
          "The stages in it run under one worker, which chooses the way between them."}
      </PanelNote>
      <Fold title="Nested stages" count={nested.length} open>
        {nested.map((row) => (
          <PickRow
            key={row.id}
            {...row.look}
            name={row.name}
            known={row.known}
            leads={row.leads}
            count={row.count}
            mark={row.mark}
            onPick={() => onSelect(row.id)}
          />
        ))}
      </Fold>
      <Fold title="Entry transitions" count={entries.length}>
        <TransitionRows edges={entries} numbered onSelect={onSelect} />
      </Fold>
      <Fold title="Transitions" count={outgoing.length}>
        <TransitionRows edges={outgoing} numbered onSelect={onSelect} />
      </Fold>
      {gates}
      <FoldLater title="Entry conditions" />
      <FoldLater title="Exit conditions" />
    </>
  );
  return (
    <Inspector
      label={`About the stage ${stage.displayName ?? stageName(stage.name)}`}
      shows={node.id}
      title={stage.displayName ?? stageName(stage.name)}
      known={stage.name}
      sub={subOf(stage, worker, stageName)}
      subKnown={subOf(stage, worker, String)}
      tile={<StageTile {...lookOfStage(stage)} />}
      onClose={props.onClose}
    >
      <Views
        views={[
          ["Overview", overview],
          [
            "Config",
            <Config
              key="config"
              stage={stage}
              worker={worker}
              outgoing={outgoing}
              gates={gates}
              onSelect={onSelect}
            />,
          ],
          [
            "Tasks",
            <>
              <Fold title="Here now" open>
                <Positions
                  factory={map.factory.id}
                  live={props.live}
                  failed={props.liveFailed}
                  stage={stage.name}
                />
              </Fold>
              <Fold title="Entered last" open>
                <Visits factory={map.factory.id} stage={stage.name} />
              </Fold>
            </>,
            tasks,
          ],
        ]}
      />
    </Inspector>
  );
}
