import {
  type BenchSection,
  type BenchState,
  useHeld,
} from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { AnswerRefused, OffButton } from "./gate-card.tsx";
import {
  Question,
  QuestionList,
  QuestionNote,
  QuestionRow,
  QuestionText,
  QuestionWords,
} from "./question.tsx";
import { QuietMark } from "./record.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

/** Drawn on each surface: every one is of a gate of its own. */
const Refused = (props: { readonly on: string }) => (
  <AnswerRefused
    gate={`approve-plan, on ${props.on}`}
    reason={`gate g-1 was already answered. ${LONG}`}
    command="ofs answer g-1 approve"
  />
);

/** More of them than the open box has room for. */
const STEPS = Array.from({ length: 30 }, (_, at) => ({
  key: String(at),
  text: `Step ${at + 1} of the plan`,
}));

const Rows = () => (
  <>
    <QuestionRow label="Goal" text={LONG}>
      <QuestionText text={LONG} />
    </QuestionRow>
    <QuestionRow label="Steps" text="30 · Step 1 of the plan" end="30 steps">
      <QuestionList items={STEPS} />
    </QuestionRow>
    <QuestionRow label="Risk" text="Low" />
  </>
);

function Note({ on }: { readonly on: string }) {
  const [text, setText] = useHeld("");
  return (
    <QuestionNote
      label="Note to implementer"
      placeholder="Note"
      keep={`bench:question:${on}`}
      value={text}
      onText={setText}
    />
  );
}

const Answers = (props: { readonly sending?: boolean }) => (
  <>
    <Button aria-disabled={props.sending}>Rework</Button>
    <Button
      look="primary"
      loading={props.sending === true}
      loadingLabel="Sending"
    >
      Approve
    </Button>
  </>
);

/** The box is a landmark, whose name is its own on the page: each has its state and surface in it. */
const asked = (
  name: string,
  other: Partial<Parameters<typeof Question>[0]> = {},
): BenchState => ({
  name,
  draw: (surface) => (
    <Question
      label={`${name}, on ${surface}`}
      tone="ask"
      title="Build it this way?"
      when="Waiting 12m"
      since="10:30"
      note={<Note on={`${name}-${surface}`} />}
      actions={<Answers />}
      {...other}
    >
      {other.children ?? <Rows />}
    </Question>
  ),
});

const QUESTION_STATES: readonly BenchState[] = [
  asked("rows closed"),
  { ...asked("rows closed, hover"), force: "hover" },
  { ...asked("rows closed, focus"), force: "focus" },
  asked("one of two", {
    steps: { at: 1, of: 2, before: () => undefined, after: () => undefined },
  }),
  asked("text that is read first", {
    children: <QuestionWords>{LONG}</QuestionWords>,
  }),
  asked("sending", { actions: <Answers sending /> }),
  {
    name: "refused",
    draw: (surface) =>
      asked("refused", { refused: <Refused on={surface} /> }).draw(surface),
  },
  asked("not for this session", {
    said: (
      <>
        <QuietMark icon="eye" text="Read only" /> This page only reads.
      </>
    ),
    actions: (
      <>
        <OffButton text="Rework" why="This page only reads" />
        <OffButton look="primary" text="Approve" why="This page only reads" />
      </>
    ),
  }),
  asked("failed", {
    tone: "fail",
    title: (
      <>
        <code>unit-tests</code> failed in Unit tests
      </>
    ),
    when: "18m ago",
    note: undefined,
  }),
  asked("stopped at a checkpoint", {
    tone: "stop",
    title: (
      <>
        Reached checkpoint <code>reviewed</code>
      </>
    ),
    when: "Stopped 4m ago",
    note: undefined,
  }),
  asked("long text", {
    title: `${LONG} ${UNBROKEN}`,
    children: (
      <QuestionRow label={UNBROKEN} text={UNBROKEN} end={LONG}>
        <QuestionText text={UNBROKEN} />
      </QuestionRow>
    ),
    actions: (
      <>
        <Button>{LONG}</Button>
        <Button look="primary">{UNBROKEN}</Button>
      </>
    ),
  }),
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "question", title: "Question", states: QUESTION_STATES },
];
