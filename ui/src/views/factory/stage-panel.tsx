/**
 * The definition of the open stage, beside the diagram: what it runs on and how, its transitions,
 * its prompt, inputs, outputs and output schema, its checks, its gates and how each opens, the
 * permission policy its agent runs under, who reviews it, and its numbers: the tasks there now,
 * the entries into it over the log, and its recent visits with a link to each task.
 */
import type { Ref } from "react";
import type {
  FactoryLiveResponse,
  FactoryMapResponse,
  MapStageView,
} from "../../../../src/ui/web/api-types.ts";
import { type Resource, useResource } from "../../data/services.tsx";
import { age, plural } from "../../format.ts";
import { Badge } from "../../kit/badge.tsx";
import { Button } from "../../kit/button.tsx";
import { Permissions } from "./permissions.tsx";
import { ScrollText, StagePart, TaskList, TaskRow } from "./parts.tsx";
import { ReviewerPlan } from "./reviewers.tsx";
import { factoryLiveSchema } from "./schema.ts";
import { Checks, Gates, StageFacts, Transitions } from "./stage-parts.tsx";
import { stageTitle, stamp } from "./words.ts";

function Visits(props: {
  readonly factoryId: string;
  readonly stage: string;
  readonly live: Resource<FactoryLiveResponse>;
}) {
  const visits = useResource(
    `/api/factory/${encodeURIComponent(props.factoryId)}/live?stage=${encodeURIComponent(props.stage)}`,
    factoryLiveSchema,
  );
  const live = props.live.kind === "ready" ? props.live.data : null;
  const counts = live?.stages[props.stage];
  const here = (live?.positions ?? []).filter((p) => p.stage === props.stage);
  return (
    <StagePart title="Recent visits">
      <p data-slot="map-stage-numbers" className="m-0 mt-xs text-sm text-muted">
        {counts === undefined
          ? "No task has entered this stage yet."
          : `${plural(counts.here, "task")} here now · ${plural(counts.entries, "entry", "entries")} in the log`}
      </p>
      {here.length > 0 ? (
        <TaskList>
          {here.map((p) => (
            <TaskRow key={p.id} id={p.id} title={p.title} status={p.status}>
              <span className="text-sm whitespace-nowrap text-muted">
                here now
              </span>
            </TaskRow>
          ))}
        </TaskList>
      ) : null}
      <VisitList visits={visits} />
    </StagePart>
  );
}

function VisitList(props: { readonly visits: Resource<FactoryLiveResponse> }) {
  const { visits } = props;
  if (visits.kind === "loading")
    return <p className="m-0 mt-xs text-sm text-muted">Loading…</p>;
  const list = visits.kind === "ready" ? visits.data.visits : [];
  if (list.length === 0)
    return (
      <p className="m-0 mt-xs text-sm text-muted">
        Nothing in the log for this stage.
      </p>
    );
  const now = visits.kind === "ready" ? visits.data.now : "";
  return (
    <TaskList>
      {list.map((v) => (
        <TaskRow
          key={`${v.taskId}:${v.visit}`}
          id={v.taskId}
          title={v.title}
          status={v.status}
        >
          <span
            title={stamp(v.at)}
            className="text-sm whitespace-nowrap text-muted"
          >
            {`visit ${v.visit} · ${age(v.at, now)} ago`}
          </span>
        </TaskRow>
      ))}
    </TaskList>
  );
}

function Texts(props: { readonly stage: MapStageView }) {
  const { stage } = props;
  return (
    <>
      <ScrollText title="Prompt" text={stage.prompt} />
      <ScrollText title="Inputs" text={stage.inputs ?? ""} />
      <ScrollText title="Outputs" text={stage.outputs ?? ""} />
      <ScrollText
        title="Output schema"
        text={
          stage.outputSchema === undefined
            ? ""
            : JSON.stringify(stage.outputSchema, null, 2)
        }
      />
    </>
  );
}

export function StagePanel(props: {
  readonly stage: MapStageView;
  readonly data: FactoryMapResponse;
  readonly live: Resource<FactoryLiveResponse>;
  readonly onClose: () => void;
  readonly panelRef: Ref<HTMLElement>;
}) {
  const { stage, data } = props;
  return (
    <section
      id="map-stage"
      ref={props.panelRef}
      tabIndex={-1}
      aria-labelledby="map-stage-title"
      data-slot="map-stage"
      className="focus-ring rounded-panel frame border-line-strong bg-surface p-panel"
    >
      <div className="flex flex-wrap items-center gap-xs">
        <h2
          id="map-stage-title"
          data-slot="map-stage-title"
          className="m-0 font-mono text-md break-all"
        >
          {stageTitle(stage)}
        </h2>
        <Badge>{stage.kind}</Badge>
        <span className="ml-auto">
          <Button variant="quiet" onPress={props.onClose}>
            Close
          </Button>
        </span>
      </div>
      {stage.description === undefined ? null : (
        <p className="m-0 mt-xs">{stage.description}</p>
      )}
      <StageFacts stage={stage} />
      {stage.reviewers === undefined ? null : (
        <StagePart title="Who reviews">
          <ReviewerPlan plan={stage.reviewers} />
        </StagePart>
      )}
      <Transitions stage={stage} />
      <Texts stage={stage} />
      <Checks stage={stage} />
      <Gates stage={stage} />
      <Permissions permissions={data.permissions} />
      <Visits
        factoryId={data.factory.id}
        stage={stage.name}
        live={props.live}
      />
    </section>
  );
}
