import {
  type BenchState,
  useHeld,
  type BenchSection,
} from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { Stack } from "./layout.tsx";
import { ELSEWHERE, LONG, UNBROKEN } from "./samples.ts";
import { Timeline, type TimelineRow } from "./timeline.tsx";

const ROWS: readonly TimelineRow[] = [
  {
    id: "started",
    at: "2026-12-22T14:05:09Z",
    status: { tone: "neutral", word: "started" },
    text: "The task was started with the Blueprint web",
  },
  {
    id: "check",
    at: "2026-12-22T14:21:40Z",
    status: { tone: "bad", word: "failed" },
    text: "npm run check",
  },
  {
    id: "outside",
    at: "2026-12-22T14:30:00Z",
    status: { tone: "good", word: "passed" },
    text: "The build of the pull request",
    from: "example.ci",
    to: ELSEWHERE,
  },
  {
    id: "now",
    at: "2026-12-22T14:31:11Z",
    status: { tone: "pending", word: "running", live: true },
    text: "Review",
  },
];

const COUNT = 5000;
const START = Date.parse("2026-12-01T00:00:00Z");

const MANY: readonly TimelineRow[] = Array.from(
  { length: COUNT },
  (_, index) => ({
    id: String(index),
    at: new Date(START + index * 60_000).toISOString(),
    status: { tone: "good", word: "passed" },
    text: `Turn ${index + 1}`,
  }),
);

const arrived = (count: number): TimelineRow => ({
  id: `arrived-${count}`,
  at: "2026-12-22T14:40:00Z",
  status: { tone: "warning", word: "waiting for you" },
  text: "Approve the pull request",
});

/** A row arrives for each press. */
function Arrives(props: { readonly surface: string }) {
  const [rows, setRows] = useHeld(ROWS);
  return (
    <Stack gap="small">
      <Timeline label={`Events, rest, ${props.surface}`} rows={rows} />
      <div>
        <Button dense onClick={() => setRows([...rows, arrived(rows.length)])}>
          Add a row
        </Button>
      </div>
    </Stack>
  );
}

const TIMELINE_STATES: readonly BenchState[] = [
  { name: "Rest", draw: (surface) => <Arrives surface={surface} /> },
  {
    name: "Focus",
    force: "focus",
    draw: (surface) => (
      <Timeline label={`Events, focus, ${surface}`} rows={ROWS} />
    ),
  },
  {
    name: "Hover",
    force: "hover",
    draw: (surface) => (
      <Timeline label={`Events, hover, ${surface}`} rows={ROWS} />
    ),
  },
  {
    name: "Pressed",
    force: "pressed",
    draw: (surface) => (
      <Timeline label={`Events, pressed, ${surface}`} rows={ROWS} />
    ),
  },
  {
    name: "5,000 rows",
    draw: (surface) => (
      <Timeline label={`Events, 5,000 rows, ${surface}`} rows={MANY} />
    ),
  },
  {
    name: "Loading",
    draw: (surface) => (
      <Timeline
        label={`Events, loading, ${surface}`}
        rows={[]}
        state={{ kind: "loading" }}
        holds={4}
      />
    ),
  },
  {
    name: "Empty",
    draw: (surface) => (
      <Timeline
        label={`Events, empty, ${surface}`}
        rows={[]}
        empty="Nothing has happened: the task waits for a runner"
      />
    ),
  },
  {
    name: "Error",
    draw: (surface) => (
      <Timeline
        label={`Events, error, ${surface}`}
        rows={[]}
        state={{
          kind: "error",
          message: "The log could not be read. Reload the page.",
        }}
      />
    ),
  },
  {
    name: "Long text",
    draw: (surface) => (
      <Timeline
        label={`Events, long text, ${surface}`}
        rows={[
          {
            id: "long",
            at: "2026-12-22T14:05:09Z",
            status: { tone: "warning", word: "waiting for a person" },
            text: `${LONG} ${UNBROKEN}`,
            from: "example.a-plugin-with-a-long-name",
          },
          ...ROWS,
        ]}
      />
    ),
  },
  {
    name: "No text",
    draw: (surface) => (
      <Timeline
        label={`Events, no text, ${surface}`}
        rows={[
          {
            id: "bare",
            at: "2026-12-22T14:05:09Z",
            status: { tone: "bad", word: "" },
            text: "",
          },
        ]}
      />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "timeline", title: "Timeline", order: 380, states: TIMELINE_STATES },
];
