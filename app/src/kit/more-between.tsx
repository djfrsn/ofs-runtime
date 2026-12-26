/**
 * Between the first and the last of a list that is longer than a look: how many more there are. A
 * press opens them in place, and another folds them again. Its mark is the pair of arrows that
 * spread and gather, never the arrow of what opens under a line.
 */
import "./more-between.css";
import { RecordIcon } from "./record-icon.tsx";

export const MoreBetween = (props: {
  readonly count: number;
  /** What there are more of, for who does not see the list: "findings". */
  readonly what: string;
  readonly open: boolean;
  /** The id of the list they are in. */
  readonly controls: string;
  /** Said after the count while the list is folded. */
  readonly says?: string | undefined;
  readonly onPress: () => void;
}) => {
  const { count, what, open, says } = props;
  return (
    <button
      type="button"
      className="ofs-more-between"
      aria-expanded={open}
      aria-controls={props.controls}
      onClick={props.onPress}
    >
      <span>
        {open ? "Show fewer" : `${count.toLocaleString("en-US")} more`}
        <span className="kit-spoken"> {what}</span>
        {!open && says !== undefined && ` ${says}`}
      </span>
      <RecordIcon name={open ? "gather" : "spread"} />
    </button>
  );
};
