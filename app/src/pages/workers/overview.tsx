/** The first view of one worker: how it is set up, the policy, its instructions, its stages and tasks. */
import { useQuery } from "@tanstack/react-query";
import { AgentMark, ModelMark } from "../../kit/agent-mark.tsx";
import { Section } from "../../kit/card.tsx";
import { InPlace } from "../../kit/data-state.tsx";
import { Stack } from "../../kit/layout.tsx";
import { workerName } from "../../kit/stage-words.ts";
import { Text } from "../../kit/text.tsx";
import {
  ConfigNote,
  type ConfigRow,
  ConfigRows,
  Figures,
  RuleLine,
  RuleLines,
  StaffedRows,
  WayOn,
  WorkerColumns,
  WorkerTasks,
  WorkerWritten,
} from "../../kit/worker-card.tsx";
import { PlainOff } from "../../kit/worker-parts.tsx";
import { Markdown } from "../../markdown.tsx";
import { pageAddress } from "../../shell/address.ts";
import { useShows } from "../../shell/experimental.ts";
import { useServices } from "../../shell/services.ts";
import { lookOfStage } from "./looks.ts";
import {
  type MapData,
  numbersQuery,
  tasksQuery,
  type WorkerData,
} from "./reads.ts";
import {
  bodyOf,
  costOf,
  drivesTask,
  iconText,
  ruleText,
  sessionText,
  staffedBy,
  stageAddress,
  stagesOf,
  taskRow,
  tasksAt,
  turnsOf,
} from "./words.ts";
import { type FileState } from "./file.tsx";

/** Rows of a card that are shown before the reader goes to the list of all. */
const RECENT = 6;

function configOf(worker: WorkerData, map: MapData): ConfigRow[] {
  return [
    {
      label: "Model",
      value: (
        <>
          <code>
            <ModelMark adapter={worker.adapter} model={worker.model} />
            {worker.model}
          </code>
          {worker.reasoningLevel !== undefined && (
            <ConfigNote text={` · reasoning ${worker.reasoningLevel}`} />
          )}
        </>
      ),
    },
    {
      label: "Harness",
      value: (
        <code>
          <AgentMark adapter={worker.adapter} />
          {worker.adapter}
        </code>
      ),
    },
    {
      label: "Runner",
      value: (
        <PlainOff about={`The runner of ${workerName(worker.id)}`} worded />
      ),
    },
    {
      label: "Extends",
      value:
        worker.sharedBase === undefined ? (
          <ConfigNote text="Nothing" />
        ) : (
          <code>{worker.sharedBase}</code>
        ),
    },
    { label: "Session", value: sessionText(staffedBy(worker, map)) },
    {
      label: "Worker role",
      value: (
        <>
          <span title={worker.declaredRole ?? worker.role}>
            {workerName(worker.declaredRole ?? worker.role)}
          </span>
          {worker.roleMapped === false && (
            <ConfigNote text=" · not mapped on this machine" />
          )}
        </>
      ),
    },
    {
      label: "Icon",
      value: (
        <>
          {iconText(worker)}
          {worker.icon?.problem !== undefined && (
            <ConfigNote text={` · ${worker.icon.problem}`} />
          )}
        </>
      ),
    },
  ];
}

function Permissions({ map }: { readonly map: MapData }) {
  const { permissions } = map;
  if (permissions === undefined)
    return (
      <Section title="Tools and permissions" look="list">
        <Text look="note" text="The server does not say the policy." />
      </Section>
    );
  const of = (action: "allow" | "deny") => [
    ...new Set(
      permissions.rules.filter((rule) => rule.action === action).map(ruleText),
    ),
  ];
  return (
    <Section
      title="Tools and permissions"
      look="list"
      foot={
        <Text
          look="note"
          text={`The factory's policy, the same for every worker. A request no rule matches: ${permissions.default === "allow" ? "allowed" : "refused"}.`}
        />
      }
      footLook="sentence"
    >
      <RuleLines>
        <RuleLine
          label="Allow"
          tone="allow"
          rules={of("allow")}
          none="No rule allows"
        />
        <RuleLine
          label="Deny"
          tone="deny"
          rules={of("deny")}
          none="No rule refuses"
        />
      </RuleLines>
    </Section>
  );
}

const Instructions = ({ state }: { readonly state: FileState }) => {
  const body = state.file === undefined ? "" : bodyOf(state.file.text);
  return (
    <Section
      title="Shared instructions"
      look="list"
      action={
        <Text look="note" text="Applies at every stage this worker staffs" />
      }
    >
      {body !== "" ? (
        <WorkerWritten>
          <Markdown text={body} inCard />
        </WorkerWritten>
      ) : (
        <InPlace
          state={state.loading ? { kind: "loading" } : { kind: "ready" }}
          empty={state.said ?? "The file has a head and no instructions."}
        />
      )}
    </Section>
  );
};

export function Overview(props: {
  readonly factory: string;
  readonly worker: WorkerData;
  readonly map: MapData;
  readonly file: FileState;
}) {
  const { factory, worker, map, file } = props;
  const { ask } = useServices();
  const { data: numbers } = useQuery(numbersQuery(ask, factory));
  const { data: tasks } = useQuery(tasksQuery(ask, factory));
  const staffed = staffedBy(worker, map);
  const scored = useShows()("scorers");
  const cost = costOf(turnsOf(worker.id, numbers));
  const costFigure = {
    label: "Cost",
    value: cost.text ?? "No data",
    unit: cost.unit,
    note: cost.note,
  };
  const recent = tasksAt(stagesOf(worker), tasks).slice(0, RECENT);
  return (
    <Stack gap="medium">
      <WorkerColumns
        side={
          <>
            <Section
              title="Staffed on"
              look="list"
              action={
                <Text
                  look="note"
                  text={
                    staffed.length === 1
                      ? "1 stage"
                      : `${staffed.length} stages`
                  }
                />
              }
            >
              {staffed.length === 0 ? (
                <Text
                  look="note"
                  text={
                    drivesTask(worker)
                      ? "It drives the whole task: it chooses the stage that comes next."
                      : "Not on a stage yet."
                  }
                />
              ) : (
                <StaffedRows
                  label="Staffed on"
                  rows={staffed.map((stage) => ({
                    name: stage.name,
                    about: stage.description,
                    to: stageAddress(factory, stage.name),
                    ...lookOfStage(stage),
                  }))}
                />
              )}
            </Section>
            <Section
              title={scored ? "Scorer results" : "Spend"}
              look="list"
              action={scored && <WayOn text="View scorers" />}
            >
              <Figures
                figures={
                  scored
                    ? [
                        { label: "Quality", note: "" },
                        costFigure,
                        { label: "Defects", note: "" },
                      ]
                    : [costFigure]
                }
              />
            </Section>
          </>
        }
      >
        <Section title="Configuration" look="list">
          <ConfigRows rows={configOf(worker, map)} />
        </Section>
        <Permissions map={map} />
        <Instructions state={file} />
      </WorkerColumns>
      <Section
        title="Recent tasks"
        look="list"
        inset="rows"
        beside={
          <Text look="note" text="Standing at a stage this worker staffs" />
        }
        action={<WayOn text="All tasks" to={pageAddress(factory, "tasks")} />}
      >
        {recent.length === 0 ? (
          <Text look="note" text="No task stands at one of its stages." />
        ) : (
          <WorkerTasks
            label="Recent tasks"
            tasks={recent.map((task) =>
              taskRow(task, factory, tasks?.now ?? ""),
            )}
          />
        )}
      </Section>
    </Stack>
  );
}
