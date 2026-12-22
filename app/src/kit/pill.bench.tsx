import { LONG_TEXT, OnSurfaces, State, useHeld } from "../workbench/states.tsx";
import { Button } from "./button.tsx";
import { Badge, CountPill, SourcePill, StatusPill } from "./pill.tsx";

const STATES = ["ok", "fail", "run", "warn", "merge"] as const;

/** A run that fails when it is told to: the word and the colour change together. */
function Changes() {
  const [failed, setFailed] = useHeld(false);
  return (
    <>
      <StatusPill state={failed ? "fail" : "run"} live />{" "}
      <Button look="ghost" onClick={() => setFailed(!failed)}>
        Change
      </Button>
    </>
  );
}

function Counts() {
  const [count, setCount] = useHeld(8);
  return (
    <>
      <CountPill count={count} label="open gates" />{" "}
      <Button look="ghost" onClick={() => setCount(count + 1)}>
        Count
      </Button>
    </>
  );
}

const states = () => (
  <>
    {STATES.map((state) => (
      <State key={state} name={state}>
        <StatusPill state={state} />
      </State>
    ))}
    <State name="run, live">
      <StatusPill state="run" live />
    </State>
    <State name="with its own word">
      <StatusPill state="warn" word="Waiting for review" />
    </State>
    <State name="with no word">
      <StatusPill state="fail" word="" />
    </State>
    <State name="turns from run to fail">
      <Changes />
    </State>
    <State name="badge">
      <Badge text="Draft" />
    </State>
    <State name="count">
      <Counts />
    </State>
    <State name="count, large">
      <CountPill count={1204} label="tasks" />
    </State>
    <State name="source">
      <SourcePill source="GitHub" />
    </State>
    <State name="long text">
      <StatusPill state="ok" word={LONG_TEXT} />
      <Badge text={LONG_TEXT} />
      <SourcePill source={LONG_TEXT} />
    </State>
  </>
);

export const PillBench = () => <OnSurfaces states={states} />;
