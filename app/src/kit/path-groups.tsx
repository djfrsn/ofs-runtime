/**
 * The steps of a record under the states they lead to: each state is a row that opens the steps it
 * needs. The one the record is in is open, until a person closes it or opens another.
 */
import { useId, useState } from "react";
import "./path-groups.css";
import { type PathStep, PathStepRow } from "./path-list.tsx";
import { RecordIcon } from "./record-icon.tsx";
import { type StateStand, StateSign, standWords } from "./states.tsx";

export interface PathGroup {
  readonly id: string;
  readonly name: string;
  readonly stand: StateStand;
  /** How much of it is there; absent where its mark says it all. */
  readonly count?: string | undefined;
  /** The steps before the first state: a quiet row with an arrow. */
  readonly early?: true;
  /** It is open until a person closes it. */
  readonly open: boolean;
  readonly steps: readonly PathStep[];
  /** Steps of no state that come after it: always shown. */
  readonly after?: readonly PathStep[];
}

const rowsOf = (steps: readonly PathStep[]) =>
  steps.map((step) => <PathStepRow key={step.id} step={step} />);

function Group(props: {
  readonly group: PathGroup;
  readonly open: boolean;
  readonly onPress: () => void;
}) {
  const { group, open, onPress } = props;
  const { name, stand, count, early, steps, after = [] } = group;
  const id = useId();
  return (
    <>
      <li
        className="ofs-path-group"
        // Which steps it folds away, for what looks for the place of one.
        data-steps={steps.map((step) => step.id).join(" ")}
      >
        <button
          type="button"
          className="ofs-path-group-head"
          data-early={early}
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={onPress}
        >
          <StateSign stand={stand} />
          <span className="ofs-path-group-name">
            {name}
            {early !== true && (
              <span className="kit-spoken">: {standWords(stand)}</span>
            )}
          </span>
          {count !== undefined && (
            <span className="ofs-path-group-count">
              <span className="kit-spoken">, </span>
              {count}
            </span>
          )}
          {early && <RecordIcon name="more" />}
        </button>
        {open && (
          <ol id={id} className="ofs-path ofs-path-group-in">
            {rowsOf(steps)}
          </ol>
        )}
      </li>
      {rowsOf(after)}
    </>
  );
}

export function PathGroups(props: { readonly groups: readonly PathGroup[] }) {
  /** What a person opened or closed; the others follow the record. */
  const [turned, setTurned] = useState<ReadonlyMap<string, boolean>>(new Map());
  return (
    <ol className="ofs-path">
      {props.groups.map((group) => {
        const open = turned.get(group.id) ?? group.open;
        return (
          <Group
            key={group.id}
            group={group}
            open={open}
            onPress={() => setTurned(new Map([...turned, [group.id, !open]]))}
          />
        );
      })}
    </ol>
  );
}
