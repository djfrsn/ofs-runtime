import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { useHeld } from "../workbench/bench.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import {
  AgentDid,
  AgentSaid,
  SaidToAgent,
  TalkCard,
  TalkEntries,
  TalkNote,
} from "./talk.tsx";

function Card(props: {
  readonly title: string;
  readonly says: string;
  readonly open: boolean;
  readonly follows?: boolean;
  readonly many?: number;
  readonly long?: boolean;
}) {
  const [open, setOpen] = useHeld(props.open);
  const { title, many = 1, long = false } = props;
  const turns = Array.from({ length: many }, (_, at) => at);
  return (
    <TalkCard
      title={title}
      says={props.says}
      open={open}
      onTurn={() => setOpen(!open)}
    >
      <TalkEntries
        label={`${title}, its entries`}
        follows={props.follows === true}
        ids={turns.map(String)}
      >
        {turns.flatMap((turn) => [
          <SaidToAgent key={`${turn}-said`} text={long ? UNBROKEN : "Add it."}>
            <p>{long ? UNBROKEN : "Add the toggle for push notifications."}</p>
          </SaidToAgent>,
          <AgentDid
            key={`${turn}-read`}
            icon="file"
            title="src/settings/Notifications.tsx"
          >
            Read{" "}
            <code>{long ? UNBROKEN : "src/settings/Notifications.tsx"}</code>
          </AgentDid>,
          <AgentDid
            key={`${turn}-denied`}
            icon="lock"
            tone="denied"
            title="npm install"
            end="Denied"
          >
            <code>npm install @example/push</code>
          </AgentDid>,
          <AgentSaid key={`${turn}-answer`}>
            <p>{long ? LONG : `The toggle is there, and off. (${turn + 1})`}</p>
          </AgentSaid>,
        ])}
        {props.follows === true && (
          <AgentDid icon="terminal" tone="now" title="npm test" end="12s">
            Running <code>npm test</code>
          </AgentDid>
        )}
      </TalkEntries>
    </TalkCard>
  );
}

const STATES: readonly BenchState[] = [
  {
    name: "closed",
    draw: (surface) => (
      <Card
        title={`Conversation, on ${surface}`}
        says="14 turns"
        open={false}
      />
    ),
  },
  {
    name: "open, short",
    draw: (surface) => (
      <Card title={`Short, on ${surface}`} says="1 turn" open />
    ),
  },
  {
    name: "open, longer than its area, running",
    draw: (surface) => (
      <Card
        title={`Running, on ${surface}`}
        says="12 turns so far"
        open
        follows
        many={12}
      />
    ),
  },
  {
    name: "a note in place of entries",
    draw: (surface) => (
      <TalkCard
        title={`Reading, on ${surface}`}
        says="2 turns"
        open
        onTurn={() => undefined}
      >
        <TalkEntries
          label={`Entries being read, on ${surface}`}
          follows={false}
          ids={[]}
        >
          <TalkNote text="Reading the conversation" />
        </TalkEntries>
      </TalkCard>
    ),
  },
  {
    name: "long text",
    draw: (surface) => (
      <Card title={`Long, on ${surface}`} says={LONG} open long />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "talk", title: "Talk", states: STATES },
];
