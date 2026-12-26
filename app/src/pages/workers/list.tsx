/** The page of all of them: every worker in a row, and how a worker differs from a stage. */
import { useQuery } from "@tanstack/react-query";
import {
  AgentAlone,
  AgentMark,
  hasMark,
  ModelLine,
} from "../../kit/agent-mark.tsx";
import { Button } from "../../kit/button.tsx";
import { Section } from "../../kit/card.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { Icon } from "../../kit/icon.tsx";
import { Stack } from "../../kit/layout.tsx";
import { PageHead } from "../../kit/page-head.tsx";
import { workerName } from "../../kit/stage-words.ts";
import { Tooltip } from "../../kit/tooltip.tsx";
import {
  Explain,
  ExplainCard,
  PlainFacts,
  PlainMono,
  PlainOff,
  PlainQuiet,
  type PlainRow,
  PlainTable,
  StageChips,
  WorkerName,
} from "../../kit/worker-parts.tsx";
import { pageAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import {
  type MapData,
  type NumbersData,
  mapQuery,
  numbersQuery,
  type WorkerData,
} from "./reads.ts";
import {
  chipsOf,
  costOf,
  countsOf,
  drivesTask,
  lookOfWorker,
  turnsOf,
  workerAddress,
} from "./words.ts";

const ABOUT =
  "Agents configured to run work. Blueprints assign stages to workers.";

/** Laid out and not shown while the real one loads, so that the table holds its place. */
const PLACEHOLDER: MapData = {
  now: "",
  factory: { id: "factory", name: "Factory" },
  workers: ["one", "two", "three"].map((id) => ({
    id,
    local: true,
    role: "custom",
    description: "What it is for",
    adapter: "adapter",
    model: "model",
    runs: ["stage"],
  })),
  diagnostics: [],
};

const COLUMNS = [
  { label: "Worker" },
  { label: "Model" },
  { label: "Harness", middle: true },
  { label: "Stages" },
  { label: "Tasks (30d)", end: true },
  { label: "Quality", end: true },
  { label: "Cost / task", end: true },
];

const NewWorker = () => (
  <Tooltip text="Not built yet">
    <Button aria-disabled>
      <Icon name="add" />
      New worker
    </Button>
  </Tooltip>
);

function rowOf(
  worker: WorkerData,
  map: MapData,
  numbers: NumbersData | undefined,
): PlainRow {
  const chips = chipsOf(worker, map);
  const own = turnsOf(worker.id, numbers);
  const cost = costOf(own);
  return {
    id: worker.id,
    cells: [
      <WorkerName
        key="name"
        to={workerAddress(map.factory.id, worker.id)}
        look={lookOfWorker(map.factory.id, worker)}
        name={workerName(worker.id)}
        known={worker.id}
        mark={
          worker.local && worker.sharedBase !== undefined ? "Custom" : undefined
        }
        about={worker.description}
      />,
      <ModelLine key="model" id={worker.model} adapter={worker.adapter} />,
      hasMark(worker.adapter) ? (
        <AgentAlone key="harness" adapter={worker.adapter} />
      ) : (
        <PlainMono
          key="harness"
          text={worker.adapter}
          before={<AgentMark adapter={worker.adapter} />}
        />
      ),
      chips.length === 0 && drivesTask(worker) ? (
        <PlainQuiet key="stages" text="Whole task" small />
      ) : (
        <StageChips key="stages" stages={chips} none="Not on a stage yet" />
      ),
      own === undefined ? (
        <PlainQuiet key="tasks" text="No data" />
      ) : (
        own.tasks.length
      ),
      <PlainOff key="quality" about={`Quality of ${workerName(worker.id)}`} />,
      cost.text === undefined ? (
        <span key="cost" title={cost.note}>
          <PlainQuiet text="No data" />
        </span>
      ) : (
        <span key="cost" title={cost.note}>
          {cost.text}
        </span>
      ),
    ],
  };
}

const Facts = ({ workers }: { readonly workers: readonly WorkerData[] }) => {
  const { all, shared, idle } = countsOf(workers);
  return (
    <PlainFacts
      facts={[
        all,
        shared > 0 && `${shared} from a shared base`,
        idle > 0 && `${idle} defined in this factory, not yet assigned`,
      ]
        .filter((fact) => fact !== false)
        .join(" · ")}
      note="Definitions are read-only here. Edit them in your editor."
    />
  );
};

const StageOrWorker = () => (
  <Section title="Stage or worker?" look="list" inset="even">
    <Explain>
      <ExplainCard
        icon="blueprint"
        title="Blueprint stage"
        about={
          <>
            What happens at one step. Lives in <code>factory.yaml</code>.
          </>
        }
        points={[
          "Procedure for the step",
          "Inputs and outputs",
          "Transitions and kickbacks",
          "Human gates",
        ]}
      />
      <ExplainCard
        icon="worker"
        title="Worker"
        about={
          <>
            An agent does the work at every stage it staffs. Lives in{" "}
            <code>workers/&lt;name&gt;/worker.md</code>.
          </>
        }
        points={[
          "Model and harness",
          "Tools and permissions",
          "Shared instructions",
          "Runner",
        ]}
      />
    </Explain>
  </Section>
);

export function ListPage(props: {
  readonly factory: string;
  readonly title: string;
}) {
  const { ask } = useServices();
  const { factory } = props;
  const {
    data: known,
    isError,
    dataUpdatedAt,
  } = useQuery(mapQuery(ask, factory));
  // The numbers are beside the point of the page: without them the columns say "No data".
  const { data: numbers } = useQuery(numbersQuery(ask, factory));
  const head = (
    <PageHead title={props.title} about={ABOUT} lead action={<NewWorker />} />
  );
  if (known === undefined && isError)
    return (
      <Stack gap="large">
        {head}
        <Unavailable
          what="The server's answer about this factory's workers cannot be read."
          next="The page and the server may be of two versions. Stop the control room and start it again."
        />
      </Stack>
    );
  const loading = known === undefined;
  const map = known ?? PLACEHOLDER;
  const state = loading
    ? ({ kind: "loading", label: "Loading the workers" } as const)
    : isError
      ? ({ kind: "stale", lastGood: new Date(dataUpdatedAt) } as const)
      : ({ kind: "ready" } as const);
  return (
    <Stack gap="medium">
      {head}
      <Content state={state}>
        <Stack gap="large">
          {map.workers.length === 0 ? (
            <Empty
              what="This factory has no workers."
              next={
                map.diagnostics.some(({ severity }) => severity === "error")
                  ? "Its files do not load: Factory definition says what is wrong with them."
                  : "A worker is a folder of the factory: workers/<name>/worker.md."
              }
              action={
                <a href={pageAddress(factory, "definition")}>
                  Factory definition
                </a>
              }
            />
          ) : (
            <Stack gap="snug">
              <Facts workers={map.workers} />
              <PlainTable
                label="Workers"
                widths="workers"
                columns={COLUMNS}
                rows={map.workers.map((worker) => rowOf(worker, map, numbers))}
              />
            </Stack>
          )}
          <StageOrWorker />
        </Stack>
      </Content>
    </Stack>
  );
}
