/**
 * How risky a change is, as three bars and no word: how many are filled says the level. While it is
 * pointed at or has the focus it says what the level means and what gave the change that level.
 */
import "./risk-mark.css";
import { Tooltip } from "./tooltip.tsx";

const LEVELS = {
  low: { bars: 1, name: "Low risk" },
  medium: { bars: 2, name: "Medium risk" },
  high: { bars: 3, name: "High risk" },
};

export type RiskLevel = keyof typeof LEVELS;

export interface ShownRisk {
  readonly level: RiskLevel;
  /** Who reviews a change of this level. */
  readonly means: string;
  /** What gave this change the level. */
  readonly why: string;
}

export function RiskMark(props: {
  readonly risk: ShownRisk;
  /** Keeps its words shown, for the workbench. */
  readonly open?: boolean;
}) {
  const { level, means, why } = props.risk;
  const { bars, name } = LEVELS[level];
  return (
    <Tooltip
      title={name}
      text={means}
      note={why}
      stays
      open={props.open ?? false}
    >
      <span
        className="ofs-risk"
        role="img"
        aria-label={`${name}. ${means} ${why}`}
        tabIndex={0}
        data-level={level}
      >
        {[1, 2, 3].map((bar) => (
          <span key={bar} data-on={bar <= bars} />
        ))}
      </span>
    </Tooltip>
  );
}
