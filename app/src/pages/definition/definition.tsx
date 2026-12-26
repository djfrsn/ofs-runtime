/**
 * The files one factory is defined by, as its repository has them: their names as a tree, the text
 * of one, and what the runtime finds wrong with them. It reads and changes nothing; the text of a
 * file is drawn as text.
 */
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";
import { factoryStatesQuery, frameQuery } from "../../data/reads.ts";
import { Button } from "../../kit/button.tsx";
import { Section } from "../../kit/card.tsx";
import { kindOfFile } from "../../kit/code-tokens.ts";
import { Content, Empty, InPlace, Unavailable } from "../../kit/data-state.tsx";
import {
  CodeView,
  FileAction,
  FileChecks,
  FileChip,
  FileFacts,
  type FileFinding,
  FileFindings,
  FileFresh,
  FileHead,
  FileNote,
  FilePane,
  FileSaid,
  Files,
  FileTree,
} from "../../kit/file-view.tsx";
import { agoText } from "../../kit/format.ts";
import { Icon } from "../../kit/icon.tsx";
import { Stack } from "../../kit/layout.tsx";
import { PageHead } from "../../kit/page-head.tsx";
import type { Crumb } from "../registry.ts";
import { Text } from "../../kit/text.tsx";
import { Tooltip } from "../../kit/tooltip.tsx";
import type { PageId } from "../../shell/address.ts";
import { type Shows, useShows } from "../../shell/experimental.ts";
import { nameOfPage } from "../../shell/navigation.ts";
import { useServices } from "../../shell/services.ts";
import {
  type FilesData,
  fileQuery,
  filesQuery,
  type MapData,
  mapQuery,
  Refused,
} from "./reads.ts";

const TITLE = "Factory definition";
/** What the files are, by the page of each: those of an experimental feature are named while it is shown. */
const DEFINED_BY: readonly PageId[] = [
  "blueprint",
  "workers",
  "scorers",
  "automations",
  "benchmarks",
];

const LIST = new Intl.ListFormat("en-GB");

const aboutOf = (shows: Shows) =>
  `The files in your repository that define this factory: ${LIST.format(
    DEFINED_BY.filter(shows).map((page) => nameOfPage(page).toLowerCase()),
  )}.`;

const NOTE =
  "The repository is the source of truth. Edits happen in your editor; this page reads the files again when it is opened.";
const HERE = "http://control-room.invalid";

/** The file the address names. */
const fileIn = (address: string) =>
  new URL(address, HERE).searchParams.get("file") ?? undefined;

/** The folders that are closed when the page is opened: those with the most files. */
const CLOSED = ["benchmarks", "prompts", "skills", "runners", "webhooks"];

/** Laid out and not shown while the real one loads. */
const PLACEHOLDER: FilesData = {
  now: "",
  factory: { id: "factory", name: "factory" },
  files: ["factory.yaml", "workers/worker/worker.md"].map((name) => ({
    name,
    kind: "factory",
    bytes: 0,
  })),
};

const Action = () => (
  <Tooltip text="Not built yet">
    <Button look="primary" size="large" aria-disabled>
      Open in editor
      <Icon name="outside" />
    </Button>
  </Tooltip>
);

const counted = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

const errorsOf = (map: MapData | undefined) =>
  map?.diagnostics.filter(({ severity }) => severity === "error") ?? [];
const warningsOf = (map: MapData | undefined) =>
  map?.diagnostics.filter(({ severity }) => severity !== "error") ?? [];

/** Where the files are from, whether they are valid, and when they were read. */
function Facts(props: {
  readonly factory: string;
  readonly files: FilesData;
  readonly map: MapData | undefined;
}) {
  const { factory, files, map } = props;
  const { ask, now } = useServices();
  const { data: frame } = useQuery(frameQuery(ask, true));
  const { data: states } = useQuery(factoryStatesQuery(ask, true));
  const branch = states?.find((state) => state.id === factory)?.branch;
  const version = frame === undefined ? "" : ` · ofs ${frame.version}`;
  const errors = errorsOf(map).length;
  const warnings = warningsOf(map).length;
  const ago = files.now === "" ? "" : agoText(files.now, now().toISOString());
  return (
    <FileFacts>
      <FileChip icon="folder" text={files.factory.name} about="Factory" />
      {branch !== undefined && (
        <FileChip icon="branch" text={branch} about="Branch" />
      )}
      {map !== undefined &&
        (errors === 0 ? (
          <FileChip icon="check" tone="ok" text={`Valid${version}`} />
        ) : (
          <FileChip
            icon="warning"
            tone="fail"
            text={`${counted(errors, "error", "errors")}${version}`}
          />
        ))}
      {warnings > 0 && (
        <FileChip
          icon="warning"
          tone="warn"
          text={counted(warnings, "warning", "warnings")}
        />
      )}
      <FileFresh
        off="Watching for changes"
        text={ago === "now" ? "read just now" : `read ${ago} ago`}
      />
    </FileFacts>
  );
}

