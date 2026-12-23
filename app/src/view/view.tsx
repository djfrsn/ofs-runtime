/**
 * A plugin's view, given as data, drawn with the components of the kit and nothing else
 * (docs/design/contributions.md): whole, small as a summary, and as its refusal. What it is given has
 * passed `checkView`.
 */
import { type ReactNode, useState } from "react";
import { componentsOf, isEmptyBody } from "../../../src/app/view.ts";
import {
  Content,
  type DataState,
  Empty,
  ErrorNotice,
  InPlace,
  Unavailable,
} from "../kit/data-state.tsx";
import { numberText } from "../kit/format.ts";
import { Row, Stack } from "../kit/layout.tsx";
import { Badge, SourcePill } from "../kit/pill.tsx";
import { StateWord } from "../kit/state-word.tsx";
import { Heading, Text } from "../kit/text.tsx";
import { ValueView } from "../kit/value.tsx";
import { landmarkNames, titleOf } from "./landmarks.ts";
import { narrowingOf, NOTHING_CHOSEN } from "./narrow.ts";
import { below, type Level, Parts } from "./part.tsx";
import type { ViewData, ViewProblem } from "./types.ts";

/** What there is of a view: its data, or one of the five states the host draws in its place. */
export type ViewState =
  | DataState
  | { readonly kind: "empty" }
  | { readonly kind: "stale"; readonly lastGood: Date }
  | { readonly kind: "unavailable" };

/** The plugin that supplied a view: the first part of its id. */
const pluginOf = ({ id }: ViewData) => id.slice(0, id.indexOf("/"));

/** The body, or what is drawn for it in this state. */
function inState(
  { title, id }: ViewData,
  plugin: string,
  state: ViewState,
  body: ReactNode,
): ReactNode {
  switch (state.kind) {
    // One component for these three, so that the body keeps what the reader set in it.
    case "ready":
    case "stale":
      return <Content state={state}>{body}</Content>;
    case "loading":
      return (
        <Content state={{ kind: "loading", label: `Loading ${title}` }}>
          {body}
        </Content>
      );
    case "empty":
      return (
        <Empty
          what="This view is empty"
          next={`It fills when ${plugin} has something to show.`}
        />
      );
    case "unavailable":
      return (
        <Unavailable
          what={`${plugin} does not answer`}
          next="There is no good data from before to show."
        />
      );
    case "error":
      return (
        <ErrorNotice
          what={state.message}
          next={`Reload the page to try again. If it stays, tell whoever maintains ${id}.`}
        />
      );
  }
}

interface ViewProps {
  readonly view: ViewData;
  readonly state: ViewState;
  /** The level of the view's own heading: 2 under the title of a page. */
  readonly level?: Level;
  /** For a page that draws one view more than once: tells the names of its landmarks apart. */
  readonly within?: string;
  /** False on a page of the view's own, whose title the frame draws: the mark stands alone. */
  readonly titled?: boolean;
}

function Whole({ view, state, level = 2, within, titled = true }: ViewProps) {
  const [chosen, choose] = useState(NOTHING_CHOSEN);
  const plugin = pluginOf(view);
  const named = (name: string) =>
    within === undefined ? name : `${name}, ${within}`;
  const names = landmarkNames(view);
  const narrowings = componentsOf(view.body).flatMap(([, part]) =>
    part.type === "filter" ? (narrowingOf(part, chosen) ?? []) : [],
  );
  return (
    <section aria-label={named(view.title)}>
      <Stack>
        <Row>
          {titled && <Heading text={view.title} level={level} />}
          <SourcePill source={plugin} />
        </Row>
        {inState(
          view,
          plugin,
          state,
          <Parts
            parts={view.body}
            around={{
              plugin,
              // Without its own heading the parts stand right under the page's title.
              level: titled ? below(level) : level,
              nameOf: (part) => named(names.get(part) ?? titleOf(part)),
              chosen,
              choose,
              narrowings,
            }}
          />,
        )}
      </Stack>
    </section>
  );
}

/** The whole view. One with an empty body is not there at all, in any state. */
export function View(props: ViewProps) {
  const { view } = props;
  // By its id, so that another view does not start with what was chosen in this one.
  return isEmptyBody(view.body) ? null : <Whole key={view.id} {...props} />;
}

/** The status and the statistics, each with its words. */
function SummaryData(props: {
  readonly summary: NonNullable<ViewData["summary"]>;
}) {
  const { status, statistics = [] } = props.summary;
  return (
    <>
      <StateWord tone={status.tone} word={status.word} />
      {[...statistics.entries()].map(([place, { label, value, unit }]) => (
        <Text
          key={place}
          text={`${label}: ${value === null ? "not recorded" : numberText(value, unit)}`}
        />
      ))}
    </>
  );
}

function summaryInState(state: ViewState, data: ReactNode): ReactNode {
  switch (state.kind) {
    case "ready":
      return data;
    case "loading":
    case "error":
      return <InPlace state={state} empty="" />;
    case "empty":
      return <Badge text="Empty" />;
    case "unavailable":
      return <Badge text="Unavailable" />;
    case "stale":
      return (
        <>
          {data}
          <Badge text="Stale" />
          <ValueView
            value={{ type: "time", at: state.lastGood.toISOString() }}
          />
        </>
      );
  }
}

/** The same view on one line, where tasks or factories are listed. */
export function ViewSummary(props: {
  readonly view: ViewData;
  readonly state: ViewState;
}) {
  const { view, state } = props;
  if (view.summary === undefined || isEmptyBody(view.body)) return null;
  return (
    <Row gap="small">
      {summaryInState(state, <SummaryData summary={view.summary} />)}
      <SourcePill source={pluginOf(view)} />
    </Row>
  );
}

/** How many problems are written out; `ofs view check` prints them all. */
const PROBLEMS_SHOWN = 5;

/** What is drawn in place of a view that `checkView` refused: nothing of it, and why. */
export function ViewRefused(props: {
  /** The file or the id it is known by. */
  readonly name: string;
  readonly problems: readonly ViewProblem[];
}) {
  const { name, problems } = props;
  const shown = problems
    .slice(0, PROBLEMS_SHOWN)
    .map(({ path, message }) => `${path}: ${message}`);
  const more = problems.length - shown.length;
  return (
    <ErrorNotice
      what={`${name} is refused`}
      next={[...shown, ...(more > 0 ? [`and ${more} more`] : [])].join("; ")}
    />
  );
}
