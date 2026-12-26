import { Markdown } from "../markdown.tsx";
import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { Message, type MessageProps } from "./message.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { StageList } from "./stage-list.tsx";

const SHORT = "Log how long the build of the index took.";

const LIST = `Two things, from reading the first build:

- Swap the two indexes **in one step**, never one after the other.
- Leave \`search.ts\` as it is; it reads whichever is there.
- A build that fails keeps the old index.

The name of the new one comes from the night it was built:

\`\`\`
index-2026-03-04.db
\`\`\`

Then add a test for each of these:

1. Two builds in one night.
2. A build that is stopped halfway.
3. A night without a change.`;

const Sent = (props: Partial<Omit<MessageProps, "children">>) => {
  const { text = SHORT } = props;
  return (
    <Message
      from="sam"
      to="implement-worker"
      stand="arrived"
      state="delivered 16m ago"
      newest
      {...props}
      text={text}
    >
      <Markdown text={text} inCard />
    </Message>
  );
};

const WAITS = {
  stand: "waits",
  state: "waiting",
  more: " · implement-worker isn't working now",
} as const;
const MISSED = {
  stand: "missed",
  state: "not delivered",
  more: ", the task ended",
} as const;

const STATES: readonly BenchState[] = [
  {
    name: "delivered",
    draw: (surface) => (
      <StageList label={`Delivered, on ${surface}`}>
        <Sent />
      </StageList>
    ),
  },
  {
    name: "waiting to be delivered",
    draw: (surface) => (
      <StageList label={`Waiting, on ${surface}`}>
        <Sent {...WAITS} />
      </StageList>
    ),
  },
  {
    name: "never delivered",
    draw: (surface) => (
      <StageList label={`Never delivered, on ${surface}`}>
        <Sent {...MISSED} />
      </StageList>
    ),
  },
  {
    name: "a long one, folded",
    draw: (surface) => (
      <StageList label={`Folded, on ${surface}`}>
        <Sent text={LIST} />
      </StageList>
    ),
  },
  {
    name: "older: one line each",
    draw: (surface) => (
      <StageList label={`Older, on ${surface}`}>
        <Sent text={LIST} newest={false} />
        <Sent {...MISSED} newest={false} />
        <Sent {...WAITS} newest={false} />
      </StageList>
    ),
  },
  {
    name: "long text",
    draw: (surface) => (
      <StageList label={`Long, on ${surface}`}>
        <Sent text={LONG} from={UNBROKEN} to={UNBROKEN} more={`, ${LONG}`} />
        <Sent
          text={LONG}
          from={UNBROKEN}
          to={UNBROKEN}
          more={`, ${LONG}`}
          newest={false}
        />
      </StageList>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "message", title: "Message", states: STATES },
];
