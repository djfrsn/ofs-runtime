/** What happened to a proposal that is a task, newest first, as its log says it. */
import { Section, Words } from "../../kit/card.tsx";
import { type Step, StepList } from "../../kit/steps.tsx";
import { startWord } from "../../data/start.ts";
import { StartName } from "../../kit/start-mark.tsx";
import { ago, parts } from "./history.tsx";
import type { AskedData } from "./reads.ts";

type At = Step & { readonly at: string };

function answered(data: AskedData): At[] {
  const machine = data.versions.at(-1)?.kind === "machine";
  const titles = new Map<string, Pick<Step, "icon" | "tone" | "title">>([
    [
      "approve",
      {
        icon: "view",
        tone: "ok",
        title: machine ? "Marked done" : "Approved, task started",
      },
    ],
    ["send-back", { icon: "back", title: "Sent back" }],
    ["reject", { icon: "close", title: "Rejected" }],
  ]);
  return data.answers.map(({ at, by, choice, text }) => ({
    ...(titles.get(choice) ?? { icon: "view", title: choice }),
    id: `answered ${at}`,
    at,
    note: parts(by, text),
  }));
}

function stepsOf(data: AskedData, now: string): Step[] {
  const start = startWord(data.startedBy);
  const steps: At[] = [
    {
      id: "started",
      at: data.proposal.createdAt,
      icon: "play",
      title: "Started",
      lead: start && <StartName start={start} />,
    },
    ...data.versions.map(
      ({ at, kind, title }, index): At => ({
        id: `proposed ${at}`,
        at,
        icon: kind === "nothing" ? "less" : "code",
        title:
          kind === "nothing"
            ? "Found nothing in common"
            : index === 0
              ? "Proposed"
              : "Proposed again",
        note: title,
      }),
    ),
    ...answered(data),
  ];
  return steps
    .toSorted((a, b) => b.at.localeCompare(a.at))
    .map(({ at, ...step }) => ({
      ...step,
      note: parts(step.note, ago(at, now)),
    }));
}

export const AskedHistory = (props: {
  readonly data: AskedData;
  readonly now: string;
}) => (
  <Section title="History" look="rows">
    <Words>
      <StepList
        label="What happened to the proposal, newest first"
        steps={stepsOf(props.data, props.now)}
      />
    </Words>
  </Section>
);
