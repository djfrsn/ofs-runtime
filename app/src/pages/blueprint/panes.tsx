/**
 * What the panel says of what is chosen in the drawing: the whole blueprint, a stage, a scope, a
 * gate, a transition, the start or the end. Everything is read from the factory's files; what the
 * design shows and the files or the API do not have is at its place, switched off.
 */
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { Button } from "../../kit/button.tsx";
import { InPlace } from "../../kit/data-state.tsx";
import { agoText } from "../../kit/format.ts";
import { Icon } from "../../kit/icon.tsx";
import {
  FieldCard,
  Finding,
  Fold,
  FoldLater,
  Inspector,
  PanelNote,
  PickRow,
  StageTile,
  Written,
} from "../../kit/inspector.tsx";
import { Tabs } from "../../kit/tabs.tsx";
import { Markdown } from "../../markdown.tsx";
import { taskAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import type { Drawing, DrawnEdge, DrawnNode } from "./layout/geometry.ts";
import { gateId, stageId } from "./layout/layout.ts";
import {
  listed,
  lookOf,
  lookOfStage,
  plural,
  transitionName,
  transitionsOf,
} from "./model.ts";
import {
  type BlueprintData,
  type DiagnosticData,
  type FactoryMapData,
  type GateData,
  type LiveData,
  type StageData,
  visitsQuery,
} from "./reads.ts";

export interface PaneProps {
  readonly map: FactoryMapData;
  readonly blueprint: BlueprintData;
  readonly drawing: Drawing;
  /** Absent until it is read, and when it cannot be. */
  readonly live: LiveData | undefined;
  readonly liveFailed: boolean;
  readonly selected: string | undefined;
  readonly onSelect: (id: string | undefined) => void;
  readonly onClose: () => void;
}

const STATUS: Readonly<Record<string, string>> = {
  queued: "Queued",
  running: "Running",
  waiting_gate: "Waiting on a person",
  waiting_retry: "Waiting to run again",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
};

const statusWord = (status: string) => STATUS[status] ?? status;

/** The rows of some transitions; the one that is shown says so. */
function TransitionRows(props: {
  readonly edges: readonly DrawnEdge[];
  readonly viewing?: string;
  readonly numbered?: boolean;
  readonly onSelect: PaneProps["onSelect"];
}) {
  const { edges, viewing, numbered = false, onSelect } = props;
  if (edges.length === 0) return <PanelNote>None.</PanelNote>;
  return edges.map((edge, at) => {
    const order = numbered ? `${at + 1} of ${edges.length}` : "";
    const rule = edge.when ?? (numbered ? "no condition" : "");
    return (
      <PickRow
        key={edge.id}
        icon="transition"
        name={transitionName(edge)}
        note={[order, rule].filter((part) => part !== "").join(" · ")}
        tag={edge.id === viewing ? "Viewing" : undefined}
        current={edge.id === viewing}
        onPick={() => onSelect(edge.id)}
      />
    );
  });
}

const Prose = (props: { readonly text: string | undefined }) =>
  props.text === undefined || props.text.trim() === "" ? (
    <PanelNote>None declared.</PanelNote>
  ) : (
    <Written>
      <Markdown text={props.text} />
    </Written>
  );

/** A prompt as it reads, and on request as it was written. */
function Prompt(props: { readonly text: string }) {
  const [source, setSource] = useState(false);
  if (props.text.trim() === "")
    return <PanelNote>This has no prompt of its own.</PanelNote>;
  return (
    <>
      {source ? (
        <Written source>{props.text}</Written>
      ) : (
        <Written>
          <Markdown text={props.text} />
        </Written>
      )}
      <div>
        <Button look="link" onClick={() => setSource(!source)}>
          {source ? "Show it rendered" : "Show its source"}
        </Button>
      </div>
    </>
  );
}

/** The tasks that stand somewhere now, each a link to its page. */
function Positions(props: {
  readonly factory: string;
  readonly live: LiveData | undefined;
  readonly failed: boolean;
  readonly stage?: string;
}) {
  const { factory, live, failed, stage } = props;
  if (live === undefined)
    return (
      <InPlace
        state={
          failed
            ? { kind: "error", message: "Where the tasks are cannot be read." }
            : { kind: "loading" }
        }
        empty=""
      />
    );
  const here = live.positions.filter(
    (position) => stage === undefined || position.stage === stage,
  );
  if (here.length === 0)
    return (
      <PanelNote>
        {stage === undefined
          ? "No task of this factory is under way."
          : "No task is at this stage now."}
      </PanelNote>
    );
  return here.map((position) => (
    <PickRow
      key={position.id}
      icon="tasks"
      name={position.title}
      note={[
        statusWord(position.status),
        stage === undefined ? `at ${position.stage}` : "",
        position.since === undefined ? "" : agoText(position.since, live.now),
      ]
        .filter((part) => part !== "")
        .join(" · ")}
      href={taskAddress(factory, position.id)}
    />
  ));
}

function Visits(props: { readonly factory: string; readonly stage: string }) {
  const { ask } = useServices();
  const { factory, stage } = props;
  const { data, isError } = useQuery(visitsQuery(ask, factory, stage));
  if (data === undefined)
    return (
      <InPlace
        state={
          isError
            ? { kind: "error", message: "The visits cannot be read." }
            : { kind: "loading" }
        }
        empty=""
      />
    );
  if (data.length === 0)
    return <PanelNote>No task has entered this stage yet.</PanelNote>;
  return data.map((visit) => (
    <PickRow
      key={`${visit.taskId} ${visit.visit}`}
      icon="tasks"
      name={visit.title}
      note={`${statusWord(visit.status)} · visit ${visit.visit}`}
      href={taskAddress(factory, visit.taskId)}
    />
  ));
}

/** The body of the panel under its tabs. With one view there is one tab, as the design has it. */
function Views(props: {
  readonly views: readonly (readonly [string, ReactNode])[];
}) {
  const [shown, setShown] = useState(props.views[0]?.[0] ?? "");
  return (
    <Tabs
      label="Views of what is chosen"
      value={shown}
      onChange={setShown}
      items={props.views.map(([label, content]) => ({
        value: label,
        label,
        content,
      }))}
    />
  );
}

const Problems = (props: { readonly list: readonly DiagnosticData[] }) =>
  props.list.map((one) => (
    <Finding
      key={`${one.code} ${one.file} ${one.pointer} ${one.message}`}
      grave={one.severity === "error"}
      code={one.code}
      message={one.message}
      where={[one.file, one.pointer].filter(Boolean).join(" ")}
    />
  ));

export { Problems };

function Whole(props: PaneProps) {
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
  return (
    <>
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

function StagePane(props: PaneProps & { readonly node: DrawnNode }) {
  const { map, blueprint, drawing, node, onSelect } = props;
  const stage = blueprint.stages.find((s) => s.name === node.stage);
  if (stage === undefined) return <Whole {...props} />;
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
          icon="gate"
          hue="neutral"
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

function opensWords(gate: GateData): string {
  if (gate.opens === "when") return `Opens when: ${gate.when ?? ""}`;
  if (gate.opens === "openIf") return "Opens when a command says so";
  return "Opens each time";
}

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
      tile={<StageTile icon="gate" />}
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
