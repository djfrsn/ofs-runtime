/**
 * A Recharts chart with the two rules every chart of the control room keeps: a series is told
 * apart by its shape and not by colour alone (hatched bars, a dashed line), and a missing value is
 * a gap and not a zero. The data are an example, and the caption says so.
 */
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const DAYS = [
  { day: "Mon", finished: 4, sentBack: 2 },
  { day: "Tue", finished: 6, sentBack: 3 },
  { day: "Wed", finished: 3, sentBack: null },
  { day: "Thu", finished: 7, sentBack: 1 },
  { day: "Fri", finished: 5, sentBack: 2 },
];

const TICK = { fill: "var(--ink-quiet)" };

export function Chart() {
  return (
    <figure>
      <figcaption>
        Runs per day (example data; nothing was recorded for sent back on
        Wednesday)
      </figcaption>
      <ComposedChart
        width={560}
        height={240}
        data={DAYS}
        role="img"
        title="Runs per day: finished and sent back"
      >
        <defs>
          <pattern
            id="hatched"
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="6" height="6" fill="var(--series-1)" opacity="0.35" />
            <rect width="3" height="6" fill="var(--series-1)" />
          </pattern>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--line)" />
        <XAxis dataKey="day" tick={TICK} stroke="var(--line)" />
        <YAxis allowDecimals={false} tick={TICK} stroke="var(--line)" />
        <Tooltip />
        <Legend />
        <Bar
          dataKey="finished"
          name="Finished"
          fill="url(#hatched)"
          stroke="var(--series-1)"
          barSize={24}
          radius={[4, 4, 0, 0]}
          isAnimationActive={false}
        />
        <Line
          dataKey="sentBack"
          name="Sent back"
          stroke="var(--series-2)"
          strokeWidth={2}
          strokeDasharray="6 4"
          connectNulls={false}
          isAnimationActive={false}
        />
      </ComposedChart>
      <details>
        <summary>The same as a table</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Finished</th>
              <th scope="col">Sent back</th>
            </tr>
          </thead>
          <tbody>
            {DAYS.map((row) => (
              <tr key={row.day}>
                <th scope="row">{row.day}</th>
                <td>{row.finished}</td>
                <td>{row.sentBack ?? "not recorded"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