/** The text of the open file, or what is said in its place. */
function Pane(props: { readonly factory: string; readonly name: string }) {
  const { factory, name } = props;
  const { ask } = useServices();
  const { data, error } = useQuery(fileQuery(ask, factory, name));
  const [said, setSaid] = useState("");
  useEffect(() => {
    if (said === "") return;
    const timer = setTimeout(() => setSaid(""), 2000);
    return () => clearTimeout(timer);
  }, [said]);
  const copy = async () => {
    try {
      // Refused where the browser or the reader does not allow it.
      await navigator.clipboard.writeText(name);
      setSaid("Copied");
    } catch {
      setSaid("Not copied");
    }
  };
  const refused =
    error instanceof Refused
      ? error.status === 404
        ? "This file is not among the factory's files."
        : `The server does not show this file: ${error.message}.`
      : "The server's answer about this file cannot be read.";
  return (
    <FilePane>
      <FileHead
        name={name}
        lines={data?.lines}
        action={
          <FileAction
            text="Copy path"
            onClick={() => void copy()}
            said={said}
          />
        }
      />
      {data === undefined ? (
        <FileSaid>
          <InPlace
            state={error === null ? { kind: "loading" } : { kind: "ready" }}
            empty={refused}
          />
        </FileSaid>
      ) : (
        <CodeView label={name} text={data.text} kind={kindOfFile(name)} />
      )}
    </FilePane>
  );
}

/** What was found in the files, counted from what the server listed and resolved. */
function checksOf(files: FilesData, map: MapData, shows: Shows): string[] {
  const of = (kind: string) =>
    files.files.filter((file) => file.kind === kind).length;
  const stages = map.blueprint?.stages.length;
  /** The files of an experimental feature are counted where there are any, or while it is shown. */
  const ofFeature = (page: PageId, kind: string) => {
    const count = of(kind);
    return count > 0 || shows(page)
      ? `${counted(count, `${kind} file`, `${kind} files`)} found`
      : "";
  };
  return [
    errorsOf(map).length === 0 ? "No error in the factory's files" : "",
    stages === undefined
      ? ""
      : `${counted(stages, "stage", "stages")} in the blueprint`,
    `${counted(map.workers.length, "worker", "workers")} resolved`,
    `${counted(of("stage"), "stage prompt", "stage prompts")} found`,
    ofFeature("scorers", "scorer"),
    `${counted(of("automation"), "automation file", "automation files")} found`,
    ofFeature("benchmarks", "benchmark"),
  ].filter((check) => check !== "");
}

const findingsOf = (map: MapData): FileFinding[] =>
  map.diagnostics.map((diagnostic, at) => ({
    id: `${at}`,
    grave: diagnostic.severity === "error",
    where: [diagnostic.file, diagnostic.pointer]
      .filter((part) => part !== undefined && part !== "")
      .join(" "),
    message: diagnostic.message,
    code: diagnostic.code,
  }));

function Diagnostics(props: {
  readonly files: FilesData;
  readonly map: MapData | undefined;
  readonly failed: boolean;
}) {
  const { files, map } = props;
  const shows = useShows();
  return (
    <Section
      title="Diagnostics"
      look="list"
      beside={
        <Text
          look="note"
          text="What the runtime finds when it loads these files"
        />
      }
    >
      {map === undefined ? (
        <InPlace
          state={
            props.failed
              ? { kind: "error", message: "The diagnostics cannot be read." }
              : { kind: "loading" }
          }
          empty=""
        />
      ) : (
        <>
          {map.diagnostics.length > 0 && (
            <FileFindings findings={findingsOf(map)} />
          )}
          <FileChecks checks={checksOf(files, map, shows)} />
        </>
      )}
    </Section>
  );
}

/** Where the reader is: the page alone, which draws its own head. */
export const crumbs = (): readonly Crumb[] => [{ label: TITLE }];

const Head = () => (
  <PageHead
    title={TITLE}
    about={aboutOf(useShows())}
    lead
    action={<Action />}
  />
);

export function Page({ factory }: { readonly factory: string }) {
  const { ask, addresses } = useServices();
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  const {
    data: known,
    isError,
    dataUpdatedAt,
  } = useQuery(filesQuery(ask, factory));
  const { data: map, isError: mapFailed } = useQuery(mapQuery(ask, factory));
  if (known === undefined && isError)
    return (
      <Stack gap="large">
        <Head />
        <Unavailable
          what="The server's answer about this factory's files cannot be read."
          next="The page and the server may be of two versions. Stop the control room and start it again."
        />
      </Stack>
    );
  if (known?.problem !== undefined)
    return (
      <Stack gap="large">
        <Head />
        <Unavailable
          what="The folder of this factory cannot be read, so there are no files to show."
          next={known.problem}
        />
      </Stack>
    );
  const loading = known === undefined;
  const files = known ?? PLACEHOLDER;
  const names = files.files.map((file) => file.name);
  const asked = fileIn(address);
  const current = asked ?? names[0];
  const state = loading
    ? ({ kind: "loading", label: "Loading the files" } as const)
    : isError
      ? ({ kind: "stale", lastGood: new Date(dataUpdatedAt) } as const)
      : ({ kind: "ready" } as const);
  const pick = (name: string) => {
    const page = address.split(/[?#]/)[0] ?? address;
    addresses.replace(`${page}?file=${encodeURIComponent(name)}`);
  };
  return (
    <Stack gap="medium">
      <Head />
      <Content state={state}>
        <Stack gap="large">
          <Stack gap="medium">
            <Facts factory={factory} files={files} map={map} />
            {names.length === 0 || current === undefined ? (
              <Empty
                what="This factory has no file that defines it."
                next="A factory begins with factory.yaml in its folder."
              />
            ) : (
              <Files>
                <FileTree
                  label="Repository files"
                  names={names}
                  current={current}
                  onPick={pick}
                  closed={CLOSED.filter(
                    (folder) => !current.startsWith(`${folder}/`),
                  )}
                />
                {loading ? (
                  <FilePane>
                    <FileHead name={current} />
                  </FilePane>
                ) : (
                  <Pane factory={factory} name={current} />
                )}
              </Files>
            )}
            <FileNote text={NOTE} />
          </Stack>
          <Diagnostics files={files} map={map} failed={mapFailed} />
        </Stack>
      </Content>
    </Stack>
  );
}
