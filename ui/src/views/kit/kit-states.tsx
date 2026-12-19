/**
 * Kit page: states that are not a task's status, each a symbol and a word (StateMark), as the
 * views use them: a trial's outcome, a proposal's state, a scorer's validation, who acted.
 */
import { StateMark } from "../../kit/state-mark.tsx";
import { Group, Specimen } from "./kit-parts.tsx";

export function States() {
  return (
    <Group id="kit-states" title="States">
      <Specimen name="StateMark, unframed: a trial's outcome">
        <StateMark
          symbol="disc-tick"
          meaning="outcome-pass"
          word="pass"
          strong
          data-outcome="pass"
        />
        <StateMark
          symbol="square-cross"
          meaning="outcome-fail"
          word="fail"
          strong
        />
        <StateMark
          symbol="ring-dashed"
          meaning="outcome-not-run"
          word="not run"
          emphasis="quiet"
          strong
        />
        <StateMark
          symbol="diamond-outline"
          meaning="outcome-other"
          word="timeout"
          strong
        />
      </Specimen>
      <Specimen name="StateMark, framed as a status: a proposal's state">
        <StateMark
          frame="status"
          symbol="ring-half"
          meaning="proposal-open"
          word="open"
          emphasis="attention"
          title="a person has not merged or dismissed it yet"
        />
        <StateMark
          frame="status"
          symbol="disc-tick"
          meaning="proposal-merged"
          word="merged"
        />
        <StateMark
          frame="status"
          symbol="ring-slash"
          meaning="proposal-dismissed"
          word="dismissed"
        />
        <StateMark
          frame="status"
          symbol="square-cross"
          meaning="proposal-refused"
          word="refused"
        />
      </Specimen>
      <Specimen name="StateMark as a badge: validation, who acted">
        <StateMark
          frame="badge"
          symbol="ring-tick"
          meaning="validated"
          word="validated"
        />
        <StateMark
          frame="badge"
          tone="outline"
          symbol="triangle-bar"
          meaning="unvalidated"
          word="unvalidated"
        />
        <StateMark frame="badge" tone="accent" symbol="person" word="person" />
        <StateMark
          frame="badge"
          tone="outline"
          symbol="code"
          word="not a person"
        />
      </Specimen>
    </Group>
  );
}
