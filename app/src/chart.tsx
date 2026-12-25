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

const TICK = { fill: "var(--ofs-ink-500)" };
const DOT = { fill: "var(--ofs-surface-card)", strokeDasharray: "none" };
const LINE = "var(--ofs-line-hairline)";
const FINISHED = "var(--ofs-chart-blue)";
const SENT_BACK = "var(--ofs-chart-pink)";

export function Chart() {
  return (
    <figure>
      <figcaption>
        Tasks per day (example data; nothing was recorded for sent back on
        Wednesday)
      </figcaption>
      <ComposedChart
        width={560}
        height={240}
        data={DAYS}
        role="img"
        title="Tasks per day: finished and sent back"
      >
        <defs>
          <pattern
            id="hatched"
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="6" height="6" fill={FINISHED} opacity="0.35" />
            <rect width="3" height="6" fill={FINISHED} />
          </pattern>
        </defs>
        <CartesianGrid vertical={false} stroke={LINE} />
        <XAxis dataKey="day" tick={TICK} stroke={LINE} />
        <YAxis allowDecimals={false} tick={TICK} stroke={LINE} />
        <Tooltip />
        <Legend />
        <Bar
          dataKey="finished"
          name="Finished"
          fill="url(#hatched)"
          stroke={FINISHED}
          barSize={24}
          radius={[4, 4, 0, 0]}
          isAnimationActive={false}
        />
        <Line
          dataKey="sentBack"
          name="Sent back"
          stroke={SENT_BACK}
          strokeWidth={2}
          strokeDasharray="6 4"
          dot={DOT}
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
