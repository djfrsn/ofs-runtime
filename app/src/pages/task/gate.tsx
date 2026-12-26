/**
 * A gate that waits for a person: what it asks, what is known about it, and its answers, in the
 * place of the message box (`question.tsx`). And the card, among what happened, of what holds the
 * task.
 */
import { AgentText } from "../../kit/agent-text.tsx";
import { firstWords } from "../../kit/first-words.ts";
import { timeText } from "../../kit/format.ts";
import { HoldCard, HoldText } from "../../kit/gate-card.tsx";
import type { MatchSteps } from "../../kit/match.tsx";
import {
  Question,
  QuestionRow,
  QuestionText,
  QuestionWords,
} from "../../kit/question.tsx";
import { stageName } from "../../kit/stage-words.ts";
import { Markdown, MarkdownLine } from "../../markdown.tsx";
import {
  AnswerButtons,
  AnswerNote,
  AnswerRows,
  answererSaid,
  refusedOf,
  useAnswerForm,
} from "./answer-form.tsx";
import { type AskedWords, askedWords } from "./asked-words.ts";
import { useAsked } from "./blocked.tsx";
import { useCommits } from "./changes.tsx";
import type { CourseData } from "./depth-reads.ts";
import type { EvidenceData } from "./evidence-reads.ts";
import { CommitsRow, HeldRows, lastReview, WorkRows } from "./gate-facts.tsx";
import { GivenRows } from "./given.tsx";
import type { HoldData, OpenGateData, TaskData } from "./reads.ts";
import { ago, between, durationText } from "./words.ts";

/** Who is looking at the gate, and what they say (`ofs gate note`); nothing without a note. */
export const LookingRow = ({
  gate: { note },
  now,
}: {
  readonly gate: OpenGateData;
  readonly now: string;
}) =>
  note !== undefined && (
    <QuestionRow
      label="Looking"
      text={`${note.delegate ?? note.by} · ${note.text}`}
      end={`${ago(note.at, now)}${note.stale ? " · stale" : ""}`}
    >
      <QuestionText text={note.text} />
    </QuestionRow>
  );

export interface GateProps {
  readonly gate: OpenGateData;
  readonly task: TaskData;
  readonly course: CourseData;
  readonly evidence: EvidenceData | null;
  readonly now: string;
  /** The way to the other gates that wait, and whether one of those is shown. */
  readonly steps: MatchSteps | undefined;
  readonly hidden: boolean;
  /** A press on the page brought it here. */
  readonly focused: boolean;
}

const Written = ({ text }: { readonly text: string }) => (
  <AgentText>
    <Markdown inCard text={text} />
  </AgentText>
);

/** What an agent wrote with its question: its parts as rows, and a single text as that. */
function AgentRows(props: {
  readonly words: AskedWords;
  readonly task: TaskData;
}) {
  const { rest, parts } = props.words;
  const commits = useCommits(props.task) ?? [];
  return (
    <>
      {rest !== "" && (
        <QuestionWords>
          <Written text={rest} />
        </QuestionWords>
      )}
      {parts.map(({ label, text }) => (
        <QuestionRow
          key={label}
          label={label}
          text={<MarkdownLine text={firstWords(text)} />}
        >
          <Written text={text} />
        </QuestionRow>
      ))}
      <CommitsRow label="Commits" commits={commits} />
    </>
  );
}

/** What the review rows say already of the output of the stage that reviewed. */
const REVIEWED = new Set(["verdict", "findings", "criteria"]);

/**
 * What is known at a gate of the blueprint: the work it asks about, and what its stage gave. The
 * text of such a gate is no Markdown: a proof plan has commands in it, one in a line.
 */
function GateRows(
  props: Pick<GateProps, "gate" | "task" | "course" | "evidence"> & {
    readonly words: AskedWords;
    /** An answer may change the criteria: they have a row of their own. */
    readonly editable: boolean;
  },
) {
  const { gate, task, course, evidence, words } = props;
  const isReview = lastReview(course)?.stage === gate.stage;
  return (
    <>
      {words.rest !== "" && (
        <QuestionRow label="Context" text={words.rest}>
          <QuestionText text={words.rest} />
        </QuestionRow>
      )}
      <WorkRows task={task} course={course} />
      <GivenRows
        presented={gate.presented}
        without={isReview ? REVIEWED : undefined}
      />
      <HeldRows task={task} evidence={evidence} criteria={!props.editable} />
    </>
  );
}

export function GateQuestion(props: GateProps) {
  const { gate, task, now } = props;
  // The worker of the gate's stage, whom a note is for.
  const worker = task.stageVisits.findLast(
    ({ stage }) => stage === gate.stage,
  )?.worker;
  const asked = useAsked(task, gate);
  const form = useAnswerForm(gate, task);
  const words = askedWords(gate.question, asked);
  return (
    <Question
      label={`Human gate: ${gate.gate}, after ${stageName(gate.stage)}`}
      tone="ask"
      title={
        words.title === "" ? (
          stageName(gate.gate)
        ) : asked ? (
          <MarkdownLine text={words.title} />
        ) : (
          words.title
        )
      }
      when={`Waiting ${durationText(between(gate.openedAt, now))}`}
      since={timeText(gate.openedAt)}
      steps={props.steps}
      hidden={props.hidden}
      focused={props.focused}
      refused={refusedOf(form)}
      said={answererSaid(form.acting)}
      note={<AnswerNote form={form} worker={worker ?? "the worker"} />}
      actions={<AnswerButtons form={form} />}
    >
      <LookingRow gate={gate} now={now} />
      {asked ? (
        <>
          <AgentRows words={words} task={task} />
          <GivenRows presented={gate.presented} />
        </>
      ) : (
        <GateRows
          {...props}
          words={words}
          editable={form.editable !== undefined}
        />
      )}
      <AnswerRows form={form} evidence={props.evidence} />
    </Question>
  );
}

/** What holds the task, in the server's words, which name the command that lets it go on. */
export const Hold = ({ hold }: { readonly hold: HoldData }) => (
  <HoldCard title="The task is held">
    <HoldText>{hold.message}</HoldText>
  </HoldCard>
);
