/**
 * One document of a task (a spec, a design, a mock-up), opened from the list of its artifacts. The
 * page never makes a document part of itself: an HTML document is framed from its own address
 * (`/api/task/<id>/document/<name>`, which the server answers under the document's own policy), and
 * Markdown and plain text are read as text. An HTML document is shown at the width of a phone, of a
 * tablet or of its place, as it is drawn or as it is written; every document has its versions, a
 * tab of its own and a file to save. An HTML document can fill the page area; the timeline and the
 * panel are then a strip of marks that lead back to them.
 */
import { useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "../../kit/button.tsx";
import {
  canExpand,
  DocumentCanvas,
  DocumentFrame,
  DocumentSaid,
  DocumentShown,
  DocumentSize,
  DocumentSource,
  DocumentStrip,
  DocumentText,
  DocumentWay,
  type DocumentWidth,
  ExpandButton,
  type Expanded,
  fitOf,
  OpenDocument,
  useExpanded,
} from "../../kit/documents.tsx";
import { Icon } from "../../kit/icon.tsx";
import { Segments } from "../../kit/list-bar.tsx";
import { Menu } from "../../kit/menu.tsx";
import { focusTab } from "../../kit/record.tsx";
import { useDocumentText, versionPath } from "./document-text.ts";
import { sideOf, type TaskSide, usualSide, useTaskPlace } from "./place.ts";
import type { DocumentData, TaskData } from "./reads.ts";
import { ago } from "./words.ts";
import { StageName } from "../../kit/stage-name.tsx";

const KIND_WORDS = new Map([
  ["html", "HTML page"],
  ["markdown", "Markdown"],
  ["text", "plain text"],
]);

const WIDTHS: readonly { value: DocumentWidth; label: string }[] = [
  { value: "phone", label: "Phone" },
  { value: "tablet", label: "Tablet" },
  { value: "desktop", label: "Desktop" },
];

/** As it is drawn, or as it is written. */
const WAYS = [
  { value: "design", label: "Design" },
  { value: "source", label: "Source" },
];

/** A size in the unit a person reads it in. */
function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

/** The text of a document, asked for once: as text, or as what is said in its place. */
function Text(props: {
  readonly path: string;
  readonly name: string;
  /** An HTML document as it is written, in the colours of its language. */
  readonly source?: boolean;
}) {
  const { path } = props;
  const read = useDocumentText(path);
  if (read.isError)
    return <DocumentSaid text="This document cannot be read." />;
  if (read.data === undefined) return <DocumentSaid text="Loading…" />;
  if (props.source === true)
    return (
      <DocumentSource text={read.data} label={props.name} language="html" />
    );
  return <DocumentText text={read.data} label={props.name} />;
}

/** Who made the newest version, as the foot says it. */
const MadeBy = ({ one }: { readonly one: DocumentData }) =>
  one.by?.stage === undefined ? (
    `attached by ${one.actor?.name ?? "a person"}`
  ) : (
    <>
      made by <StageName plain id={one.by.stage} />
    </>
  );

/** What is known of the version that is shown: all of it for the newest, which the task lists. */
function factsOf(one: DocumentData, version: number, now: string): string {
  const kind = KIND_WORDS.get(one.kind) ?? one.kind;
  if (version !== one.version)
    return `${kind} · version ${version} of ${one.version}`;
  return [
    kind,
    `version ${one.version}`,
    sizeText(one.size),
    ago(one.at, now),
  ].join(" · ");
}

/** The versions of a document, the newest first: a name attached again is one more, and all are kept. */
function Versions(props: {
  readonly document: DocumentData;
  readonly version: number;
  readonly onChoose: (version: number) => void;
}) {
  const { document, version } = props;
  const newest = document.version;
  const choices = Array.from({ length: newest }, (_, at) => {
    const one = newest - at;
    return {
      value: String(one),
      label: `Version ${one}`,
      detail: one === newest ? "latest" : undefined,
    };
  });
  return (
    <Menu
      label={`Version of ${document.name}`}
      choices={choices}
      value={String(version)}
      onChoose={(chosen) => props.onChoose(Number(chosen))}
      trigger={
        <Button size="small">
          v{version}
          {version === newest && " · latest"}
          <span className="kit-spoken">: versions of {document.name}</span>
          <Icon name="open" />
        </Button>
      }
    />
  );
}

/** Under the document: what this version is. */
function Foot(props: {
  readonly document: DocumentData;
  readonly version: number;
  readonly now: string;
}) {
  const { document, version, now } = props;
  const newest = document.version;
  return (
    <>
      <span>
        {version === newest ? (
          <>
            {`v${version} `}
            <MadeBy one={document} />
            {` · ${ago(document.at, now)}`}
          </>
        ) : (
          `v${version}, an earlier version. The newest is v${newest}.`
        )}
      </span>
    </>
  );
}

/** One document with what it is shown by: its version, its width, and drawn or written. */
function Shown(props: {
  readonly task: string;
  readonly document: DocumentData;
  readonly now: string;
  /** What lets it fill the page, for a kind that can. */
  readonly expanded: Expanded | undefined;
}) {
  const { task, document, now, expanded } = props;
  const [version, setVersion] = useState(document.version);
  const [width, setWidth] = useState<DocumentWidth>("desktop");
  const [way, setWay] = useState("design");
  const [room, setRoom] = useState(0);
  const fills = expanded?.on === true;
  const fit = fills ? fitOf(width, room) : undefined;
  const html = document.kind === "html";
  const path = versionPath(task, document.name, version);
  return (
    <DocumentShown
      name={document.name}
      facts={factsOf(document, version, now)}
      safe={html ? "Sandboxed · can't reach this page" : undefined}
      actions={
        <>
          <Versions
            document={document}
            version={version}
            onChoose={setVersion}
          />
          <DocumentWay
            href={path}
            text="Open in new tab"
            about={document.name}
          />
          <DocumentWay
            href={`${path}&download=1`}
            text="Download"
            about={document.name}
            saveAs={document.name}
          />
          {expanded !== undefined && (
            <ExpandButton expanded={expanded} about={document.name} />
          )}
        </>
      }
      tools={
        html ? (
          <>
            <Segments
              label="Width"
              items={WIDTHS}
              value={width}
              onChange={(chosen) =>
                setWidth(
                  WIDTHS.find((one) => one.value === chosen)?.value ??
                    "desktop",
                )
              }
            />
            <Segments
              label="Shown as"
              items={WAYS}
              value={way}
              onChange={setWay}
            />
            {fit !== undefined && way === "design" && (
              <DocumentSize fit={fit} />
            )}
          </>
        ) : undefined
      }
      foot={<Foot document={document} version={version} now={now} />}
    >
      {html && way === "design" ? (
        <DocumentCanvas
          width={width}
          fit={fit}
          onRoom={fills ? setRoom : undefined}
        >
          <DocumentFrame
            key={path}
            title={document.title === "" ? document.name : document.title}
            src={path}
            runs="scripts"
          />
        </DocumentCanvas>
      ) : (
        <Text key={path} path={path} name={document.name} source={html} />
      )}
    </DocumentShown>
  );
}

/** The document the address names, in the place of the timeline. */
export function DocumentView(props: {
  readonly task: TaskData;
  readonly name: string;
  readonly now: string;
}) {
  const { task, name, now } = props;
  const usual = usualSide(task);
  const [place, go] = useTaskPlace(task.factory.id, task.id, usual);
  const shown = task.documents?.find((one) => one.name === name);
  const expanded = useExpanded();
  const expands = shown !== undefined && canExpand(shown.kind);
  /** Leads back to a part of the page: it is drawn, and its tab has the focus. */
  const lead = (part: "main" | "side", to: () => void) => {
    const record = expanded.region.current?.closest(".ofs-record-page");
    flushSync(() => {
      expanded.turn(false);
      to();
    });
    if (record) focusTab(record, part);
  };
  const toSide = (side: TaskSide) =>
    lead("side", () => {
      if (side !== sideOf(place, usual))
        go({ view: place.view, doc: place.doc, side });
    });
  return (
    <OpenDocument
      label="Document"
      key={name}
      onBack={() => go({ view: "timeline" })}
      region={expanded.region}
      strip={
        expands && expanded.on ? (
          <DocumentStrip
            label="Back to the task"
            marks={[
              {
                icon: "clock",
                label: "Timeline",
                onPress: () => lead("main", () => go({ view: "timeline" })),
              },
              {
                icon: "list",
                label: "Artifacts",
                onPress: () => toSide("artifacts"),
              },
              {
                icon: "info",
                label: "Metadata",
                onPress: () => toSide("metadata"),
              },
            ]}
          />
        ) : undefined
      }
    >
      {shown === undefined ? (
        <DocumentSaid text={`This task has no document named ${name}.`} />
      ) : (
        <Shown
          key={`${name} ${shown.version}`}
          task={task.id}
          document={shown}
          now={now}
          expanded={expands ? expanded : undefined}
        />
      )}
    </OpenDocument>
  );
}
