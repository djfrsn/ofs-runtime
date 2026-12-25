/**
 * The places of the control room's pages that a plugin adds to (docs/design/contributions.md): a
 * line and a panel of a task, a line and a panel of a factory, a page of its own, and the rows of
 * what it observed of a task. A page puts one of these where the place is and passes nothing but
 * the factory and the task.
 *
 * A place asks for its own part of `/api/contributions`, never holds its page back, and is absent
 * while it has nothing: no plugin enabled, nothing supplied, or an answer still on its way. What
 * draws a view (`slots.tsx`, and the renderer behind it) is loaded only when there is one.
 */
import { useQuery } from "@tanstack/react-query";
import { lazy, type ReactNode, Suspense, useMemo } from "react";
import { numberText, timeText } from "../kit/format.ts";
import { Row } from "../kit/layout.tsx";
import { Badge, Chip, SourcePill } from "../kit/pill.tsx";
import { StateWord } from "../kit/state-word.tsx";
import { Hint, Text } from "../kit/text.tsx";
import { useServices } from "../shell/services.ts";
import "./places.css";
import {
  contributes,
  type ContributionsData,
  contributionsQuery,
  lineOf,
  type Part,
  type SummaryData,
  type ViewEntry,
} from "./reads.ts";

const Panels = lazy(async () => ({
  default: (await import("./slots.tsx")).Panels,
}));
const Observations = lazy(async () => ({
  default: (await import("./slots.tsx")).Observations,
}));

/** Nothing is drawn while the code of a place is on its way: the page does not move for it twice. */
const Late = (props: { readonly children: ReactNode }) => (
  <Suspense fallback={null}>{props.children}</Suspense>
);

/** The plugins of a factory and its views without their bodies: asked for once, by the frame. */
export function useContributed(factory: string | undefined) {
  const { ask } = useServices();
  return useQuery({
    ...contributionsQuery(ask, factory ?? "", { kind: "list" }),
    enabled: factory !== undefined && factory !== "",
  });
}

/** One part, asked for only when some plugin adds to the factory at all. */
function usePart(factory: string, part: Part) {
  const { ask } = useServices();
  const any = contributes(useContributed(factory).data);
  return useQuery({ ...contributionsQuery(ask, factory, part), enabled: any });
}

/** Says which plugins' part of an answer could not be read; nothing when all of it was. */
function Unread(props: { readonly failed: readonly string[] }) {
  const { failed } = props;
  if (failed.length === 0) return null;
  return (
    <Hint
      text={`Not shown, because it could not be read: ${failed.join(", ")}`}
      detail="ofs plugin doctor says what is wrong."
    />
  );
}

/** Says that the server did not answer for what plugins add here. The page is whole without it. */
const Unanswered = () => (
  <Hint
    text="What plugins add here could not be read"
    detail="The rest of the page does not depend on it. Reload to ask again."
  />
);

const figureText = (label: string, value: number | null, unit?: string) =>
  `${label}: ${value === null ? "not recorded" : numberText(value, unit)}`;

/**
 * What each view says in one line: its state in a word, its figures, and the plugin it is from. It
 * is drawn with what every page has, so a place that shows only lines loads no renderer.
 */
export function Lines(props: {
  readonly views: readonly ViewEntry[];
  /** In a row of other things: on one line, cut where the row ends, and never higher than it. */
  readonly inRow?: boolean;
}) {
  const lines = props.views.flatMap((entry) => {
    const line = lineOf(entry);
    return line === undefined ? [] : [{ entry, line }];
  });
  if (lines.length === 0) return null;
  const drawn = lines.map(({ entry, line }) => (
    <Row key={entry.id} gap="small">
      <StateWord tone={line.status.tone} word={line.status.word} />
      {(line.statistics ?? []).map(({ label, value, unit }) => (
        <Text key={label} text={figureText(label, value, unit)} />
      ))}
      {entry.state === "stale" && entry.at !== undefined && (
        <>
          <Badge text="Stale" />
          <Text look="note" text={`as of ${timeText(entry.at)}`} />
        </>
      )}
      <SourcePill source={entry.plugin} />
    </Row>
  ));
  if (props.inRow !== true) return <Row gap="medium">{drawn}</Row>;
  // What is cut is in the title, whole.
  const said = lines
    .map(({ entry, line }) =>
      [
        `${entry.plugin}: ${line.status.word}`,
        ...(line.statistics ?? []).map(({ label, value, unit }) =>
          figureText(label, value, unit),
        ),
      ].join(", "),
    )
    .join(" · ");
  return (
    <div className="ofs-added-line" title={said}>
      {drawn}
    </div>
  );
}

