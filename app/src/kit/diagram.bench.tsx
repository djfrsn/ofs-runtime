import {
  type BenchState,
  touched,
  useHeld,
  type BenchSection,
} from "../workbench/bench.tsx";
import {
  Diagram,
  type DiagramCard,
  type DiagramLine,
  type DiagramNode,
} from "./diagram.tsx";
import { UNBROKEN } from "./samples.ts";

const NODES: readonly DiagramNode[] = [
  {
    id: "start",
    name: "Start",
    what: "Start",
    icon: "start",
    x: 48,
    y: 8,
    w: 264,
    h: 34,
  },
  {
    id: "triage",
    name: "triage",
    what: "Stage",
    icon: "triage",
    hue: "triage",
    counted: true,
    count: "12 visits",
    mark: "warn",
    markWords: "1 task here, 1 waiting on a person",
    x: 48,
    y: 102,
    w: 264,
    h: 34,
  },
  {
    id: "scoping",
    name: "scoping",
    what: "Gate",
    icon: "gate",
    x: 48,
    y: 164,
    w: 264,
    h: 34,
  },
  {
    id: "implement",
    name: "implement",
    what: "Stage",
    icon: "implement",
    hue: "implement",
    counted: true,
    count: "9 visits",
    mark: "run",
    markWords: "2 tasks here",
    x: 48,
    y: 226,
    w: 264,
    h: 34,
  },
];

const CARD: DiagramCard = {
  id: "work",
  name: "work",
  what: "Scope",
  note: "· 3 nested stages",
  foot: "Orchestrated by task-worker",
  active: false,
  x: 16,
  y: 58,
  w: 364,
  h: 230,
};

const LINES: readonly DiagramLine[] = [
  {
    id: "a",
    name: "start → work",
    points: [
      { x: 180, y: 42 },
      { x: 180, y: 58 },
    ],
  },
  {
    id: "b",
    name: "start → triage",
    points: [
      { x: 180, y: 58 },
      { x: 180, y: 102 },
    ],
  },
  {
    id: "c",
    name: "triage opens its gate scoping",
    fixed: true,
    points: [
      { x: 180, y: 136 },
      { x: 180, y: 164 },
    ],
  },
  {
    id: "d",
    name: "triage → implement",
    points: [
      { x: 180, y: 198 },
      { x: 180, y: 226 },
    ],
  },
  {
    id: "e",
    name: "implement → triage",
    points: [
      { x: 312, y: 243 },
      { x: 338, y: 243 },
      { x: 338, y: 119 },
      { x: 312, y: 119 },
    ],
  },
];

function Drawn(props: {
  readonly chosen?: string;
  readonly nodes?: readonly DiagramNode[];
  readonly card?: DiagramCard;
}) {
  const [chosen, setChosen] = useHeld(props.chosen);
  return (
    <div className="bench-stage" data-size="large">
      <Diagram
        label="A made-up blueprint"
        width={396}
        height={300}
        cards={[props.card ?? CARD]}
        nodes={props.nodes ?? NODES}
        lines={LINES}
        selected={chosen}
        onSelect={setChosen}
      />
    </div>
  );
}

const DIAGRAM_STATES: readonly BenchState[] = [
  ...touched("drawing", () => <Drawn />),
  { name: "a stage chosen", draw: () => <Drawn chosen="triage" /> },
  { name: "a transition chosen", draw: () => <Drawn chosen="e" /> },
  {
    name: "a scope chosen",
    draw: () => <Drawn chosen="work" card={{ ...CARD, active: true }} />,
  },
  {
    name: "counts not known yet",
    draw: () => (
      <Drawn
        nodes={NODES.map((node) => ({
          ...node,
          count: undefined,
          mark: undefined,
        }))}
      />
    ),
  },
  {
    name: "long text",
    draw: () => (
      <Drawn
        nodes={NODES.map((node) => ({
          ...node,
          name: UNBROKEN,
          count: node.counted === true ? "12.3k visits" : undefined,
        }))}
        card={{ ...CARD, name: UNBROKEN, foot: `Orchestrated by ${UNBROKEN}` }}
      />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  // The drawing of a blueprint and the panel beside it, which the Blueprint page brought.
  {
    id: "diagram",
    title: "Diagram",
    order: 480,
    states: DIAGRAM_STATES,
    on: ["canvas"],
  },
];
