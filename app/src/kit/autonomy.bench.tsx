/**
 * The parts the Reliability tab of Metrics added to the kit, as the design's boards have them: the
 * numbers of how often a person was needed, the counts by kind, the chart by day, and whether the
 * numbers are compared.
 */
import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import {
  AutonomyCard,
  AutonomyCards,
  AutonomyTile,
  AutonomyTiles,
  AutonomyWords,
  FewNote,
  KindRows,
  NobodyNeeded,
} from "./autonomy.tsx";
import { type ChartDay, DayChart } from "./day-chart.tsx";
import { Row, Stack } from "./layout.tsx";
import { Comparison } from "./metric-filter.tsx";
import { LONG, TASKS, UNBROKEN } from "./samples.ts";

const MEANS = { text: "Times a person had to step in. Lower is better." };

const ROWS = [
  { id: "a", name: "Retried a failed task", count: 21, to: TASKS, end: "0.05" },
  { id: "b", name: "Answered a limit", count: 8, to: TASKS, end: "0.02" },
  { id: "c", name: "Merged by hand", count: 0, end: "" },
];

const SEEN: readonly (readonly [string, number, number | null, number])[] = [
  ["Thu Dec 10", 4, 0.67, 2],
  ["Fri Dec 11", 3, 0.64, 1],
  ["Sat Dec 12", 0, 0.66, 0],
  ["Sun Dec 13", 2, 0.7, 0],
  ["Mon Dec 14", 0, 0.7, 0],
  ["Tue Dec 15", 5, 0.68, 7],
  ["Wed Dec 16", 1, 1, 1],
];

const DAYS: readonly ChartDay[] = SEEN.map(([name, tasks, share, needed]) => ({
  name,
  tick: name,
  tasks,
  share,
  needed,
}));

const COMPARED: readonly ChartDay[] = DAYS.map((day, at) =>
  Object.assign({ before: at === 2 ? null : 0.5 + at * 0.03 }, day),
);

const chart = (title: string, body: Parameters<typeof DayChart>[0]) => (
  <AutonomyCard title={title} under="A line under the heading">
    <DayChart {...body} />
  </AutonomyCard>
);

const STATES: readonly BenchState[] = [
  {
    name: "Tiles: the first, moved, and one not counted",
    draw: () => (
      <AutonomyTiles>
        <AutonomyTile
          label="Done autonomously"
          about={MEANS}
          look="lead"
          value="71%"
          note="104 of 146 tasks that ended · was 58%"
          moved={{ text: "13 pts", went: "up", good: true }}
        />
        <AutonomyTile
          label="Needed you"
          about={MEANS}
          value="44"
          note="0.35 per task · was 23"
          moved={{ text: "21", went: "up", good: false }}
        />
        <AutonomyTile
          label="You steered"
          about={MEANS}
          look="uncounted"
          value="15"
          note="was 12 · not compared"
        />
      </AutonomyTiles>
    ),
  },
  {
    name: "Tiles: few, loading, not recorded and long",
    draw: () => (
      <AutonomyTiles>
        <AutonomyTile
          label="Few"
          about={MEANS}
          look="lead"
          quiet
          value="71%"
          note="5 of 7 tasks that ended"
        />
        <AutonomyTile
          label="Loading"
          about={MEANS}
          value={null}
          note=""
          state={{ kind: "loading" }}
        />
        <AutonomyTile label="Absent" about={MEANS} value={null} note="" />
        <AutonomyTile
          label="Long"
          about={MEANS}
          value="1,234,567,890"
          note={LONG}
        />
      </AutonomyTiles>
    ),
  },
  {
    name: "Tile, what it means, open",
    draw: () => (
      <AutonomyTile
        label="Needed you"
        about={{ ...MEANS, open: true }}
        value="64"
        note="0.15 per task"
      />
    ),
  },
  {
    name: "Counts by kind, and those not counted",
    draw: () => (
      <AutonomyCards
        wide={
          <AutonomyCard title="One number" under="Over the width" value="–">
            <AutonomyWords>A sentence in a card.</AutonomyWords>
          </AutonomyCard>
        }
      >
        <AutonomyCard
          title="What it needed you for"
          about={MEANS}
          under="29 times"
        >
          <KindRows label="What it needed you for" rows={ROWS} />
        </AutonomyCard>
        <AutonomyCard title="Not counted" under="29 times" uncounted>
          <KindRows
            label="Not counted"
            rows={[
              ...ROWS,
              { id: "d", name: UNBROKEN, count: 12_345, end: "+12,345" },
            ]}
          />
        </AutonomyCard>
      </AutonomyCards>
    ),
  },
  {
    name: "Counts by kind, nobody needed and loading",
    draw: () => (
      <AutonomyCards>
        <AutonomyCard title="Nobody" under="No count">
          <NobodyNeeded
            title="It didn’t need you in the last 30 days"
            text="33 tasks ended."
          />
        </AutonomyCard>
        <AutonomyCard title="Awaited" under="No count yet">
          <KindRows label="Awaited" rows={ROWS} loading />
        </AutonomyCard>
      </AutonomyCards>
    ),
  },
  {
    name: "Too few tasks, with and without a way to more",
    draw: () => (
      <Stack>
        <FewNote
          lead="7 tasks ended today."
          text="Too few to mean much."
          more={{ label: "Show the last 90 days", to: TASKS }}
        />
        <FewNote lead="7 tasks ended in all." text="Too few to mean much." />
      </Stack>
    ),
  },
  {
    name: "Day chart, days without a task, and the numbers of one",
    draw: () => chart("Days", { title: "Days", days: DAYS, at: 2 }),
  },
  {
    name: "Day chart, compared, the numbers of the last day",
    draw: () =>
      chart("Compared", {
        title: "Compared",
        days: COMPARED,
        beforeName: "Previous 7 days",
        at: 6,
      }),
  },
  {
    name: "Day chart, faint",
    draw: () => chart("Faint", { title: "Faint", days: DAYS, faint: true }),
  },
  {
    name: "Day chart, loading",
    draw: () =>
      chart("Awaited days", { title: "Awaited days", days: [], loading: true }),
  },
  {
    name: "Comparison: off, on, and nothing to compare with",
    draw: () => (
      <Row>
        <Comparison with="previous 30 days" on={false} onChange={() => {}} />
        <Comparison with="previous 30 days" on onChange={() => {}} />
        <Comparison with="" on={false} onChange={() => {}} />
      </Row>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "autonomy-parts",
    title: "Metric parts: how often a person was needed",
    // After the parts of money.
    order: 397,
    states: STATES,
    // Cards of a page: none of them stands in a card.
    on: ["window"],
  },
];
