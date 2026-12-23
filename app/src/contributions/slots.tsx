/**
 * What a plugin adds, drawn: its views through the one renderer of views (`../view/`), with the
 * kit's components and nothing else, and what it observed of a task as rows of a timeline. This
 * module is loaded only by a page that has something of a plugin to show (`places.tsx`), so a
 * factory without plugins pays for none of it.
 *
 * A view is drawn only as `checkView` returns it here, whatever the server sent. One that is refused,
 * or whose plugin does not answer, is a small notice in its place with the plugin's name, and the
 * rest of the page is as it was.
 */
import { checkView } from "../../../src/app/view.ts";
import { ErrorNotice, Unavailable } from "../kit/data-state.tsx";
import { Row, Stack } from "../kit/layout.tsx";
import { SourcePill } from "../kit/pill.tsx";
import { Heading, Hint } from "../kit/text.tsx";
import { Timeline, type TimelineRow } from "../kit/timeline.tsx";
import type { ViewData } from "../view/types.ts";
import { View, type ViewState, ViewSummary } from "../view/view.tsx";
import type { ObservationData, ViewEntry } from "./reads.ts";

type Level = 2 | 3 | 4;

/** The view of an entry as this page's own check returns it, or why it is not drawn. */
function drawn(
  entry: ViewEntry,
):
  | { readonly view: ViewData; readonly state: ViewState }
  | { readonly why: string } {
  if (entry.state === "unavailable") return { why: "" };
  if (entry.state === "refused" || entry.view === undefined) {
    const [first] = entry.problems ?? [];
    return {
      why: first === undefined ? "" : `${first.path}: ${first.message}`,
    };
  }
  const checked = checkView(entry.view);
  if (!checked.ok) {
    const [first] = checked.problems;
    return {
      why: first === undefined ? "" : `${first.path}: ${first.message}`,
    };
  }
  const stale = entry.state === "stale" && entry.at !== undefined;
  return {
    view: checked.view,
    state: stale
      ? { kind: "stale", lastGood: new Date(entry.at ?? 0) }
      : { kind: "ready" },
  };
}

/** The frame of a view that has no body to draw: its title, the plugin's mark, and what is said. */
function Undrawn(props: {
  readonly entry: ViewEntry;
  readonly level: Level;
  readonly why: string;
  readonly titled: boolean;
}) {
  const { entry, level, why, titled } = props;
  const gone = entry.state === "unavailable";
  return (
    <section aria-label={entry.title}>
      <Stack>
        <Row>
          {titled && <Heading text={entry.title} level={level} />}
          <SourcePill source={entry.plugin} />
        </Row>
        {gone ? (
          <Unavailable
            what={`${entry.plugin} does not answer`}
            next={`It has supplied nothing for this view yet. See: ofs plugin doctor ${entry.plugin}`}
          />
        ) : (
          <ErrorNotice
            what="This view could not be drawn"
            next={`${entry.plugin} supplied a view this control room refuses${why === "" ? "." : ` (${why}).`} Its author can check it with: ofs view check <file>`}
          />
        )}
      </Stack>
    </section>
  );
}

/** Each view whole, one below the other: the plugins by id, as the server gives them. */
export function Panels(props: {
  readonly views: readonly ViewEntry[];
  /** The level of each view's own heading. */
  readonly level?: Level;
  /** False on a page of the view's own, whose title the frame draws. */
  readonly titled?: boolean;
}) {
  const { views, level = 2, titled = true } = props;
  return (
    <Stack gap="large">
      {views.map((entry) => {
        const found = drawn(entry);
        return "view" in found ? (
          <View
            key={entry.id}
            view={found.view}
            state={found.state}
            level={level}
            titled={titled}
          />
        ) : (
          <Undrawn
            key={entry.id}
            entry={entry}
            level={level}
            why={found.why}
            titled={titled}
          />
        );
      })}
    </Stack>
  );
}

/** What each view says in one line. A view without a summary, or one that is not drawn, says nothing. */
export function Summaries(props: { readonly views: readonly ViewEntry[] }) {
  const lines = props.views.flatMap((entry) => {
    const found = drawn(entry);
    if (!("view" in found) || found.view.summary === undefined) return [];
    // A summary is drawn with its view's body or without it: the server sends the line alone.
    const view = { ...found.view, body: [{ type: "divider" as const }] };
    return [<ViewSummary key={entry.id} view={view} state={found.state} />];
  });
  return lines.length === 0 ? null : <Row gap="medium">{lines}</Row>;
}

const WORD = {
  neutral: "Noted",
  good: "Good",
  warning: "Warning",
  bad: "Bad",
  pending: "Pending",
} as const;

/** What plugins observed of a task, by its own time, each row marked with the plugin it is from. */
export function Observations(props: {
  readonly rows: readonly ObservationData[];
  /** How many older ones the server left out. */
  readonly left: number;
}) {
  const { rows, left } = props;
  const lines: TimelineRow[] = rows.map((row) => ({
    id: `${row.plugin} ${row.id}`,
    at: row.time,
    status: { tone: row.status, word: WORD[row.status] },
    text: row.text,
    from: row.gone ? `${row.plugin} (no longer enabled)` : row.plugin,
    ...(row.link !== undefined && { to: row.link }),
  }));
  return (
    <section aria-label="Observed by plugins">
      <Stack>
        <Heading text="Observed by plugins" level={2} />
        <Timeline label="What plugins observed of this task" rows={lines} />
        {left > 0 && (
          <Hint
            text={`${left} older ${left === 1 ? "one is" : "ones are"} not shown`}
            detail="ofs plugin records lists them all."
          />
        )}
      </Stack>
    </section>
  );
}
