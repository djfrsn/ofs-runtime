import {
  type BenchState,
  useHeld,
  type BenchSection,
} from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { Command } from "./command.tsx";
import {
  AnswerCards,
  Composer,
  GateActions,
  GateCard,
  GateOutput,
  GateText,
  HoldActions,
  HoldCard,
  HoldLine,
  HoldText,
  LockedNote,
  NotBuiltButton,
  NotBuiltLink,
} from "./gate-card.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

/** The answers, with the one that is chosen kept as a page keeps it, and the form's end. */
function Choice({ options }: { readonly options: readonly string[] }) {
  const [value, setValue] = useHeld(options[0] ?? "");
  return (
    <>
      <AnswerCards
        label="Your answer"
        choices={options.map((one, at) => ({
          value: one,
          label: one,
          hint: at === 0 ? "The next stage starts." : undefined,
        }))}
        value={value}
        onChange={setValue}
      />
      <GateActions>
        <NotBuiltButton text="Send back to…" about="send the task back" />
        <NotBuiltButton look="primary" text="Answer" about="answer the gate" />
      </GateActions>
      <Command look="quiet" command={`ofs answer g-1 ${value}`} />
      <LockedNote text="This page only reads." />
    </>
  );
}

const GATE_CARD_STATES: readonly BenchState[] = [
  {
    name: "gate",
    draw: (surface) => (
      <GateCard
        name={`ship-${surface}`}
        after="review"
        waiting="12m"
        since="10:30"
      >
        <GateText label="The gate asks" text="Ship this change?" />
        <GateOutput from="review" more="Open full output">
          <p>Nothing blocks.</p>
        </GateOutput>
        <Choice options={["approve", "reject"]} />
      </GateCard>
    ),
  },
  {
    name: "gate, long text",
    draw: (surface) => (
      <GateCard
        name={`${UNBROKEN}-${surface}`}
        after={UNBROKEN}
        waiting="12m"
        since="10:30"
      >
        <GateText label="The gate asks" text={LONG} />
        <GateOutput from={UNBROKEN} more="Open full output">
          <p>{LONG}</p>
        </GateOutput>
        <Choice options={[UNBROKEN, LONG, "no"]} />
      </GateCard>
    ),
  },
  {
    name: "hold",
    draw: () => (
      <HoldCard title="The factory changed" beside="25m ago">
        <HoldText>
          It stopped before <code>spec</code>.
        </HoldText>
        <HoldLine>
          <span>
            Factory digest <code>a3f91c</code> → <code>c71d0e</code>
          </span>
          <NotBuiltLink text="View changes" />
        </HoldLine>
        <HoldActions>
          <Button look="primary">Continue</Button>
          <NotBuiltButton text="Keep the old one" about="go on as before" />
        </HoldActions>
      </HoldCard>
    ),
  },
  {
    name: "reply, switched off",
    draw: (surface) => (
      <Composer
        to={`worker-${surface}`}
        context="at review · waiting on you"
        hint="Messages to a worker cannot be sent yet."
      />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  // After the parts of Metrics, where it stood in the list.
  { id: "gate-card", title: "GateCard", order: 398, states: GATE_CARD_STATES },
];