const of = (data: ContributionsData | undefined, attach: string) =>
  (data?.views ?? []).filter((view) => view.attach === attach);

/** Under a task's name: what each of its views says in one line. */
export function TaskSummaryPlace(props: {
  readonly factory: string;
  readonly task: string;
}) {
  const { factory, task } = props;
  const views = of(usePart(factory, { kind: "task", task }).data, "task");
  return <Lines views={views} />;
}

/** Before what happened in a task: each of its views as a panel, then what plugins observed of it. */
export function TaskDetailPlace(props: {
  readonly factory: string;
  readonly task: string;
}) {
  const { factory, task } = props;
  const { data, isError } = usePart(factory, { kind: "task", task });
  if (isError) return <Unanswered />;
  if (data === undefined) return null;
  const views = of(data, "task");
  return (
    <Late>
      {views.length > 0 && <Panels views={views} />}
      {data.observations.length > 0 && (
        <Observations rows={data.observations} left={data.left.observations} />
      )}
      <Unread failed={data.failed} />
    </Late>
  );
}

/** Where a factory is listed: what each of its views says in one line. */
export function FactorySummaryPlace(props: { readonly factory: string }) {
  const views = of(useContributed(props.factory).data, "factory");
  return <Lines views={views} inRow />;
}

/** In a factory's settings: each of its views as a panel. */
export function FactoryPanelsPlace(props: { readonly factory: string }) {
  const { factory } = props;
  const { data, isError } = usePart(factory, { kind: "bodies", of: "factory" });
  if (isError) return <Unanswered />;
  const views = of(data, "factory");
  if (views.length === 0) return null;
  return (
    <Late>
      <Panels views={views} level={3} />
      <Unread failed={data?.failed ?? []} />
    </Late>
  );
}

/** A page of a plugin's own: the one view, under the title the frame draws. */
export function PluginPagePlace(props: {
  readonly factory: string;
  /** `<plugin>/<name>`. */
  readonly view: string;
}) {
  const { factory, view } = props;
  const { data, isError } = usePart(factory, { kind: "bodies", of: "page" });
  if (isError) return <Unanswered />;
  const views = of(data, "page").filter(({ id }) => id === view);
  if (views.length === 0) return null;
  return (
    <Late>
      <Panels views={views} titled={false} />
    </Late>
  );
}

/**
 * Where tasks are listed: what the views of each task say of it in a word, by task. Every row of
 * the list shares the one request, and a list of a factory without plugins asks for nothing.
 */
export function useTaskLines(factory: string): ReadonlyMap<string, ReactNode> {
  const { data } = usePart(factory, { kind: "summaries" });
  return useMemo(() => {
    const lines = new Map<string, SummaryData[]>();
    for (const line of data?.summaries ?? [])
      lines.set(line.task, [...(lines.get(line.task) ?? []), line]);
    return new Map(
      [...lines].map(([task, said]) => [
        task,
        said.map(({ id, plugin, status, statistics }) => (
          <Chip
            key={id}
            text={status.word}
            detail={[
              `From ${plugin}`,
              ...statistics.map(({ label, value, unit }) =>
                figureText(label, value, unit),
              ),
            ].join(" · ")}
          />
        )),
      ]),
    );
  }, [data]);
}

/** The views of a factory that are pages of their own: an item of the navigation each. */
export function usePluginPages(factory: string | undefined) {
  const { data, isError } = useContributed(factory);
  return {
    /** False until the server has said which there are, or has failed to. */
    known: data !== undefined || isError,
    pages: of(data, "page").map(({ id, title }) => ({ id, title })),
  };
}
