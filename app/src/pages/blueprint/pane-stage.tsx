/** The panel of a stage, and of a scope: what it does, how it is set up, and the tasks at it. */
import { NotBuiltYet } from "../../kit/button.tsx";
import { Icon } from "../../kit/icon.tsx";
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
import type { DrawnEdge, DrawnNode } from "./layout/geometry.ts";
import { gateId, stageId } from "./layout/layout.ts";
import { lookOfGate, lookOfStage, lookWords } from "./looks.ts";
import { listed, plural, transitionsOf } from "./model.ts";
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

const SESSION = {
  worker: "One conversation for the task",
  fresh: "A new conversation at each visit",
} as const;

function runsOn(stage: StageData): string {
  if (stage.reviewers !== undefined)
    return "The reviewer is chosen for each task";
  return [stage.adapter, stage.model, stage.reasoningLevel]
    .filter(Boolean)
    .join(" · ");
}

function Config(props: {
  readonly stage: StageData;
  readonly worker: string;
  readonly outgoing: readonly DrawnEdge[];
  readonly onSelect: PaneProps["onSelect"];
}) {
  const { stage, worker, outgoing } = props;
  const leaf = stage.kind === "leaf";
  const chosen = lookWords(stage);
  return (
    <>
      <IconField
        {...lookOfStage(stage)}
        name={chosen.name}
        note={chosen.from}
        action={
          <NotBuiltYet text="Change" about={`the icon of ${stage.name}`} />
        }
      />
      <FieldCard label={leaf ? "Worker" : "Orchestrated by"}>
        <Icon name="worker" />
        {worker}
      </FieldCard>
      <FieldCard label="Runs on">{runsOn(stage)}</FieldCard>
      <FieldCard label="Session">
        {SESSION[stage.conversation]} · {stage.session}
      </FieldCard>
      <FieldCard label="Limits">
        {plural(stage.maxVisits, "visit")} ·{" "}
        {plural(stage.maxAttempts, "attempt")}
      </FieldCard>
      {stage.review !== undefined && (
        <FieldCard label="Review">
          Reviews the change, up to{" "}
          {Math.round(stage.review.maxDiffBytes / 1000).toLocaleString("en-US")}{" "}
          kB of it
        </FieldCard>
      )}
      {stage.proofPlan !== undefined && (
        <FieldCard label="Proof plan">
          Approved at the gate {stage.proofPlan.gate}
        </FieldCard>
      )}
      {stage.collectsEvidence === true && (
        <FieldCard label="Evidence">Collected at this stage</FieldCard>
      )}
      {stage.importedFrom !== undefined && (
        <FieldCard label="Comes from">{stage.importedFrom}</FieldCard>
      )}
      {leaf && (
        <Fold title="Prompt" open>
          <Prompt text={stage.prompt} />
        </Fold>
      )}
      <Fold title="Transitions" count={outgoing.length} open>
        <TransitionRows edges={outgoing} numbered onSelect={props.onSelect} />
      </Fold>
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
      <Fold title="Inputs">
        <Prose text={stage.inputs} />
      </Fold>
      <Fold title="Outputs">
        <Prose text={stage.outputs} />
      </Fold>
      <FoldLater title="Permissions" />
      {stage.reviewers !== undefined && <FoldLater title="Reviewers" />}
    </>
  );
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
  const nested = listed(blueprint, drawing).filter((row) =>
    scope?.stages.some((name) => stageId(name) === row.id),
  );
  const gates = (
    <Fold title="Human gates" count={stage.gates.length} open={leaf}>
      {stage.gates.length === 0 && <PanelNote>None.</PanelNote>}
      {stage.gates.map((gate) => (
        <PickRow
          key={gate.name}
          {...lookOfGate(gate)}
          name={gate.name}
          note={opensWords(gate)}
          onPick={() => onSelect(gateId(stage.name, gate.name))}
        />
      ))}
    </Fold>
  );
  const overview = leaf ? (
    <>
      {stage.description !== undefined && (
        <PanelNote>{stage.description}</PanelNote>
      )}
      <Fold title="Prompt" open>
        <Prompt text={stage.prompt} />
      </Fold>
      <Fold title="Transitions" count={outgoing.length}>
        <TransitionRows edges={outgoing} numbered onSelect={onSelect} />
      </Fold>
      <Fold title="Outputs">
        <Prose text={stage.outputs} />
      </Fold>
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
            leads={row.leads}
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
      label={`About the stage ${stage.name}`}
      shows={node.id}
      title={stage.displayName ?? stage.name}
      sub={`Orchestrated by ${worker}`}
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
          ],
        ]}
      />
    </Inspector>
  );
}
