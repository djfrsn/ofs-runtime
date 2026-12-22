import { InPlace, READY } from "./data-state.tsx";
import { type Value, ValueView } from "./value.tsx";
import "./key-value.css";

export interface Pair {
  /** Names the pair; no two of a list have the same. */
  readonly label: string;
  readonly value: Value;
}

/** A list of labels, each with its value. A value that is missing says so. */
export function KeyValue(props: {
  readonly pairs: readonly Pair[];
  readonly empty?: string;
}) {
  const { pairs, empty = "Nothing recorded" } = props;
  if (pairs.length === 0) return <InPlace state={READY} empty={empty} />;
  return (
    <dl className="ofs-pairs">
      {pairs.map(({ label, value }) => (
        <div key={label} className="ofs-pair">
          <dt>{label}</dt>
          <dd>
            <ValueView value={value} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
