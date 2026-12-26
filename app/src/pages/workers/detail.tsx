/** One worker: how it is set up, where it is staffed, its file as it is written, and its tasks. */
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "../../kit/button.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { Icon } from "../../kit/icon.tsx";
import { Stack } from "../../kit/layout.tsx";
import { PageHead } from "../../kit/page-head.tsx";
import { workerName } from "../../kit/stage-words.ts";
import { Tabs } from "../../kit/tabs.tsx";
import { Tooltip } from "../../kit/tooltip.tsx";
import { WorkerHead, WorkerPill } from "../../kit/worker-card.tsx";
import { pageAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import {
  type MapData,
  mapQuery,
  type WorkerData,
  workerFile,
} from "./reads.ts";
import { Definition, type FileState, useFile } from "./file.tsx";
import { Overview } from "./overview.tsx";
import { TasksTab } from "./tasks-tab.tsx";
import { lookOfWorker } from "./words.ts";

const NOT_BUILT = "Not built yet";
const HERE = "http://control-room.invalid";
const TABS = ["overview", "definition", "tasks"] as const;
type Tab = (typeof TABS)[number];

/** The tab the address names; the first without one. */
const tabIn = (address: string): Tab => {
  const named = new URL(address, HERE).searchParams.get("tab");
  return TABS.find((tab) => tab === named) ?? "overview";
};

/** A worker that is laid out and not shown while the real one loads. */
const PLACEHOLDER: WorkerData = {
  id: "worker",
  local: true,
  role: "custom",
  description: "What it is for",
  adapter: "adapter",
  model: "model",
  runs: [],
};

/** The file's name, copied: it names the file in the factory's folder and no place of a machine. */
function CopyName({ name }: { readonly name: string | undefined }) {
  const [said, setSaid] = useState<"" | "Copied" | "Not copied">("");
  useEffect(() => {
    if (said === "") return;
    const timer = setTimeout(() => setSaid(""), 2000);
    return () => clearTimeout(timer);
  }, [said]);
  if (name === undefined)
    return (
      <Tooltip text="A shared worker has no file in this factory">
        <Button aria-disabled>
          <Icon name="document" />
          Copy path
        </Button>
      </Tooltip>
    );
  const copy = async () => {
    try {
      // Refused where the browser or the reader does not allow it.
      await navigator.clipboard.writeText(name);
      setSaid("Copied");
    } catch {
      setSaid("Not copied");
    }
  };
  return (
    <Button onClick={() => void copy()}>
      <Icon name="document" />
      Copy path
      <span role="status" className="kit-spoken">
        {said}
      </span>
    </Button>
  );
}

const OpenInEditor = () => (
  <Tooltip text={NOT_BUILT}>
    <Button look="primary" aria-disabled>
      <Icon name="outside" />
      Open in editor
    </Button>
  </Tooltip>
);

/** What the factory's files get wrong in this worker's file. */
function validity(map: MapData, file: string | undefined) {
  const found = map.diagnostics.filter(
    (diagnostic) => file !== undefined && diagnostic.file === file,
  );
  const errors = found.filter(({ severity }) => severity === "error").length;
  if (errors > 0)
    return {
      tone: "fail" as const,
      text: errors === 1 ? "1 error" : `${errors} errors`,
    };
  if (found.length > 0)
    return {
      tone: "warn" as const,
      text: found.length === 1 ? "1 warning" : `${found.length} warnings`,
    };
  return { tone: undefined, text: "Valid" };
}

/** A map that says nothing, while the real one is awaited. */
const NO_MAP: MapData = {
  now: "",
  factory: { id: "", name: "" },
  workers: [],
  diagnostics: [],
};

const stateOf = (loading: boolean, stale: Date | undefined) => {
  if (loading) return { kind: "loading", label: "Loading the worker" } as const;
  return stale === undefined
    ? ({ kind: "ready" } as const)
    : ({ kind: "stale", lastGood: stale } as const);
};

/** The worker, or its place while it is awaited: its head, and its views as tabs. */
function Shown(props: {
  readonly factory: string;
  readonly worker: WorkerData;
  /** Absent while it is awaited. */
  readonly map: MapData | undefined;
  readonly file: FileState;
  readonly back: { readonly text: string; readonly to: string };
  /** Since when what is shown is from before; absent when it is current. */
  readonly stale: Date | undefined;
}) {
  const { factory, worker, file, back, stale } = props;
  const { addresses } = useServices();
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  const map = props.map ?? NO_MAP;
  const name = worker.local ? workerFile(worker.id) : undefined;
  const valid = validity(map, name);
  const state = stateOf(props.map === undefined, stale);
  const go = (next: string) => {
    const page = address.split(/[?#]/)[0] ?? address;
    addresses.replace(next === "overview" ? page : `${page}?tab=${next}`);
  };
  return (
    <Stack gap="large">
      <Content state={state}>
        <Stack gap="medium">
          <WorkerHead
            back={back}
            look={lookOfWorker(factory, worker)}
            name={workerName(worker.id)}
            known={worker.id}
            about={worker.description}
            action={
              <>
                <CopyName name={name} />
                <OpenInEditor />
              </>
            }
          >
            {worker.sharedBase !== undefined && (
              <WorkerPill
                text={worker.sharedBase}
                mono
                tone="fill"
                about="Extends"
              />
            )}
            {name !== undefined && <WorkerPill text={name} mono about="File" />}
            <WorkerPill text={valid.text} tone={valid.tone} />
          </WorkerHead>
          <Tabs
            look="page"
            of="place"
            label={`Views of ${workerName(worker.id)}`}
            value={tabIn(address)}
            onChange={go}
            items={[
              {
                value: "overview",
                label: "Overview",
                content: (
                  <Overview
                    factory={factory}
                    worker={worker}
                    map={map}
                    file={file}
                  />
                ),
              },
              name === undefined
                ? {
                    value: "definition",
                    label: "Definition",
                    disabled: true,
                    hint: "A shared worker has no file in this factory",
                    content: null,
                  }
                : {
                    value: "definition",
                    label: "Definition",
                    content: <Definition name={name} state={file} />,
                  },
              {
                value: "tasks",
                label: "Tasks",
                content: <TasksTab factory={factory} worker={worker} />,
              },
            ]}
          />
        </Stack>
      </Content>
    </Stack>
  );
}

export function DetailPage(props: {
  readonly factory: string;
  readonly id: string;
  readonly back: string;
}) {
  const { factory, id } = props;
  const { ask } = useServices();
  const {
    data: known,
    isError,
    dataUpdatedAt,
  } = useQuery(mapQuery(ask, factory));
  const found = known?.workers.find((worker) => worker.id === id);
  const worker = found ?? { ...PLACEHOLDER, id };
  const file = useFile(factory, worker, found !== undefined);
  const back = { text: props.back, to: pageAddress(factory, "workers") };
  if (known === undefined && isError)
    return (
      <Stack gap="large">
        <PageHead back={back} title={workerName(id)} />
        <Unavailable
          what="The server's answer about this factory's workers cannot be read."
          next="The page and the server may be of two versions. Stop the control room and start it again."
        />
      </Stack>
    );
  if (known !== undefined && found === undefined)
    return (
      <Stack gap="large">
        <PageHead back={back} title={workerName(id)} />
        <Empty
          what={`This factory has no worker named ${id}.`}
          next="Workers lists those it has."
        />
      </Stack>
    );
  return (
    <Shown
      factory={factory}
      worker={worker}
      map={known}
      file={file}
      back={back}
      stale={isError ? new Date(dataUpdatedAt) : undefined}
    />
  );
}
