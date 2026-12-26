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
  Answers,
  Overline,
  RowEnd,
  Stats,
  WorkerCard,
} from "../../kit/inspector-parts.tsx";
import type { Route } from "./layout/routes.ts";
import { lookOfGate, lookOfStage, lookWords } from "./looks.ts";
import { gateId, gatesOf, labelOf, listed } from "./model.ts";
import {
  opensWords,
  type PaneProps,
  Positions,
  Priority,
  Prompt,
  Prose,
  Views,
  Visits,
  Ways,
} from "./pane-parts.tsx";
import type { GateData, StageData } from "./reads.ts";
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
  /** The ways the file declares, as a list in the order they are tried. */
  readonly priority: ReactNode;
  readonly ways: number;
  readonly gates: ReactNode;
}) {
  const { stage, worker } = props;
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
      <Fold title="Goes on to" count={props.ways} note="in priority order" open>
        {props.priority}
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

/** Nothing is claimed before the read is there; a stage it does not name was never entered. */
const NoTaskYet = (props: {
  readonly stage: StageData;
  readonly live: PaneProps["live"];
}) =>
  props.live === undefined ||
  (props.live.stages[props.stage.name]?.entries ?? 0) > 0 ? null : (
    <PanelNote>No task of this factory has come to this stage.</PanelNote>
  );

/** What a gate of the stage means for a task that comes to it. */
function asksWords(gate: GateData): string {
  if (gate.picksRoute === true) return "A person decides";
  return gate.opens === "always"
    ? "Asks a person each time"
    : "Asks a person only when needed";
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

export function StagePane(props: PaneProps & { readonly stage: StageData }) {
  const { map, blueprint, reads, stage, live, onSelect } = props;
  const scope = blueprint.scopes.find((s) => s.name === stage.name);
  const leaf = stage.kind === "leaf";
  const worker = leaf ? stage.worker : (scope?.worker ?? stage.worker);
  const routes = reads.get(stage.scope)?.routes ?? [];
  const leaves = routes.filter((route) => route.source === stage.name);
  const comes = (route: Route) =>
    route.target === stage.name && route.source !== stage.name;
  const declared = leaves.filter((route) => route.by === "edge");
  const nested = listed(blueprint, reads, live, stage.name).flatMap((group) =>
    group.rows.filter((row) => row.depth === 0),
  );
  const waiting = gatesOf(blueprint, live).filter(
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
  const tasks = live?.stages[stage.name]?.tasks;
  const overview = (
    <>
      <PanelNote>
        {stage.description ??
          (leaf
            ? "The factory's file has no description of this stage."
            : "The stages in it run under one worker, which chooses the way between them.")}
      </PanelNote>
      {leaf && <NoTaskYet stage={stage} live={live} />}
      {stage.gates.map((gate) => (
        <Answers
          key={gate.name}
          title={asksWords(gate)}
          answers={gate.answers ?? []}
        />
      ))}
      <Ways
        {...props}
        title="Goes on to"
        routes={leaves.filter((route) => !route.back)}
      />
      <Ways
        {...props}
        title="Goes back to"
        routes={leaves.filter((route) => route.back)}
      />
      <Ways {...props} title="Comes from" routes={routes.filter(comes)} />
      {leaf ? (
        <Figures live={live} tasks={tasks} />
      ) : (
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
      )}
      {gates}
      <FoldLater title="Entry conditions" />
      <FoldLater title="Exit conditions" />
    </>
  );
  return (
    <Inspector
      label={`About the stage ${labelOf(stage)}`}
      shows={stage.name}
      title={labelOf(stage)}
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
              priority={<Priority {...props} routes={declared} />}
              ways={declared.length}
              gates={gates}
            />,
          ],
          [
            "Tasks",
            <>
              <Fold title="Here now" open>
                <Positions
                  factory={map.factory.id}
                  live={live}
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
