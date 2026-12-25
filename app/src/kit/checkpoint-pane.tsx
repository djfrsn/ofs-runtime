/**
 * A blueprint's checkpoints in the panel beside its drawing: where a task can be told to stop,
 * which gates an approval answers ahead, how a task uses them, and the lines of the factory's file
 * that say so. Made of the panel's own folds (`inspector.tsx`).
 */
import "./checkpoint.css";
import { Fold } from "./inspector.tsx";
import { RecordIcon } from "./record-icon.tsx";

export interface CheckpointRow {
  readonly name: string;
  /** Where it stands: "after Scoping · before Spec". */
  readonly place: string;
  /** The same by identifiers, as the factory's file has them: the title of it. */
  readonly placeKnown: string;
  /** How many tasks stopped at it: "2 tasks". */
  readonly count: string;
}

export interface GateRule {
  readonly id: string;
  readonly gate: string;
  /** Where it opens: "after Scoping". Two stages may have a gate of one name. */
  readonly place: string;
  readonly rule: "no" | "yes";
  readonly why: string;
}

const RULES = {
  no: { text: "No", icon: undefined },
  yes: { text: "Yes", icon: "link" },
} as const;

const USES = [
  "You answer a gate and pick how far to run: the next stage, a checkpoint, or the pull request.",
  "Gates on the way that are pre-approvable are answered by your approval. Others still stop.",
  "At the checkpoint the task stops. Continue it, or iterate a stage with a note.",
];

export const CheckpointsPane = (props: {
  readonly checkpoints: readonly CheckpointRow[];
  readonly gates: readonly GateRule[];
  /** The file that declares them, and its lines as written; absent where they cannot be told. */
  readonly source?:
    | { readonly file: string; readonly text: string }
    | undefined;
}) => (
  <>
    <Fold title="Checkpoints" count={props.checkpoints.length} open>
      {props.checkpoints.map(({ name, place, placeKnown, count }) => (
        <div key={name} className="ofs-checkpoint-pick">
          <span className="ofs-run-step-mark" data-kind="checkpoint">
            <RecordIcon name="flag" />
          </span>
          <span className="ofs-checkpoint-pick-words">
            <code title={name}>{name}</code>
            <span title={placeKnown}>{place}</span>
          </span>
          <span className="ofs-checkpoint-pick-count">{count}</span>
        </div>
      ))}
    </Fold>
    <Fold title="Gates" count={props.gates.length} open>
      <table className="ofs-checkpoint-rules">
        <thead>
          <tr>
            <th scope="col">Gate</th>
            <th scope="col">Pre-approvable</th>
            <th scope="col">Why</th>
          </tr>
        </thead>
        <tbody>
          {props.gates.map(({ id, gate, place, rule, why }) => {
            const { text, icon } = RULES[rule];
            return (
              <tr key={id}>
                <td>
                  <code title={gate}>{gate}</code>
                  <span>{place}</span>
                </td>
                <td>
                  <span className="ofs-checkpoint-rule" data-rule={rule}>
                    {icon !== undefined && <RecordIcon name={icon} />}
                    {text}
                  </span>
                </td>
                <td>{why}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Fold>
    <Fold title="How a task uses them" open>
      <ol className="ofs-checkpoint-uses">
        {USES.map((use, at) => (
          <li key={use}>
            <span aria-hidden="true">{at + 1}</span>
            <span>{use}</span>
          </li>
        ))}
      </ol>
    </Fold>
    {props.source !== undefined && (
      <Fold title={`In ${props.source.file}`} open>
        {/* What scrolls is reached by keyboard. */}
        <pre className="ofs-checkpoint-source" tabIndex={0}>
          {props.source.text}
        </pre>
      </Fold>
    )}
  </>
);
