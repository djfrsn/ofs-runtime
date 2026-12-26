import {
  type BenchState,
  useHeld,
  type BenchSection,
} from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { Command } from "./command.tsx";
import {
  AnswerCards,
  AnswerRefused,
  GateActions,
  GateForm,
  HoldCard,
  HoldText,
  LockedNote,
  NotBuiltButton,
  OffButton,
} from "./gate-card.tsx";
import {
  type CriteriaDraft,
  CriteriaEdit,
  changesIn,
} from "./gate-criteria.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const CRITERIA = [
  { id: "AC1", text: "Given two indexes, the swap is atomic." },
  { id: "AC2", text: "Given a failed swap, the old index still answers." },
  { id: "AC3", text: `Given a long criterion: ${LONG} ${UNBROKEN}` },
];

/** One of each change: a criterion removed, one with other words, and one added. */
const CHANGED: CriteriaDraft = {
  removed: ["AC1"],
  changed: { AC2: "Given a failed swap, the old index answers and says so." },
  added: ["Given a swap, the log names both indexes."],
};

/** The criteria in a gate's form, with the draft kept as a page keeps it. */
function Criteria(props: { readonly draft: CriteriaDraft }) {
  const [draft, setDraft] = useHeld(props.draft);
  const count = changesIn(draft);
  return (
    <CriteriaEdit
      label="Acceptance criteria"
      note={
        count === 0
          ? "They stay as they are."
          : `${count} changes go with the answer.`
      }
      list={CRITERIA}
      draft={draft}
      onChange={setDraft}
    />
  );
}

const criteria = (name: string, draft: CriteriaDraft): BenchState => ({
  name: `criteria in the form: ${name}`,
  draw: () => (
    <GateForm>
      <Criteria draft={draft} />
    </GateForm>
  ),
});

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

/** The form of a page that sends the answer itself: the second answer is one it may not give. */
function Sent(props: {
  readonly state: "rest" | "sending" | "refused" | "off";
  readonly gate: string;
}) {
  const { state, gate } = props;
  const [value, setValue] = useHeld("approve");
  return (
    <>
      <AnswerCards
        label="Your answer"
        choices={[
          { value: "approve", label: "approve" },
          {
            value: "reject",
            label: "reject",
            off: state === "off",
            hint: state === "off" ? "Not for this session." : undefined,
          },
        ]}
        value={value}
        onChange={setValue}
      />
      <GateActions>
        <NotBuiltButton text="Send back to…" about="send the task back" />
        {state === "off" ? (
          <OffButton look="primary" text="Answer" why="Not for this session" />
        ) : (
          <Button
            look="primary"
            loading={state === "sending"}
            loadingLabel=""
            aria-label={state === "sending" ? "Answering" : undefined}
          >
            Answer
          </Button>
        )}
      </GateActions>
      {state === "refused" && (
        <AnswerRefused
          gate={gate}
          reason={`gate g-1 was already answered. ${LONG}`}
          command={`ofs answer g-1 ${value}`}
        />
      )}
    </>
  );
}

const sent = (state: "rest" | "sending" | "refused" | "off"): BenchState => ({
  name: `gate the page answers: ${state}`,
  draw: (surface) => (
    <GateForm>
      <Sent state={state} gate={`ship-${state}-${surface}`} />
    </GateForm>
  ),
});

const GATE_CARD_STATES: readonly BenchState[] = [
  {
    name: "long text",
    draw: () => (
      <GateForm>
        <Choice options={[UNBROKEN, LONG, "no"]} />
      </GateForm>
    ),
  },
  sent("rest"),
  sent("sending"),
  sent("refused"),
  sent("off"),
  criteria("as they are", { removed: [], changed: {}, added: [] }),
  criteria("with changes", CHANGED),
  {
    name: "hold",
    draw: () => (
      <HoldCard title="The task is held" beside="25m ago">
        <HoldText>
          No agent is named that may do the next turn of <code>spec</code>.
        </HoldText>
      </HoldCard>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  // After the parts of Metrics, where it stood in the list.
  { id: "gate-card", title: "GateForm", order: 398, states: GATE_CARD_STATES },
];
